# firmware-simulator

Simula o **firmware** de devices Hadia (luz, ar-condicionado, portão, irrigação). Ele não conhece o control: conecta apenas no **hub** (`/hub`).

## Como funciona

1. Ao iniciar (e a cada 10 s, como heartbeat) faz `POST {HUB_URL}/api/firmware/register` com `firmware_url` e seus devices: id, tipo, **manifesto** (ações + regras) e estado.
2. O hub encaminha comandos para `POST {firmware_url}/devices/:id/invoke` com `{action, value, confirmed, source}`.
3. O device valida as próprias regras (limites, confirmação, intervalo mínimo), muda de estado e responde `{ok, state}`. É a fonte da verdade.
4. Qualquer mudança (inclusive manual pela interface, ou a irrigação fechando sozinha) é enviada ao hub na hora.

## Rodar

```bash
cd firmware/simulator && npm start   # UI em http://localhost:5100
```

Variáveis (`.env`): `PORT` (5100), `HUB_URL` (http://localhost:4000), `FIRMWARE_URL` (padrão `http://localhost:PORT`), `DEVICES` (subconjunto de devices), `TIME_SCALE`.

Dá para rodar vários firmwares ao mesmo tempo, cada um com `PORT` e `DEVICES` diferentes:

```bash
PORT=5001 DEVICES=luz-sala,portao npm start
PORT=5002 DEVICES=ar-quarto,irrig npm start
```

A interface permite acionar os devices manualmente e desconectá-los para testar o comportamento offline.
