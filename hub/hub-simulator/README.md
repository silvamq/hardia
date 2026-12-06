# hub-simulator

Hub que simula devices Hadia (luz, ar-condicionado, portão, irrigação) e se conecta ao **Hadia Control** (`agent/control`).

## Como funciona

1. Ao iniciar (e a cada 10 s, como heartbeat) o hub faz `POST {CONTROL_URL}/api/hub/register` com `hub_url` e a lista de devices: id, tipo, **manifesto** (ações + regras) e estado.
2. Quando o agente quer agir, o control chama `POST {hub_url}/devices/:id/invoke` com `{action, value, confirmed, source}`.
3. O device valida as próprias regras (limites, confirmação, intervalo mínimo), muda de estado e responde `{ok, state}`.
4. Qualquer mudança (inclusive manual, pela interface, ou a irrigação fechando sozinha) é enviada ao control na hora.

Se o hub para de mandar heartbeat por 45 s, o control marca os devices como offline.

## Rodar

```bash
# terminal 1
cd agent/control && npm start          # http://localhost:3000
# terminal 2
cd hub/hub-simulator && npm start      # http://localhost:4000
```

Variáveis (`.env`): `PORT` (4000), `CONTROL_URL` (http://localhost:3000), `HUB_URL` (padrão `http://localhost:PORT`), `TIME_SCALE` (acelera timers).

A interface em :4000 permite acionar os devices manualmente e desconectá-los para testar o comportamento offline.
