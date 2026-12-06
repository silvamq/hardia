// Hadia Hub: recebe firmwares (registro de devices), expõe tudo ao Hadia Control e roteia comandos ao firmware certo.
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { readFile } from 'node:fs/promises';
import * as registry from './registry.js';

const PORT = Number(process.env.PORT || 4000);
const CONTROL_URL = (process.env.CONTROL_URL || 'http://localhost:3000').replace(/\/$/, '');

const json = (res, code, b) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
const body = (req) => new Promise((ok) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch { ok({}); } }); });

// ---- RPC sobre WebSocket: envia {t:'invoke'} e espera {t:'res'} com o mesmo id
const pending = new Map();
let seq = 0;
function rpc(ws, payload) {
  const id = ++seq;
  return new Promise((ok, no) => {
    const t = setTimeout(() => { pending.delete(id); no(new Error('timeout')); }, 4000);
    pending.set(id, (r) => { clearTimeout(t); ok(r); });
    ws.send(JSON.stringify({ t: 'invoke', id, ...payload }));
  });
}
const settle = (m) => { pending.get(m.id)?.(m.result); pending.delete(m.id); };

// ---- Hub -> Control: cliente WebSocket persistente (reconecta sozinho)
let control = null, controlConnected = false, retry = 1000;
function connectControl() {
  const ws = new WebSocket(`${CONTROL_URL.replace(/^http/, 'ws')}/hub`);
  ws.onopen = () => { control = ws; controlConnected = true; retry = 1000; console.log(`Conectado ao Hadia Control em ${CONTROL_URL}`); registerToControl(); };
  ws.onmessage = async (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.t === 'invoke') {
      const { device_id, action, value, confirmed, source } = m;
      ws.send(JSON.stringify({ t: 'res', id: m.id, result: await route(device_id, { action, value, confirmed: confirmed === true, source: source || 'agente' }) }));
    }
  };
  ws.onclose = () => {
    if (controlConnected) console.log('Control desconectado; reconectando…');
    control = null; controlConnected = false;
    setTimeout(connectControl, retry); retry = Math.min(retry * 2, 5000);
  };
  ws.onerror = () => {}; // o onclose cuida da reconexão
}
function registerToControl() {
  if (control?.readyState === 1) control.send(JSON.stringify({ t: 'register', devices: registry.publish() }));
}

// ---- Hub -> Firmware: encaminha o comando ao firmware dono do device
async function route(id, payload) {
  const e = registry.get(id);
  if (!e) return { ok: false, error: `Device "${id}" não existe neste hub.` };
  if (!registry.isAlive(e)) return { ok: false, error: `Firmware do device "${id}" está desconectado do hub.` };
  try {
    const r = await rpc(e.ws, { device_id: id, ...payload });
    if (r.ok) { registry.updateState(id, r.state); registerToControl(); }
    return r;
  } catch (err) { return { ok: false, error: `Firmware sem resposta: ${err.message}` }; }
}

const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(await readFile(new URL('./index.html', import.meta.url))); }
    if (req.method === 'GET' && pathname === '/api/status')
      return json(res, 200, { control: { url: CONTROL_URL, connected: controlConnected }, firmwares: registry.firmwares(), devices: registry.publish() });
    json(res, 404, { error: 'não encontrado' });
  } catch (e) { json(res, 500, { error: e.message }); }
});

// ---- Firmware -> Hub: servidor WebSocket em /firmware
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  if (new URL(req.url, 'http://x').pathname !== '/firmware') return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.alive = true; ws.on('pong', () => (ws.alive = true));
    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (m.t === 'register' && Array.isArray(m.devices)) {
        if (!ws.firmware) console.log(`Firmware "${m.firmware}" conectado (${m.devices.length} devices)`);
        ws.firmware = m.firmware || 'firmware';
        registry.registerFirmware(ws, ws.firmware, m.devices); registerToControl();
      } else if (m.t === 'res') settle(m);
    });
    ws.on('close', () => { if (ws.firmware) console.log(`Firmware "${ws.firmware}" desconectado`); registerToControl(); });
  });
});
// ping a cada 15 s: derruba conexões mortas (e os devices ficam offline na hora)
setInterval(() => wss.clients.forEach((ws) => { if (!ws.alive) return ws.terminate(); ws.alive = false; ws.ping(); }), 15_000);

server.listen(PORT, () => { console.log(`Hadia Hub em http://localhost:${PORT} (WebSocket: /firmware)`); connectControl(); });
