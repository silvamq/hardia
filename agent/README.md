# agent (Hadia Control)

Agente de chat que controla devices via protocolo Hadia, usando **Gemini** (function calling). Os dados ficam só em memória: ao reiniciar, tudo (histórico do chat, agendamentos, devices) é zerado.

## Rodar

Requer Node >= 22. Única dependência: `ws` (`npm install`).

```bash
cp .env.example .env   # e preencha GEMINI_API_KEY (e GEMINI_MODEL, se quiser)
npm start        # http://localhost:3000
```

## Estrutura

- `store.js` — armazenamento em memória (devices, agendamentos, histórico, log de ações).
- `hadia.js` — núcleo do protocolo: cada device publica um manifesto (ações + regras); aqui as regras são validadas (limites, confirmação, cooldown) e os agendamentos executados.
- `gemini.js` — loop de function calling com o Gemini (`list_devices`, `describe_device`, `invoke_device`, `create_schedule`, `list_schedules`, `delete_schedule`).
- `hubLink.js` — conexão WebSocket com o hub (recebe devices, envia comandos).
- `server.js` — API HTTP (`/api/chat`, `/api/state`, `/api/history`, `/api/schedules/:id`) + WebSocket `/hub` + scheduler (a cada 20 s).
- `index.html` — interface de chat com devices e agendamentos na lateral.

Os devices vêm de um hub conectado por WebSocket: rode `hub/` (veja o README dele). O hub conecta em `ws://control:3000/hub`, publica os devices e recebe os comandos pelo mesmo socket. Sem hub conectado, todos os devices aparecem offline.
