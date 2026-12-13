# LilyGO T-QT Pro (ESP32-S3, tela 128x128)

## lampada

Lâmpada RGB simulada na tela, ligada ao Hadia Hub (perfil 1, ver `spec/protocol.md`).

- **Ações publicadas:** `ligar`, `desligar`, `definir_brilho` (0–100 %) e `cor_branco`, `cor_vermelho`, `cor_verde`, `cor_azul`, `cor_amarelo`, `cor_laranja`, `cor_roxo`, `cor_rosa`.
- **Botões:** esquerdo (BOOT) liga/desliga, e segurado por 3 s esquece o Wi-Fi; direito troca a cor. A mudança é enviada ao hub na hora.
- **Tela:** estado do hub no topo, a lâmpada no centro e o IP da placa embaixo.
- **Página web** (`http://<IP da placa>`): configura o endereço do hub (fica salvo na placa) e mostra e controla a lâmpada.

### Preparar

Bibliotecas: **WebSockets** (Markus Sattler, testada com 2.7.2) e **ArduinoJson** 7 pelo Library Manager, mais `lvgl` 8 e `TFT_eSPI` do repositório [T-QT](https://github.com/Xinyuan-LilyGO/T-QT) (pasta `lib`, já configuradas para a placa).

### Configurar o Wi-Fi

O sketch não traz nome nem senha de rede. Sem rede salva, a placa cria a dela:

1. A tela mostra o nome da rede (`Hadia-xxxx`), a senha (nova a cada boot) e o endereço.
2. Conecte o celular ou o computador nessa rede e abra `http://192.168.4.1` (normalmente a página abre sozinha).
3. Escolha a sua rede (2,4 GHz), digite a senha e salve. A placa reinicia e conecta.

A rede fica salva na placa. Se não conectar em 20 s, o portal volta; sem ninguém nele, a placa reinicia a cada 3 min para tentar de novo. Para trocar de rede, segure o botão esquerdo por 3 s ou use **Esquecer esta rede** na página.

### Compilar e gravar

Com a Arduino CLI (a da Arduino IDE serve), dentro de `lampada/`:

```sh
arduino-cli compile --upload -p /dev/cu.usbmodem101 \
  --fqbn "esp32:esp32:esp32s3:CDCOnBoot=cdc,PartitionScheme=huge_app" \
  --libraries "$HOME/Workspace/github/T-QT/lib" .
```

Na Arduino IDE: Board *ESP32S3 Dev Module*, **USB CDC On Boot: Enabled**, **Partition Scheme: Huge APP**. Com a partição padrão o sketch não cabe.

### Usar

0. Configure o Wi-Fi da placa (acima).
1. Suba o control e o hub: `cd agent && npm start` e, em outro terminal, `cd hub && npm start`.
2. Descubra o IP do computador (macOS: `ipconfig getifaddr en0`).
3. Abra no navegador o IP mostrado na tela da placa e salve o hub como `IP-DO-COMPUTADOR:4000` (não use `localhost`).
4. A tela passa a mostrar `Hub: on` e a lâmpada aparece no hub (`http://localhost:4000`) e no control (`http://localhost:3000`).

A página e a conexão com o hub não têm autenticação: use só em rede local de confiança. Se o hub estiver inacessível, a página pode demorar alguns segundos para responder, porque cada tentativa de conexão bloqueia o loop.
