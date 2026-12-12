# direct-simulator

Firmware simulado que se conecta **direto** no Hadia Control, sem hub. Usa o mesmo protocolo do hub, então o control trata as duas conexões do mesmo jeito.

```
Control ◄══ WebSocket (/firmware) ══► direct-simulator          (sem hub)
```

Devices: **Tomada da cafeteira** (`tomada-cafe`, intervalo mínimo de 10 s entre ligar/desligar) e **Cortina da sala** (`cortina`, abrir/fechar/definir abertura 0–100%). Os ids não colidem com os do `firmware/simulators/hub-simulator`, então os dois podem rodar juntos: o control mostra os devices dos dois.

## Como funciona

1. Abre um WebSocket persistente em `ws://CONTROL/firmware` (reconecta sozinho) e envia `{t:"register", firmware, devices}`.
2. O control manda `{t:"invoke", ...}` pelo mesmo socket. O device valida as próprias regras, muda de estado e responde `{t:"res", id, result}`.
3. Mudanças de estado (inclusive manuais pela interface) são enviadas ao control na hora.
4. Se o socket cair, os devices ficam offline no control imediatamente.

O motor (`../hub-simulator/engine.js`) e a interface (`../hub-simulator/index.html`) são compartilhados com o `firmware/simulators/hub-simulator`.

## Rodar

```bash
cd firmware/simulators/direct-simulator && npm start   # UI em http://localhost:5200
```

Variáveis (`.env`): `PORT` (5200, só da interface), `CONTROL_URL` (http://localhost:3000), `FIRMWARE_ID` (padrão `direct-PORT`), `DEVICES`.

> Sem autenticação por enquanto: use só em `localhost`.
