// direct-simulator: firmware que se conecta DIRETO no Hadia Control (sem hub). Mesmo protocolo do hub: register / invoke / res.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { devices, events, invoke, setOnline, setOnChange, publicView } from './devices.js';

const PORT = Number(process.env.PORT || 5200);
const CONTROL_WS = `${(process.env.CONTROL_URL || 'http://localhost:3000').replace(/\/$/, '').replace(/^http/, 'ws')}/firmware`;
const FIRMWARE_ID = process.env.FIRMWARE_ID || `direct-${PORT}`;

const json = (res, code, b) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
const body = (req) => new Promise((ok) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch { ok({}); } }); });

// Conexão WebSocket persistente direto com o control (reconecta sozinha). Estado e comandos trafegam pelo mesmo socket.
let ws = null, connected = false, retry = 1000;
function register() {
  if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'register', firmware: FIRMWARE_ID, devices: [...devices.values()].map(publicView) }));
}
function connect() {
  const sock = new WebSocket(CONTROL_WS);
  sock.onopen = () => { ws = sock; connected = true; retry = 1000; console.log(`Conectado direto ao control em ${CONTROL_WS}`); register(); };
  sock.onmessage = (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.t === 'invoke') {
      const result = invoke(m.device_id, m.action, m.value, { confirmed: m.confirmed === true, source: m.source || 'agente' });
      sock.send(JSON.stringify({ t: 'res', id: m.id, result }));
    }
  };
  sock.onclose = () => {
    if (connected) console.log('Control desconectado; reconectando…');
    ws = null; connected = false;
    setTimeout(connect, retry); retry = Math.min(retry * 2, 5000);
  };
  sock.onerror = () => {};
}
setOnChange(register); // todo mudança de estado é enviada ao control pelo socket

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(await readFile(new URL('../hub-simulator/index.html', import.meta.url))); }
    // --- usado pela interface do simulador
    if (req.method === 'GET' && pathname === '/api/devices') return json(res, 200, { connected, control: CONTROL_WS, devices: [...devices.values()].map(publicView), events });
    let m = pathname.match(/^\/api\/devices\/([^/]+)\/invoke$/);
    if (req.method === 'POST' && m) { const { action, value } = await body(req); return json(res, 200, invoke(decodeURIComponent(m[1]), action, value, { confirmed: true, source: 'manual' })); }
    m = pathname.match(/^\/api\/devices\/([^/]+)\/online$/);
    if (req.method === 'POST' && m) { const { online } = await body(req); return json(res, 200, setOnline(decodeURIComponent(m[1]), !!online)); }
    json(res, 404, { error: 'não encontrado' });
  } catch (e) { json(res, 500, { error: e.message }); }
}).listen(PORT, () => { console.log(`direct-simulator em http://localhost:${PORT} (id: ${FIRMWARE_ID})`); connect(); });

