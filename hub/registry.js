// Registro de devices do hub: quem publicou (firmware), manifesto, estado e último contato.
const TTL = 30_000; // ms sem heartbeat do firmware => devices offline

const devices = new Map(); // id -> { device, firmware_url, last_seen }

export function registerFirmware({ firmware_url, devices: list }) {
  const now = Date.now();
  for (const d of list) devices.set(d.id, { device: d, firmware_url, last_seen: now });
  return { ok: true, registered: list.length };
}

const alive = (e) => Date.now() - e.last_seen < TTL;
export const get = (id) => devices.get(id);
export const isAlive = alive;

// Visão publicada para o control: device offline se o firmware sumiu ou ele mesmo reportou offline.
export const publish = () => [...devices.values()].map((e) => ({ ...e.device, status: alive(e) ? e.device.status : 'offline' }));

export function updateState(id, state) { const e = devices.get(id); if (e) e.device = { ...e.device, state }; }

export function firmwares() {
  const by = new Map();
  for (const [id, e] of devices) {
    const f = by.get(e.firmware_url) || { url: e.firmware_url, online: alive(e), last_seen: e.last_seen, devices: [] };
    f.devices.push(id); by.set(e.firmware_url, f);
  }
  return [...by.values()];
}
