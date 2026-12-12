# hub

Hub Hadia: registro de devices, roteamento de comandos e (futuramente) protocolos físicos (serial, I²C, BLE, Wi-Fi, CAN…).

```
Control (agent/) ◄══ WebSocket ══► Hub (hub/) ◄══ WebSocket ══► Firmware (firmware/simulators/hub-simulator)
        servidor  /hub                  cliente | servidor /firmware                 cliente
```

## Conexões (todas WebSocket, persistentes)

- **Firmware → hub** (`ws://hub:4000/firmware`): o firmware conecta, envia `{t:"register", firmware, devices}` (manifesto, regras e estado) na conexão e a cada mudança de estado. O hub manda `{t:"invoke", id, device_id, action, value, confirmed, source}` pelo mesmo socket e recebe `{t:"res", id, result}`.
- **Hub → control** (`ws://control:3000/hub`): o hub conecta, publica todos os devices com `{t:"register", devices}` e recebe os comandos do agente pelo mesmo socket, com o mesmo formato `invoke`/`res`.
- **Presença instantânea:** se um firmware desconecta, seus devices ficam offline no control na hora. Se o hub cai, todos ficam offline. O servidor faz ping a cada 15 s para derrubar conexões mortas, e os clientes reconectam sozinhos (1 s a 5 s).
- O hub não valida regras: quem decide é o device.
- Interface de status em `http://localhost:4000` (firmwares conectados e devices roteados).

## Rodar

```bash
cd agent && npm start                  # :3000
cd hub && npm install && npm start     # :4000
cd firmware/simulators/hub-simulator && npm start     # :5100
```

Variáveis (`.env`): `PORT` (4000), `CONTROL_URL` (http://localhost:3000).

`drivers/` guarda o conhecimento e drivers de devices simples, sem firmware próprio.
