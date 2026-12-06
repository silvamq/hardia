# hub

Hub Hadia: registro de devices, roteamento de comandos e (futuramente) protocolos físicos (serial, I²C, BLE, Wi-Fi, CAN…).

```
Hadia Control (agent/control)  <──HTTP──>  Hub (hub/)  <──HTTP──>  Firmware (firmware/simulator)
```

## O que o hub faz

- **Firmware → hub:** firmwares chamam `POST /api/firmware/register` com `firmware_url` e seus devices (manifesto, regras e estado), a cada mudança e a cada 10 s (heartbeat). Sem heartbeat por 30 s, os devices ficam offline.
- **Hub → control:** o hub publica todos os devices em `POST {CONTROL_URL}/api/hub/register` (também a cada 10 s).
- **Control → hub → firmware:** o control envia `POST /devices/:id/invoke`; o hub descobre qual firmware publicou o device e encaminha o comando. A resposta do device (a fonte da verdade) volta pelo mesmo caminho.
- O hub não valida regras: quem decide é o device.
- Interface de status em `http://localhost:4000` (firmwares conectados e devices roteados).

## Rodar

```bash
cd agent/control && npm start          # :3000
cd hub && npm start                    # :4000
cd firmware/simulator && npm start     # :5100
```

Variáveis (`.env`): `PORT` (4000), `CONTROL_URL` (http://localhost:3000), `HUB_URL` (padrão `http://localhost:PORT`).

`drivers/` guarda o conhecimento e drivers de devices simples, sem firmware próprio.
