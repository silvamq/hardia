// Firmware simulado. Cada device publica um manifesto (ações + regras) e é a fonte da verdade do próprio estado.
const TIME_SCALE = Number(process.env.TIME_SCALE || 1); // >1 acelera timers (ex.: irrigação)

const defs = [
  { id: 'luz-sala', name: 'Luz da sala', type: 'Lâmpada', state: { energia: 'desligada', brilho: 100 },
    manifest: { description: 'Lâmpada dimerizável da sala.', rules: [], actions: {
      ligar: { set: { energia: 'ligada' } },
      desligar: { set: { energia: 'desligada' } },
      definir_brilho: { param: { min: 0, max: 100, unit: '%' }, set: { energia: 'ligada' }, set_param: 'brilho' } } } },
  { id: 'ar-quarto', name: 'Ar-condicionado', type: 'Climatizador', state: { energia: 'desligado', temperatura: 24 },
    manifest: { description: 'Ar-condicionado split do quarto.',
      rules: [{ type: 'cooldown', seconds: 180, actions: ['ligar', 'desligar'], text: 'Intervalo mínimo de 3 min entre ligar/desligar (proteção do compressor).' }],
      actions: {
        ligar: { set: { energia: 'ligado' } },
        desligar: { set: { energia: 'desligado' } },
        definir_temperatura: { param: { min: 16, max: 30, unit: '°C' }, set: { energia: 'ligado' }, set_param: 'temperatura' } } } },
  { id: 'portao', name: 'Portão da garagem', type: 'Atuador', state: { posicao: 'fechado' },
    manifest: { description: 'Portão motorizado da garagem.',
      rules: [{ type: 'confirm', actions: ['abrir'], text: 'Abrir o portão exige confirmação explícita do usuário.' }],
      actions: { abrir: { set: { posicao: 'aberto' } }, fechar: { set: { posicao: 'fechado' } } } } },
  { id: 'irrig', name: 'Irrigação do jardim', type: 'Válvula', state: { valvula: 'fechada' },
    // comportamento interno (não publicado): fecha sozinha após a duração
    auto: { ligar: { after: 'duracao', set: { valvula: 'fechada' } } },
    manifest: { description: 'Válvula de irrigação do jardim.', rules: [], actions: {
      ligar: { param: { min: 1, max: 60, unit: 'min' }, set: { valvula: 'aberta' }, set_param: 'duracao' },
      desligar: { set: { valvula: 'fechada' } } } } },
];

const only = process.env.DEVICES?.split(',').map((x) => x.trim()).filter(Boolean); // ex.: DEVICES=luz-sala,portao
export const devices = new Map(defs.filter((d) => !only || only.includes(d.id)).map((d) => [d.id, { ...d, status: 'online', lastToggle: 0, timer: null }]));
export const events = [];
let onChange = () => {};
export const setOnChange = (fn) => (onChange = fn);

function log(device, text, source) {
  events.unshift({ at: new Date().toISOString(), device: device.name, text, source });
  events.length = Math.min(events.length, 60);
}

export const publicView = (d) => ({ id: d.id, name: d.name, type: d.type, status: d.status, state: d.state, manifest: d.manifest });

export function invoke(id, action, value, { confirmed = false, source = 'agente' } = {}) {
  const d = devices.get(id);
  if (!d) return { ok: false, error: `Device "${id}" não existe.` };
  if (d.status !== 'online') return { ok: false, error: `${d.name} está offline.` };
  const act = d.manifest.actions[action];
  if (!act) return { ok: false, error: `Ação "${action}" não existe. Válidas: ${Object.keys(d.manifest.actions).join(', ')}.` };
  if (act.param) {
    const v = Number(value);
    if (value == null || Number.isNaN(v)) return { ok: false, error: `"${action}" requer valor numérico (${act.param.min}–${act.param.max} ${act.param.unit}).` };
    if (v < act.param.min || v > act.param.max) return { ok: false, error: `Valor ${v} fora do permitido (${act.param.min}–${act.param.max} ${act.param.unit}).` };
  }
  for (const r of d.manifest.rules) {
    if (!r.actions.includes(action)) continue;
    if (r.type === 'confirm' && !confirmed) return { ok: false, needs_confirmation: true, error: r.text };
    if (r.type === 'cooldown') {
      const wait = r.seconds - (Date.now() - d.lastToggle) / 1000;
      if (wait > 0) return { ok: false, error: `${r.text} Aguarde ${Math.ceil(wait)}s.` };
    }
  }
  d.state = { ...d.state, ...(act.set || {}) };
  if (act.set_param) d.state[act.set_param] = Number(value);
  if (d.manifest.rules.some((r) => r.type === 'cooldown' && r.actions.includes(action))) d.lastToggle = Date.now();

  clearTimeout(d.timer);
  const auto = d.auto?.[action];
  if (auto) d.timer = setTimeout(() => {
    d.state = { ...d.state, ...auto.set };
    log(d, `fechou automaticamente após ${value} min`, 'hub');
    onChange();
  }, (Number(value) * 60_000) / TIME_SCALE);

  log(d, `${action}${value != null ? ' ' + value : ''} → ${JSON.stringify(d.state)}`, source);
  onChange();
  return { ok: true, state: d.state };
}

export function setOnline(id, online) {
  const d = devices.get(id);
  if (!d) return { ok: false, error: 'não existe' };
  d.status = online ? 'online' : 'offline';
  log(d, online ? 'voltou a ficar online' : 'ficou offline', 'manual');
  onChange();
  return { ok: true };
}
