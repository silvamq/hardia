// Núcleo do protocolo (simulado): lê o manifesto do device, valida as regras e executa a ação.
import { db } from './db.js';

const HUB_TTL = 45; // s sem heartbeat do hub => device offline
const parse = (r) => r && {
  ...r, manifest: JSON.parse(r.manifest), state: JSON.parse(r.state),
  status: r.hub_url && r.status === 'online' && Date.now() / 1000 - r.last_seen < HUB_TTL ? 'online' : 'offline',
};

// Hub registra (e renova a cada heartbeat) os devices que expõe.
export function registerHub({ hub_url, devices }) {
  const up = db.prepare(`INSERT INTO devices (id,name,type,status,manifest,state,hub_url,last_seen) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,type=excluded.type,status=excluded.status,manifest=excluded.manifest,
      state=excluded.state,hub_url=excluded.hub_url,last_seen=excluded.last_seen`);
  const now = Math.floor(Date.now() / 1000);
  for (const d of devices) up.run(d.id, d.name, d.type, d.status === 'offline' ? 'offline' : 'online', JSON.stringify(d.manifest), JSON.stringify(d.state), hub_url, now);
  return { ok: true, registered: devices.length };
}
export const getDevice = (id) => parse(db.prepare('SELECT * FROM devices WHERE id=?').get(id));
export const listDevices = () => db.prepare('SELECT * FROM devices').all().map(parse);

export function describe(id) {
  const d = getDevice(id);
  if (!d) return { ok: false, error: `Device "${id}" não existe.` };
  return { ok: true, id: d.id, name: d.name, type: d.type, status: d.status, state: d.state,
    description: d.manifest.description, actions: d.manifest.actions, rules: d.manifest.rules };
}

export async function invoke(id, action, value, { confirmed = false, source = 'agente' } = {}) {
  const log = (ok, detail) => {
    db.prepare('INSERT INTO action_log (device_id,action,value,source,ok,detail) VALUES (?,?,?,?,?,?)').run(id, action, value ?? null, source, ok ? 1 : 0, detail);
  };
  const fail = (error, extra = {}) => { log(false, error); return { ok: false, error, ...extra }; };

  const d = getDevice(id);
  if (!d) return { ok: false, error: `Device "${id}" não existe.` };
  if (d.status !== 'online') return fail(`${d.name} está offline.`);
  const act = d.manifest.actions[action];
  if (!act) return fail(`Ação "${action}" não existe em ${d.name}. Ações válidas: ${Object.keys(d.manifest.actions).join(', ')}.`);

  if (act.param) {
    const v = Number(value);
    if (value == null || Number.isNaN(v)) return fail(`A ação "${action}" requer um valor numérico (${act.param.min}–${act.param.max} ${act.param.unit}).`);
    if (v < act.param.min || v > act.param.max) return fail(`Valor ${v} fora do permitido pelo device (${act.param.min}–${act.param.max} ${act.param.unit}).`);
  }
  for (const r of d.manifest.rules) {
    if (!r.actions.includes(action)) continue;
    if (r.type === 'confirm' && !confirmed)
      return { ok: false, needs_confirmation: true, error: r.text + ' Peça confirmação ao usuário e só repita a chamada com confirmed=true depois que ele confirmar.' };
    if (r.type === 'cooldown') {
      const last = db.prepare(`SELECT (strftime('%s','now') - strftime('%s',created_at)) AS age FROM action_log
        WHERE device_id=? AND ok=1 AND action IN (${r.actions.map(() => '?').join(',')}) ORDER BY id DESC LIMIT 1`).get(id, ...r.actions);
      if (last && last.age < r.seconds) return fail(`Regra do device: ${r.text} Aguarde ${r.seconds - last.age}s.`);
    }
  }
  // O device (no hub) executa e é a fonte da verdade: ele também valida as próprias regras.
  let r;
  try {
    const res = await fetch(`${d.hub_url}/devices/${encodeURIComponent(id)}/invoke`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, value, confirmed, source }), signal: AbortSignal.timeout(5000),
    });
    r = await res.json();
  } catch (e) { return fail(`Hub inacessível (${d.hub_url}): ${e.message}`); }
  if (!r.ok) return r.needs_confirmation ? { ok: false, needs_confirmation: true, error: r.error } : fail(r.error || 'O device recusou a ação.');
  db.prepare('UPDATE devices SET state=? WHERE id=?').run(JSON.stringify(r.state), id);
  log(true, JSON.stringify(r.state));
  return { ok: true, device: d.name, state: r.state };
}

export function createSchedule({ device_id, action, value, time, recurrence = 'uma_vez', confirmed = false }) {
  const d = getDevice(device_id);
  if (!d) return { ok: false, error: `Device "${device_id}" não existe.` };
  const act = d.manifest.actions[action];
  if (!act) return { ok: false, error: `Ação "${action}" inválida. Válidas: ${Object.keys(d.manifest.actions).join(', ')}.` };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time || '')) return { ok: false, error: 'time deve estar no formato HH:MM (24h).' };
  if (!['uma_vez', 'diario', 'dias_uteis'].includes(recurrence)) return { ok: false, error: 'recurrence deve ser uma_vez, diario ou dias_uteis.' };
  if (act.param && (value == null || value < act.param.min || value > act.param.max))
    return { ok: false, error: `value deve estar entre ${act.param.min} e ${act.param.max} ${act.param.unit}.` };
  const needsConfirm = d.manifest.rules.some((r) => r.type === 'confirm' && r.actions.includes(action));
  if (needsConfirm && !confirmed)
    return { ok: false, needs_confirmation: true, error: 'Esta ação exige confirmação do usuário. Peça confirmação e repita com confirmed=true.' };
  const r = db.prepare('INSERT INTO schedules (device_id,action,value,time,recurrence,confirmed) VALUES (?,?,?,?,?,?)')
    .run(device_id, action, value ?? null, time, recurrence, confirmed ? 1 : 0);
  return { ok: true, id: Number(r.lastInsertRowid), device_id, action, value: value ?? null, time, recurrence };
}

export const listSchedules = () => db.prepare(`SELECT s.*, d.name AS device_name FROM schedules s JOIN devices d ON d.id=s.device_id
  WHERE s.enabled=1 ORDER BY s.time`).all();

export function deleteSchedule(id) {
  const r = db.prepare('UPDATE schedules SET enabled=0 WHERE id=? AND enabled=1').run(id);
  return r.changes ? { ok: true } : { ok: false, error: `Agendamento ${id} não encontrado.` };
}

// Executa agendamentos vencidos (chamado a cada 20 s).
export async function runDueSchedules(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const hhmm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const weekday = now.getDay() >= 1 && now.getDay() <= 5;
  for (const s of db.prepare('SELECT * FROM schedules WHERE enabled=1').all()) {
    if (s.time !== hhmm || s.last_run === today) continue;
    if (s.recurrence === 'dias_uteis' && !weekday) continue;
    await invoke(s.device_id, s.action, s.value, { confirmed: !!s.confirmed, source: 'agendamento' });
    db.prepare('UPDATE schedules SET last_run=?, enabled=? WHERE id=?').run(today, s.recurrence === 'uma_vez' ? 0 : 1, s.id);
  }
}
