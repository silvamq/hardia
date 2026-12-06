// Servidor HTTP do Hadia Control: API + front estático + scheduler. Sem dependências externas.
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { readFile } from 'node:fs/promises';
import { db } from './db.js';
import * as hadia from './hadia.js';
import { chat } from './gemini.js';
import { attach } from './hubLink.js';

const PORT = process.env.PORT || 3000;
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
const body = (req) => new Promise((ok) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch { ok({}); } }); });
const state = () => ({
  devices: hadia.listDevices().map(({ id, name, type, status, state, manifest }) => ({ id, name, type, status, state, actions: Object.keys(manifest.actions) })),
  schedules: hadia.listSchedules(),
});

const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(await readFile(new URL('./index.html', import.meta.url)));
    }
    if (req.method === 'GET' && pathname === '/api/state') return json(res, 200, state());
    if (req.method === 'GET' && pathname === '/api/history')
      return json(res, 200, db.prepare('SELECT role,text,calls FROM messages ORDER BY id DESC LIMIT 50').all().reverse().map((m) => ({ ...m, calls: m.calls ? JSON.parse(m.calls) : [] })));
    if (req.method === 'POST' && pathname === '/api/chat') {
      const { message } = await body(req);
      if (!message?.trim()) return json(res, 400, { error: 'Mensagem vazia.' });
      try { const r = await chat(message.trim()); return json(res, 200, { ...r, state: state() }); }
      catch (e) { return json(res, 502, { error: e.message }); }
    }
    if (req.method === 'POST' && pathname === '/api/reset') { db.exec('DELETE FROM messages'); return json(res, 200, { ok: true }); }
    const del = pathname.match(/^\/api\/schedules\/(\d+)$/);
    if (req.method === 'DELETE' && del) return json(res, 200, { ...hadia.deleteSchedule(Number(del[1])), state: state() });
    json(res, 404, { error: 'não encontrado' });
  } catch (e) { json(res, 500, { error: e.message }); }
});

// WebSocket do hub (/hub) com ping a cada 15 s para detectar conexões mortas
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  if (new URL(req.url, 'http://x').pathname !== '/hub') return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => { ws.alive = true; ws.on('pong', () => (ws.alive = true)); attach(ws); });
});
setInterval(() => wss.clients.forEach((ws) => { if (!ws.alive) return ws.terminate(); ws.alive = false; ws.ping(); }), 15_000);

server.listen(PORT, () => console.log(`Hadia Control em http://localhost:${PORT}  (modelo: ${process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'}, chave ${process.env.GEMINI_API_KEY ? 'ok' : 'AUSENTE'})`));

setInterval(() => hadia.runDueSchedules().catch((e) => console.error('scheduler:', e)), 20_000);
