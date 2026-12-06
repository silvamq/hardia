// Conexão WebSocket persistente com o hub: o hub se conecta em /hub, publica devices e recebe comandos pelo mesmo socket.
import { db } from './db.js';

const conns = new Map();   // device_id -> ws do hub que o publicou
const pending = new Map(); // id da requisição -> resolve
let seq = 0;

export const isConnected = (id) => conns.get(id)?.readyState === 1;

function upsertDevices(devices) {
  const up = db.prepare(`INSERT INTO devices (id,name,type,status,manifest,state,hub_url,last_seen) VALUES (?,?,?,?,?,?,'ws',?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,type=excluded.type,status=excluded.status,manifest=excluded.manifest,
      state=excluded.state,hub_url='ws',last_seen=excluded.last_seen`);
  const now = Math.floor(Date.now() / 1000);
  for (const d of devices) up.run(d.id, d.name, d.type, d.status === 'offline' ? 'offline' : 'online', JSON.stringify(d.manifest), JSON.stringify(d.state), now);
}

export function attach(ws) {
  console.log('Hub conectado');
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'register' && Array.isArray(m.devices)) {
      upsertDevices(m.devices);
      for (const d of m.devices) conns.set(d.id, ws);
    } else if (m.t === 'res') { pending.get(m.id)?.(m.result); pending.delete(m.id); }
  });
  ws.on('close', () => console.log('Hub desconectado: devices dele ficam offline'));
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
