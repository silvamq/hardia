// firmware-simulator: simula o firmware de devices Hadia. Conecta no hub, publica manifesto/estado e executa os comandos recebidos.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { devices, events, invoke, setOnline, setOnChange, publicView } from './devices.js';

const PORT = Number(process.env.PORT || 5100);
const FIRMWARE_URL = process.env.FIRMWARE_URL || `http://localhost:${PORT}`;
const HUB_URL = (process.env.HUB_URL || 'http://localhost:4000').replace(/\/$/, '');

const json = (res, code, b) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
const body = (req) => new Promise((ok) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch { ok({}); } }); });

let connected = false;
async function register() {
  try {
    const res = await fetch(`${HUB_URL}/api/firmware/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ firmware_url: FIRMWARE_URL, devices: [...devices.values()].map(publicView) }), signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (!connected) console.log(`Conectado ao hub em ${HUB_URL}`);
    connected = true;
  } catch (e) {
    if (connected || connected === null) console.log(`Hub inacessível (${e.message}); tentando de novo…`);
    connected = false;
  }
}
setOnChange(register); // todo mudança de estado é enviada ao hub

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(await readFile(new URL('./index.html', import.meta.url))); }
    // --- chamado pelo hub
    let m = pathname.match(/^\/devices\/([^/]+)\/invoke$/);
    if (req.method === 'POST' && m) {
      const { action, value, confirmed, source } = await body(req);
      return json(res, 200, invoke(decodeURIComponent(m[1]), action, value, { confirmed: confirmed === true, source: source || 'agente' }));
    }
    // --- usado pela interface do simulador
    if (req.method === 'GET' && pathname === '/api/devices') return json(res, 200, { connected, hub: HUB_URL, devices: [...devices.values()].map(publicView), events });
    m = pathname.match(/^\/api\/devices\/([^/]+)\/invoke$/);
    if (req.method === 'POST' && m) { const { action, value } = await body(req); return json(res, 200, invoke(decodeURIComponent(m[1]), action, value, { confirmed: true, source: 'manual' })); }
    m = pathname.match(/^\/api\/devices\/([^/]+)\/online$/);
    if (req.method === 'POST' && m) { const { online } = await body(req); return json(res, 200, setOnline(decodeURIComponent(m[1]), !!online)); }
    json(res, 404, { error: 'não encontrado' });
  } catch (e) { json(res, 500, { error: e.message }); }
}).listen(PORT, () => { console.log(`firmware-simulator em ${FIRMWARE_URL}`); connected = null; register(); });

setInterval(register, 10_000); // heartbeat
