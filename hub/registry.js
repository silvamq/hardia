// Registro de devices do hub: quem publicou (socket do firmware), manifesto e estado.
const devices = new Map(); // id -> { device, ws, firmware }

export function registerFirmware(ws, firmware, list) {
  for (const d of list) devices.set(d.id, { device: d, ws, firmware });
  return { ok: true, registered: list.length };
}

// Device está vivo enquanto o WebSocket do firmware estiver aberto.
export const isAlive = (e) => e.ws.readyState === 1;
export const get = (id) => devices.get(id);

// Visão publicada para o control: offline se o firmware desconectou ou o device reportou offline.
export const publish = () => [...devices.values()].map((e) => ({ ...e.device, status: isAlive(e) ? e.device.status : 'offline' }));

export function updateState(id, state) { const e = devices.get(id); if (e) e.device = { ...e.device, state }; }

export function firmwares() {
  const by = new Map();
  for (const [id, e] of devices) {
    const f = by.get(e.ws) || { name: e.firmware, online: isAlive(e), devices: [] };
    f.devices.push(id); by.set(e.ws, f);
  }
  return [...by.values()];
}
