// Motor de firmware simulado: cada device publica um manifesto (ações + regras) e é a fonte da verdade do próprio estado.
// Usado por firmware/simulators/hub-simulator e firmware/simulators/direct-simulator.
export function createFirmware(defs, { timeScale = 1 } = {}) {
  const TIME_SCALE = timeScale; // >1 acelera timers (ex.: irrigação)
  const devices = new Map(defs.map((d) => [d.id, { ...d, status: 'online', lastToggle: 0, timer: null }]));
  const events = [];
  let onChange = () => {};
  const setOnChange = (fn) => (onChange = fn);

  function log(device, text, source) {
    events.unshift({ at: new Date().toISOString(), device: device.name, text, source });
    events.length = Math.min(events.length, 60);
  }

  const publicView = (d) => ({ id: d.id, name: d.name, type: d.type, status: d.status, state: d.state, manifest: d.manifest });

  function invoke(id, action, value, { confirmed = false, source = 'agente' } = {}) {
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

  function setOnline(id, online) {
    const d = devices.get(id);
    if (!d) return { ok: false, error: 'não existe' };
    d.status = online ? 'online' : 'offline';
    log(d, online ? 'voltou a ficar online' : 'ficou offline', 'manual');
    onChange();
    return { ok: true };
  }
  return { devices, events, invoke, setOnline, setOnChange, publicView };
}
