// Hadia Hub: recebe firmwares (registro de devices), expõe tudo ao Hadia Control e roteia comandos ao firmware certo.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import * as registry from './registry.js';

const PORT = Number(process.env.PORT || 4000);
const HUB_URL = process.env.HUB_URL || `http://localhost:${PORT}`;
const CONTROL_URL = (process.env.CONTROL_URL || 'http://localhost:3000').replace(/\/$/, '');

const json = (res, code, b) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
const body = (req) => new Promise((ok) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch { ok({}); } }); });

// ---- Hub -> Control: publica os devices (também serve de heartbeat)
let controlConnected = null;
async function registerToControl() {
  try {
    const res = await fetch(`${CONTROL_URL}/api/hub/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hub_url: HUB_URL, devices: registry.publish() }), signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (!controlConnected) console.log(`Conectado ao Hadia Control em ${CONTROL_URL}`);
    controlConnected = true;
  } catch (e) {
    if (controlConnected !== false) console.log(`Control inacessível (${e.message}); tentando de novo…`);
    controlConnected = false;
  }
}

// ---- Hub -> Firmware: encaminha o comando ao firmware dono do device
async function route(id, payload) {
  const e = registry.get(id);
  if (!e) return { ok: false, error: `Device "${id}" não existe neste hub.` };
  if (!registry.isAlive(e)) return { ok: false, error: `Firmware do device "${id}" está desconectado do hub.` };
  try {
    const res = await fetch(`${e.firmware_url}/devices/${encodeURIComponent(id)}/invoke`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(4000),
    });
    const r = await res.json();
    if (r.ok) { registry.updateState(id, r.state); registerToControl(); }
    return r;
  } catch (err) { return { ok: false, error: `Firmware inacessível (${e.firmware_url}): ${err.message}` }; }
}

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(await readFile(new URL('./index.html', import.meta.url))); }
    if (req.method === 'GET' && pathname === '/api/status')
      return json(res, 200, { control: { url: CONTROL_URL, connected: controlConnected === true }, firmwares: registry.firmwares(), devices: registry.publish() });
    // firmware -> hub
    if (req.method === 'POST' && pathname === '/api/firmware/register') {
      const b = await body(req);
      if (!b.firmware_url || !Array.isArray(b.devices)) return json(res, 400, { error: 'firmware_url e devices são obrigatórios.' });
      const r = registry.registerFirmware(b);
      registerToControl();
      return json(res, 200, r);
    }
    // control -> hub
    const m = pathname.match(/^\/devices\/([^/]+)\/invoke$/);
    if (req.method === 'POST' && m) {
      const { action, value, confirmed, source } = await body(req);
      return json(res, 200, await route(decodeURIComponent(m[1]), { action, value, confirmed: confirmed === true, source: source || 'agente' }));
    }
    json(res, 404, { error: 'não encontrado' });
  } catch (e) { json(res, 500, { error: e.message }); }
}).listen(PORT, () => { console.log(`Hadia Hub em ${HUB_URL}`); registerToControl(); });

setInterval(registerToControl, 10_000); // heartbeat
