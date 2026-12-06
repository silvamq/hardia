# Hadia Control

Agente de chat que controla devices via protocolo Hadia, usando **Gemini** (function calling) e **SQLite**.

## Rodar

Requer Node >= 22.5 (usa `node:sqlite`, sem dependências).

```bash
cp .env.example .env   # e preencha GEMINI_API_KEY (e GEMINI_MODEL, se quiser)
npm start        # http://localhost:3000
```

## Estrutura

- `db.js` — schema SQLite (`devices`, `schedules`, `messages`, `action_log`) e seed. Arquivo em `data/hadia.db`.
- `hadia.js` — núcleo do protocolo: cada device publica um manifesto (ações + regras); aqui as regras são validadas (limites, confirmação, cooldown) e os agendamentos executados.
- `gemini.js` — loop de function calling com o Gemini (`list_devices`, `describe_device`, `invoke_device`, `create_schedule`, `list_schedules`, `delete_schedule`).
- `server.js` — API HTTP (`/api/chat`, `/api/state`, `/api/history`, `/api/schedules/:id`) + scheduler (a cada 20 s).
- `index.html` — interface de chat com devices e agendamentos na lateral.

Os devices vêm de um hub: rode `hub/hub-simulator` (veja o README dele). Ele registra os devices em `POST /api/hub/register` e o control envia as ações para `{hub_url}/devices/:id/invoke`. Sem hub conectado, todos os devices aparecem offline.
