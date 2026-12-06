// Conexões WebSocket persistentes: o hub (/hub) ou um firmware direto (/firmware) conecta, publica devices e recebe comandos pelo mesmo socket.
import { store } from './store.js';

const conns = new Map();   // device_id -> ws do hub que o publicou
const pending = new Map(); // id da requisição -> resolve
let seq = 0;

export const isConnected = (id) => conns.get(id)?.readyState === 1;

function upsertDevices(devices) {
  for (const d of devices) store.devices.set(d.id, { id: d.id, name: d.name, type: d.type, status: d.status === 'offline' ? 'offline' : 'online', manifest: d.manifest, state: d.state });
}

export function attach(ws) {
  console.log('Hub/firmware conectado');
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'register' && Array.isArray(m.devices)) {
      upsertDevices(m.devices);
      for (const d of m.devices) conns.set(d.id, ws);
    } else if (m.t === 'res') { pending.get(m.id)?.(m.result); pending.delete(m.id); }
  });
  ws.on('close', () => console.log('Hub/firmware desconectado: devices dele ficam offline'));
}

// Envia um comando ao hub dono do device e espera a resposta.
export function call(id, payload) {
  const ws = conns.get(id);
  if (!ws || ws.readyState !== 1) return Promise.reject(new Error('hub desconectado'));
  const rid = ++seq;
  return new Promise((ok, no) => {
    const t = setTimeout(() => { pending.delete(rid); no(new Error('sem resposta do hub (timeout)')); }, 5000);
    pending.set(rid, (r) => { clearTimeout(t); ok(r); });
    ws.send(JSON.stringify({ t: 'invoke', id: rid, ...payload }));
  });
}
