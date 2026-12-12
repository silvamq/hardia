// Devices deste firmware. Cada device publica um manifesto (ações + regras) e é a fonte da verdade do próprio estado.
import { createFirmware } from './engine.js';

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
export const { devices, events, invoke, setOnline, setOnChange, publicView } =
  createFirmware(defs.filter((d) => !only || only.includes(d.id)), { timeScale: Number(process.env.TIME_SCALE || 1) });
