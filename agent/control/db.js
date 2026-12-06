// Banco SQLite (node:sqlite, embutido no Node >= 22.5): devices, agendamentos, histórico e log de ações.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const file = process.env.HADIA_DB || new URL('./data/hadia.db', import.meta.url).pathname;
mkdirSync(dirname(file), { recursive: true });
export const db = new DatabaseSync(file);

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 3000;
CREATE TABLE IF NOT EXISTS devices (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL,
  type      TEXT NOT NULL,
  status    TEXT NOT NULL DEFAULT 'online',   -- reportado pelo hub: online | offline
  manifest  TEXT NOT NULL,                    -- JSON: conhecimento + regras publicados pelo device
  state     TEXT NOT NULL                     -- JSON: estado atual
);
CREATE TABLE IF NOT EXISTS schedules (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id  TEXT NOT NULL REFERENCES devices(id),
  action     TEXT NOT NULL,
  value      REAL,
  time       TEXT NOT NULL,                   -- HH:MM (hora local do servidor)
  recurrence TEXT NOT NULL,                   -- uma_vez | diario | dias_uteis
  confirmed  INTEGER NOT NULL DEFAULT 0,
  enabled    INTEGER NOT NULL DEFAULT 1,
  last_run   TEXT                             -- YYYY-MM-DD da última execução
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL,                         -- user | model
  text TEXT NOT NULL,
  calls TEXT,                                 -- JSON das chamadas feitas na resposta
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS action_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL,
  action TEXT NOT NULL,
  value REAL,
  source TEXT NOT NULL,                       -- agente | agendamento
  ok INTEGER NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// Migração: devices agora vêm de um hub (ver hub/hub-simulator). Sem seed local.
const cols = db.prepare("PRAGMA table_info(devices)").all().map((c) => c.name);
if (!cols.includes('hub_url')) db.exec('ALTER TABLE devices ADD COLUMN hub_url TEXT');
if (!cols.includes('last_seen')) db.exec('ALTER TABLE devices ADD COLUMN last_seen INTEGER NOT NULL DEFAULT 0');
