// Página servida pelo firmware: configuração do hub e estado da lâmpada.
#pragma once
#include <pgmspace.h>

static const char WEB_PAGE[] PROGMEM = R"HTML(<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Lâmpada Hadia</title>
<style>
  body { font-family: sans-serif; background: #111; color: #eee; max-width: 360px; margin: 0 auto; padding: 16px; text-align: center; }
  section { background: #1c1c1c; border-radius: 12px; padding: 16px; margin-bottom: 12px; }
  #bulb { width: 120px; height: 120px; border-radius: 50%; margin: 8px auto 16px; background: #222; border: 2px solid #555; }
  button { font-size: 1em; padding: 8px 14px; margin: 3px; border: 0; border-radius: 8px; cursor: pointer; }
  input[type=text] { font-size: 1em; padding: 8px; width: 90%; box-sizing: border-box; border-radius: 8px; border: 1px solid #555; background: #111; color: #eee; }
  input[type=range] { width: 90%; }
  .on { color: #4f8; } .off { color: #fa4; } small { color: #999; }
</style>
</head>
<body>
<h2>Lâmpada Hadia</h2>
<small id="id"></small>

<section>
  <div id="bulb"></div>
  <p id="state">carregando…</p>
  <button onclick="lamp('ligar')">Ligar</button>
  <button onclick="lamp('desligar')">Desligar</button>
  <p><input type="range" id="brightness" min="0" max="100" onchange="lamp('definir_brilho', this.value)"></p>
  <div id="colors"></div>
</section>

<section>
  <h3>Hub</h3>
  <p id="hub"></p>
  <form id="form">
    <input type="text" id="address" placeholder="192.168.0.10:4000" autocapitalize="off">
    <p><button>Salvar e conectar</button></p>
  </form>
  <small>IP do computador que roda o hub. Vazio desconecta.</small>
</section>

<section>
  <h3>Wi-Fi</h3>
  <p id="wifi"></p>
  <button onclick="forgetWifi()">Esquecer esta rede</button>
</section>
<p id="error" class="off"></p>

<script>
const COLORS = { branco: '#ffffff', vermelho: '#ff0000', verde: '#00ff00', azul: '#0000ff',
                 amarelo: '#ffd000', laranja: '#ff7000', roxo: '#8000ff', rosa: '#ff3090' };
const $ = (id) => document.getElementById(id);
let filled = false;

for (const [name, hex] of Object.entries(COLORS)) {
  const b = document.createElement('button');
  b.style.background = hex;
  b.title = name;
  b.textContent = ' ';
  b.onclick = () => lamp('cor_' + name);
  $('colors').appendChild(b);
}

function show(s) {
  const lit = s.state.energia === 'ligada' && s.state.brilho > 0;
  const color = COLORS[s.state.cor];
  $('id').textContent = s.id;
  $('wifi').textContent = s.wifi;
  $('bulb').style.background = lit ? color : '#222';
  $('bulb').style.opacity = lit ? 0.25 + 0.75 * s.state.brilho / 100 : 1;
  $('bulb').style.boxShadow = lit ? '0 0 40px ' + color : 'none';
  $('state').textContent = `${s.state.energia} · ${s.state.cor} · ${s.state.brilho}%`;
  if (document.activeElement !== $('brightness')) $('brightness').value = s.state.brilho;
  const address = s.hub.host ? `${s.hub.host}:${s.hub.port}` : '';
  $('hub').className = s.hub.connected ? 'on' : 'off';
  $('hub').textContent = !address ? 'não configurado' : (s.hub.connected ? 'conectado a ' : 'sem conexão com ') + address;
  if (!filled) { $('address').value = address; filled = true; }
}

async function request(url, data) {
  try {
    const r = await fetch(url, data ? { method: 'POST', body: new URLSearchParams(data) } : undefined);
    if (!r.ok) throw new Error(await r.text());
    show(await r.json());
    if (data) $('error').textContent = '';
  } catch (e) { $('error').textContent = e.message; }
}

const lamp = (action, value) => request('/api/lamp', value === undefined ? { action } : { action, value });
async function forgetWifi() {
  if (!confirm('A placa vai reiniciar e criar a própria rede. Continuar?')) return;
  await fetch('/api/wifi/forget', { method: 'POST' });
}
$('form').onsubmit = (e) => { e.preventDefault(); request('/api/hub', { address: $('address').value }); };

(async function poll() { await request('/api/status'); setTimeout(poll, 2000); })();
</script>
</body>
</html>
)HTML";
