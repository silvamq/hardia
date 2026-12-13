# LilyGO T-QT Pro (ESP32-S3, tela 128x128)

## lampada

Lâmpada RGB simulada na tela, ligada ao Hadia Hub (perfil 1, ver `spec/protocol.md`).

- **Ações publicadas:** `ligar`, `desligar`, `definir_brilho` (0–100 %) e `cor_branco`, `cor_vermelho`, `cor_verde`, `cor_azul`, `cor_amarelo`, `cor_laranja`, `cor_roxo`, `cor_rosa`.
- **Botões:** esquerdo (BOOT) liga/desliga; direito troca a cor. A mudança é enviada ao hub na hora.
- **Tela:** estado do hub no topo, a lâmpada no centro e o IP da placa embaixo.
- **Página web** (`http://<IP da placa>`): configura o endereço do hub (fica salvo na placa) e mostra e controla a lâmpada.

### Preparar

1. Wi-Fi: `cp lampada/secrets.h.example lampada/secrets.h` e preencha (rede de 2,4 GHz). O `secrets.h` não vai para o git.
2. Bibliotecas: **WebSockets** (Markus Sattler, testada com 2.7.2) e **ArduinoJson** 7 pelo Library Manager, mais `lvgl` 8 e `TFT_eSPI` do repositório [T-QT](https://github.com/Xinyuan-LilyGO/T-QT) (pasta `lib`, já configuradas para a placa).

### Compilar e gravar

Com a Arduino CLI (a da Arduino IDE serve), dentro de `lampada/`:

```sh
arduino-cli compile --upload -p /dev/cu.usbmodem101 \
  --fqbn "esp32:esp32:esp32s3:CDCOnBoot=cdc,PartitionScheme=huge_app" \
  --libraries "$HOME/Workspace/github/T-QT/lib" .
```

Na Arduino IDE: Board *ESP32S3 Dev Module*, **USB CDC On Boot: Enabled**, **Partition Scheme: Huge APP**. Com a partição padrão o sketch não cabe.

### Usar

1. Suba o control e o hub: `cd agent && npm start` e, em outro terminal, `cd hub && npm start`.
2. Descubra o IP do computador (macOS: `ipconfig getifaddr en0`).
3. Abra no navegador o IP mostrado na tela da placa e salve o hub como `IP-DO-COMPUTADOR:4000` (não use `localhost`).
4. A tela passa a mostrar `Hub: on` e a lâmpada aparece no hub (`http://localhost:4000`) e no control (`http://localhost:3000`).

A página e a conexão com o hub não têm autenticação: use só em rede local de confiança. Se o hub estiver inacessível, a página pode demorar alguns segundos para responder, porque cada tentativa de conexão bloqueia o loop.
