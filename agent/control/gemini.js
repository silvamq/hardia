// Agente: conversa com o Gemini (REST) usando function calling sobre o protocolo Hadia.
import { db } from './db.js';
import * as hadia from './hadia.js';

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const URL = (m) => `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`;

const S = (description, extra = {}) => ({ type: 'STRING', description, ...extra });
const tools = [{ functionDeclarations: [
  { name: 'list_devices', description: 'Lista os devices conhecidos com status e estado atual.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'describe_device', description: 'Lê o manifesto do device: ações disponíveis, parâmetros e regras que devem ser respeitadas. Chame antes de operar um device desconhecido.',
    parameters: { type: 'OBJECT', properties: { device_id: S('id do device') }, required: ['device_id'] } },
  { name: 'invoke_device', description: 'Executa uma ação em um device. O device valida as próprias regras e pode recusar.',
    parameters: { type: 'OBJECT', properties: { device_id: S('id do device'), action: S('nome da ação'),
      value: { type: 'NUMBER', description: 'valor numérico, se a ação tiver parâmetro' },
      confirmed: { type: 'BOOLEAN', description: 'true SOMENTE se o usuário já confirmou explicitamente nesta conversa' } }, required: ['device_id', 'action'] } },
  { name: 'create_schedule', description: 'Cria um agendamento de uma ação em um device.',
    parameters: { type: 'OBJECT', properties: { device_id: S('id do device'), action: S('nome da ação'),
      value: { type: 'NUMBER', description: 'valor numérico, se houver' }, time: S('horário HH:MM em 24h'),
      recurrence: S('uma_vez, diario ou dias_uteis', { enum: ['uma_vez', 'diario', 'dias_uteis'] }),
      confirmed: { type: 'BOOLEAN', description: 'true SOMENTE se o usuário já confirmou' } }, required: ['device_id', 'action', 'time', 'recurrence'] } },
  { name: 'list_schedules', description: 'Lista agendamentos ativos.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'delete_schedule', description: 'Remove um agendamento pelo id.',
    parameters: { type: 'OBJECT', properties: { id: { type: 'NUMBER', description: 'id do agendamento' } }, required: ['id'] } },
] }];

const handlers = {
  list_devices: () => ({ devices: hadia.listDevices().map((d) => ({ id: d.id, name: d.name, type: d.type, status: d.status, state: d.state })) }),
  describe_device: (a) => hadia.describe(a.device_id),
  invoke_device: async (a) => hadia.invoke(a.device_id, a.action, a.value, { confirmed: a.confirmed === true }),
  create_schedule: (a) => hadia.createSchedule(a),
  list_schedules: () => ({ schedules: hadia.listSchedules() }),
  delete_schedule: (a) => hadia.deleteSchedule(a.id),
};

const system = () => `Você é o agente do Hadia, um protocolo em que cada device publica seu próprio conhecimento (ações) e regras para que uma IA possa controlá-lo.
Responda em português do Brasil, de forma curta e direta.
- Nunca invente devices ou ações: use list_devices e describe_device para descobrir.
- Respeite as regras dos devices. Se uma ação exigir confirmação, pergunte ao usuário e só use confirmed=true depois que ele confirmar claramente.
- Se uma chamada falhar, explique o motivo ao usuário com suas palavras.
Agora: ${new Date().toLocaleString('pt-BR', { dateStyle: 'full', timeStyle: 'short' })}.`;

export async function chat(userText) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY não definida. Execute: export GEMINI_API_KEY=sua_chave');

  const history = db.prepare('SELECT role,text FROM messages ORDER BY id DESC LIMIT 20').all().reverse()
    .map((m) => ({ role: m.role, parts: [{ text: m.text }] }));
  const contents = [...history, { role: 'user', parts: [{ text: userText }] }];
  db.prepare('INSERT INTO messages (role,text) VALUES (?,?)').run('user', userText);

  const calls = [];
  for (let step = 0; step < 8; step++) {
    const res = await fetch(URL(MODEL), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system() }] }, contents, tools }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`Gemini: ${data.error?.message || res.status}`);
    const content = data.candidates?.[0]?.content;
    if (!content) throw new Error('Gemini não retornou conteúdo (' + (data.candidates?.[0]?.finishReason || data.promptFeedback?.blockReason || 'desconhecido') + ').');
    contents.push(content);

    const fcs = (content.parts || []).filter((p) => p.functionCall);
    if (!fcs.length) {
      const text = (content.parts || []).map((p) => p.text || '').join('').trim() || '(sem resposta)';
      db.prepare('INSERT INTO messages (role,text,calls) VALUES (?,?,?)').run('model', text, JSON.stringify(calls));
      return { text, calls };
    }
    const responses = [];
    for (const { functionCall: { name, args = {} } } of fcs) {
      let result;
      try { result = handlers[name] ? await handlers[name](args) : { ok: false, error: `Função ${name} desconhecida.` }; }
      catch (e) { result = { ok: false, error: e.message }; }
      calls.push({ name, args, ok: result.ok !== false, result });
      responses.push({ functionResponse: { name, response: { result } } });
    }
    contents.push({ role: 'user', parts: responses });
  }
  throw new Error('Limite de chamadas de função excedido.');
}
