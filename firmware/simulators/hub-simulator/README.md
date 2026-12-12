# hub-simulator

Simula o **firmware** de devices Hadia (luz, ar-condicionado, portão, irrigação). Ele não conhece o control: conecta apenas no **hub** (`/hub`).

## Como funciona

1. Ao iniciar, abre uma conexão **WebSocket** persistente com o hub (`ws://HUB/firmware`) e envia `{t:"register", firmware, devices}` com id, tipo, **manifesto** (ações + regras) e estado de cada device. Se cair, reconecta sozinho.
2. O hub manda comandos `{t:"invoke", ...}` pelo mesmo socket.
3. O device valida as próprias regras (limites, confirmação, intervalo mínimo), muda de estado e responde `{t:"res", id, result}`. É a fonte da verdade.
4. Qualquer mudança (inclusive manual pela interface, ou a irrigação fechando sozinha) é enviada ao hub na hora, pelo socket.

## Rodar

```bash
cd firmware/simulators/hub-simulator && npm start   # UI em http://localhost:5100
```

Variáveis (`.env`): `PORT` (5100, só da interface), `HUB_URL` (http://localhost:4000), `FIRMWARE_ID` (padrão `simulator-PORT`), `DEVICES` (subconjunto de devices), `TIME_SCALE`.

Dá para rodar vários firmwares ao mesmo tempo, cada um com `PORT` e `DEVICES` diferentes:

```bash
PORT=5001 DEVICES=luz-sala,portao npm start
PORT=5002 DEVICES=ar-quarto,irrig npm start
```

A interface permite acionar os devices manualmente e desconectá-los para testar o comportamento offline.
