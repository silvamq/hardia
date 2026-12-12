// Núcleo do protocolo (simulado): lê o manifesto do device, valida as regras e executa a ação.
import { randomUUID } from 'node:crypto';
import { store } from './store.js';
import { isConnected, call } from './hubLink.js';

// online só com o WebSocket do hub aberto e o device reportando online
const view = (r) => r && { ...r, status: isConnected(r.id) && r.status === 'online' ? 'online' : 'offline' };
export const getDevice = (id) => view(store.devices.get(id));
export const listDevices = () => [...store.devices.values()].map(view);

export function describe(id) {
  const d = getDevice(id);
  if (!d) return { ok: false, error: `Device "${id}" não existe.` };
  return { ok: true, id: d.id, name: d.name, type: d.type, status: d.status, state: d.state,
    description: d.manifest.description, actions: d.manifest.actions, rules: d.manifest.rules };
}

export async function invoke(id, action, value, { confirmed = false, source = 'agente' } = {}) {
  const log = (ok) => { store.actionLog.push({ device_id: id, action, ok, at: Date.now() }); store.actionLog.splice(0, Math.max(0, store.actionLog.length - 500)); };
  const fail = (error, extra = {}) => { log(false); return { ok: false, error, ...extra }; };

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
      const last = store.actionLog.findLast((l) => l.device_id === id && l.ok && r.actions.includes(l.action));
      const age = last ? Math.floor((Date.now() - last.at) / 1000) : Infinity;
      if (age < r.seconds) return fail(`Regra do device: ${r.text} Aguarde ${r.seconds - age}s.`);
    }
  }
  // O device (no hub) executa e é a fonte da verdade: ele também valida as próprias regras.
  let r;
  try { r = await call(id, { device_id: id, action, value, confirmed, source }); }
  catch (e) { return fail(`Hub inacessível: ${e.message}`); }
  if (!r.ok) return r.needs_confirmation ? { ok: false, needs_confirmation: true, error: r.error } : fail(r.error || 'O device recusou a ação.');
  store.devices.get(id).state = r.state;
  log(true);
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
  const s = { id: store.nextScheduleId++, device_id, action, value: value ?? null, time, recurrence, confirmed: !!confirmed, last_run: null };
  store.schedules.push(s);
  return { ok: true, id: s.id, device_id, action, value: s.value, time, recurrence };
}

export const listSchedules = () => store.schedules
  .map((s) => ({ ...s, device_name: store.devices.get(s.device_id)?.name ?? s.device_id }))
  .sort((a, b) => a.time.localeCompare(b.time));

export function deleteSchedule(id) {
  const i = store.schedules.findIndex((s) => s.id === id);
  if (i < 0) return { ok: false, error: `Agendamento ${id} não encontrado.` };
  store.schedules.splice(i, 1);
  return { ok: true };
}

// Informa no chat o resultado de um agendamento (sucesso ou falha). O id permite à interface mostrar cada aviso uma vez.
function notifyChat(s, result) {
  const name = store.devices.get(s.device_id)?.name ?? s.device_id;
  const what = `${s.action.replace('_', ' ')}${s.value != null ? ` ${s.value}` : ''} em ${name}`;
  const text = result.ok
    ? `⏰ Agendamento das ${s.time} executado: ${what}.`
    : `⏰ Agendamento das ${s.time} falhou: ${what}. ${result.error}`;
  const args = { device_id: s.device_id, action: s.action, ...(s.value != null && { value: s.value }) };
  store.messages.push({ id: randomUUID(), source: 'agendamento', role: 'model', text, calls: [{ name: 'invoke_device', args, ok: result.ok, result }] });
}

// Executa agendamentos vencidos (chamado a cada 20 s).
export async function runDueSchedules(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const hhmm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const weekday = now.getDay() >= 1 && now.getDay() <= 5;
  for (const s of [...store.schedules]) {
    if (s.time !== hhmm || s.last_run === today) continue;
    if (s.recurrence === 'dias_uteis' && !weekday) continue;
    const r = await invoke(s.device_id, s.action, s.value, { confirmed: s.confirmed, source: 'agendamento' });
    notifyChat(s, r);
    s.last_run = today;
    if (s.recurrence === 'uma_vez') deleteSchedule(s.id);
  }
}
