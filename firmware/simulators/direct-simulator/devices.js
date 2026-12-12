// Devices do firmware "direto" (conectam no control sem hub). Ids diferentes dos do firmware/simulators/hub-simulator para não colidir.
import { createFirmware } from '../hub-simulator/engine.js';

const defs = [
  { id: 'tomada-cafe', name: 'Tomada da cafeteira', type: 'Tomada inteligente', state: { energia: 'desligada' },
    manifest: { description: 'Tomada inteligente ligada à cafeteira.',
      rules: [{ type: 'cooldown', seconds: 10, actions: ['ligar', 'desligar'], text: 'Intervalo mínimo de 10 s entre ligar/desligar (proteção do relé).' }],
      actions: { ligar: { set: { energia: 'ligada' } }, desligar: { set: { energia: 'desligada' } } } } },
  { id: 'cortina', name: 'Cortina da sala', type: 'Motor', state: { abertura: 0 },
    manifest: { description: 'Cortina motorizada. Abertura de 0% (fechada) a 100% (aberta).', rules: [], actions: {
      abrir: { set: { abertura: 100 } },
      fechar: { set: { abertura: 0 } },
      definir_abertura: { param: { min: 0, max: 100, unit: '%' }, set: {}, set_param: 'abertura' } } } },
];

const only = process.env.DEVICES?.split(',').map((x) => x.trim()).filter(Boolean);
export const { devices, events, invoke, setOnline, setOnChange, publicView } =
  createFirmware(defs.filter((d) => !only || only.includes(d.id)), { timeScale: 1 });
