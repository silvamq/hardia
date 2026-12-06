// hub-simulator: expõe devices simulados, registra-se no Hadia Control e executa os comandos que ele envia.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { devices, events, invoke, setOnline, setOnChange, publicView } from './devices.js';

const PORT = Number(process.env.PORT || 4000);
const HUB_URL = process.env.HUB_URL || `http://localhost:${PORT}`;
const CONTROL_URL = (process.env.CONTROL_URL || 'http://localhost:3000').replace(/\/$/, '');

const json = (res, code, b) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
const body = (req) => new Promise((ok) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch { ok({}); } }); });

let connected = false;
async function register() {
  try {
    const res = await fetch(`${CONTROL_URL}/api/hub/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hub_url: HUB_URL, devices: [...devices.values()].map(publicView) }), signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (!connected) console.log(`Conectado ao Hadia Control em ${CONTROL_URL}`);
    connected = true;
  } catch (e) {
    if (connected || connected === null) console.log(`Control inacessível (${e.message}); tentando de novo…`);
    connected = false;
  }
}
setOnChange(register); // todo mudança de estado é enviada ao control

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(await readFile(new URL('./index.html', import.meta.url))); }
    // --- chamado pelo Hadia Control
    let m = pathname.match(/^\/devices\/([^/]+)\/invoke$/);
    if (req.method === 'POST' && m) {
      const { action, value, confirmed, source } = await body(req);
      return json(res, 200, invoke(decodeURIComponent(m[1]), action, value, { confirmed: confirmed === true, source: source || 'agente' }));
    }
    // --- usado pela interface do simulador
    if (req.method === 'GET' && pathname === '/api/devices') return json(res, 200, { connected, control: CONTROL_URL, devices: [...devices.values()].map(publicView), events });
    m = pathname.match(/^\/api\/devices\/([^/]+)\/invoke$/);
    if (req.method === 'POST' && m) { const { action, value } = await body(req); return json(res, 200, invoke(decodeURIComponent(m[1]), action, value, { confirmed: true, source: 'manual' })); }
    m = pathname.match(/^\/api\/devices\/([^/]+)\/online$/);
    if (req.method === 'POST' && m) { const { online } = await body(req); return json(res, 200, setOnline(decodeURIComponent(m[1]), !!online)); }
    json(res, 404, { error: 'não encontrado' });
  } catch (e) { json(res, 500, { error: e.message }); }
}).listen(PORT, () => { console.log(`hub-simulator em ${HUB_URL}`); connected = null; register(); });

setInterval(register, 10_000); // heartbeat
