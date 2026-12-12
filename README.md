# Hadia

**Hadia** é um protocolo de comunicação entre IA e dispositivos (devices), no qual o próprio device fornece o conhecimento e as regras necessárias para que a IA possa controlá-lo.

> Arquitetura aberta para um agente de IA coordenar hardware físico: direto, por meio de um hub ou de um jeito misto, usando o conhecimento que cada peça do sistema publica sobre si mesma.

**Status:** em fase de desenho. Este README descreve a arquitetura proposta. As interfaces podem mudar.

---

## Sumário

- [Visão geral](#visão-geral)
- [Arquitetura](#arquitetura)
- [Camada de conhecimento](#camada-de-conhecimento)
- [Como o hardware funciona](#como-o-hardware-funciona)
- [Fluxo de uma operação](#fluxo-de-uma-operação)
- [Manifesto de conhecimento](#manifesto-de-conhecimento)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Como contribuir](#como-contribuir)
- [Licença](#licença)

---

## Visão geral

O projeto tem três peças:

| Peça | Papel |
|---|---|
| **Agente coordenador** | A inteligência central. Decide o que fazer, descobre o que cada hardware sabe fazer e manda os comandos. |
| **Hub** | Fica entre o agente e os devices. Cuida do roteamento, do protocolo físico (serial, I²C, BLE, Wi-Fi, CAN…) e pode guardar o conhecimento dos devices que não têm conhecimento próprio. |
| **Firmware** | Roda dentro de cada device. Fica conectado esperando ordens, executa os comandos, dá feedback do que já aconteceu e, quando o device tem conhecimento próprio, descreve suas capacidades. |

A ideia central é que **o agente não precisa vir programado para cada hardware**. Ele descobre em tempo de execução o que existe e como operar cada coisa.

---

## Arquitetura

Visão geral de como as peças se conectam. Os devices podem falar com o agente **pelo hub** ou **direto**, dependendo do tipo de ferramenta.

```mermaid
flowchart TB
    A["Agente coordenador<br/><small>Orquestra as ferramentas</small>"]
    H["Hub<br/><small>Roteamento e protocolo</small>"]

    subgraph DA["Device A"]
        FA["Firmware"]
    end
    subgraph DB["Device B"]
        FB["Firmware"]
    end
    subgraph DC["Device C"]
        FC["Firmware"]
    end

    A <--> H
    H <--> FA
    H <--> FB
    A <-.-> FC

    classDef agente fill:#EEEDFE,stroke:#534AB7,color:#3C3489
    classDef fw fill:#E1F5EE,stroke:#0F6E56,color:#085041
    class A,H agente
    class FA,FB,FC fw
```

- **Linha contínua:** comunicação via hub.
- **Linha tracejada:** comunicação direta com o agente.

### Quando usar cada caminho

| Via hub | Direto com o agente |
|---|---|
| Devices simples, de baixo custo ou sem rede própria | Devices com conectividade própria (Wi-Fi, 4G/5G, Ethernet) |
| Muitos devices no mesmo local físico | Ferramentas que trafegam muitos dados (vídeo, áudio, nuvem de pontos) |
| Protocolos de campo (I²C, SPI, RS-485, CAN, BLE) | Casos em que a latência de um salto extra pesa |
| Quando é útil agrupar, cachear ou isolar a rede | Devices isolados, longe de qualquer hub |

---

## Camada de conhecimento

O hub e o firmware **guardam conhecimento**: a descrição do que sabem fazer, de quais parâmetros aceitam e de como devem ser operados. Antes de agir, o agente **busca esse conhecimento**, e só depois manda comandos.

Nem todo hardware precisa ter conhecimento próprio. Quando o device é simples (um relé, um motor, um sensor analógico), **o hub guarda o conhecimento dele** e o opera diretamente.

```mermaid
flowchart TB
    A["Agente coordenador<br/><small>Busca conhecimento e opera</small>"]

    subgraph H["Hub"]
        HK["Conhecimento<br/><small>Mapa e drivers</small>"]
        HR["Roteamento<br/><small>Comandos</small>"]
    end

    subgraph DA["Device A · firmware"]
        AK["Conhecimento"]
        AE["Execução"]
    end

    subgraph DB["Device B · simples"]
        BK["Sem conhecimento"]
        BE["Execução"]
    end

    subgraph DC["Device C · firmware"]
        CK["Conhecimento"]
        CE["Execução"]
    end

    A -. busca .-> HK
    A -->|comandos| HR

    HK -. busca .-> AK
    HR -->|comandos| AE
    HR -->|comandos| BE

    A -. busca .-> CK
    A -->|comandos| CE

    classDef agente fill:#EEEDFE,stroke:#534AB7,color:#3C3489
    classDef conhecimento fill:#FAECE7,stroke:#993C1D,color:#712B13
    classDef vazio fill:transparent,stroke:#888780,stroke-dasharray:4 3,color:#5F5E5A
    class A,HR,AE,BE,CE agente
    class HK,AK,CK conhecimento
    class BK vazio
```

- **Linha tracejada:** busca de conhecimento.
- **Linha contínua:** operação e comandos.

### Como o conhecimento chega ao hub

O hub precisa conhecer todos os devices que roteia, e isso acontece de dois jeitos, conforme o device:

| | Device sem conhecimento (simples) | Device com conhecimento (firmware) |
|---|---|---|
| **Quem fornece o conhecimento** | Uma pessoa, que **adiciona manualmente** o conhecimento ao hub | O próprio firmware, que o publica no manifesto |
| **Como entra no hub** | Cadastro de um manifesto e de um driver em `hub/drivers/` | **Leitura automática:** o hub lê o manifesto quando o device se anuncia |
| **Esforço humano** | Necessário, uma vez por tipo de device | Nenhum: ligou, o hub aprende |
| **Exemplos** | Relé, motor DC, sensor analógico, válvula | Estação meteorológica, braço robótico, fechadura inteligente |

- **Device sem conhecimento:** como o hardware não sabe se descrever, **o conhecimento deve ser adicionado ao hub**: o que o device é, como acioná-lo, quais são as capacidades e os limites seguros, e qual driver o opera (ver o segundo exemplo em [Manifesto de conhecimento](#manifesto-de-conhecimento)). Sem esse cadastro, o hub não consegue operar nem descrever o device ao agente.
- **Device com conhecimento:** o **hub lê o manifesto automaticamente** ao receber o anúncio do firmware, registra o device no seu mapa e passa a repassar esse conhecimento ao agente. Não é preciso cadastrar nada à mão, e, se o firmware for atualizado e o manifesto mudar, o hub **relê e atualiza** o registro na próxima conexão.

Nos dois casos o resultado para o agente é o mesmo: ele pergunta ao hub o que existe e recebe o conhecimento de todos os devices, sem saber de onde cada um veio.

---

## Como o hardware funciona

Todo device se encaixa em um de três perfis. O agente trata os três do mesmo jeito: pergunta o que existe, lê o conhecimento e manda comandos. O que muda é **onde o conhecimento mora** e **por onde passa a conversa**.

### Perfil 1: device inteligente via hub (Device A)

- O **firmware tem conhecimento embarcado**: um manifesto que descreve as capacidades do device (ver [Manifesto de conhecimento](#manifesto-de-conhecimento)).
- Ao ser ligado, o device **se anuncia ao hub** e entrega o manifesto.
- O hub **registra o device** no seu mapa e repassa o conhecimento ao agente quando ele pede.
- Os comandos do agente chegam ao hub, que os **roteia** para o device pelo protocolo físico adequado.
- Exemplos: estação meteorológica com microcontrolador, braço robótico com controlador próprio, fechadura inteligente.

### Perfil 2: device simples operado pelo hub (Device B)

- O hardware **não tem conhecimento**. Às vezes nem tem firmware, só pinos, um barramento ou um protocolo fixo.
- O **hub guarda o driver e o conhecimento** desse hardware: o que ele é, como acioná-lo e quais são os limites seguros.
- Para o agente, o device B **aparece igual aos outros**: o hub publica o conhecimento em nome dele.
- Quando chega um comando de alto nível (por exemplo, "ligar a bomba por 30 s"), o hub o **traduz em operações de baixo nível** (nível lógico em um GPIO, registrador em I²C, quadro em RS-485…).
- Exemplos: relés, LEDs, motores DC, sensores analógicos, válvulas solenoides.

### Perfil 3: device inteligente direto (Device C)

- O **firmware tem conhecimento embarcado** e **conectividade própria**.
- O device **se registra direto com o agente** e publica o manifesto sem passar por hub.
- Os comandos e os dados (às vezes em streaming) vão e voltam pelo canal direto.
- Exemplos: câmera IP, drone, impressora 3D com rede, gateway industrial.

### Responsabilidades do firmware

| Responsabilidade | Perfil 1 | Perfil 2 | Perfil 3 |
|---|:---:|:---:|:---:|
| Executar comandos | ✓ | ✓ (no hub) | ✓ |
| Publicar o manifesto de conhecimento | ✓ | (no hub) | ✓ |
| Anunciar-se na rede | ao hub | (no hub) | ao agente |
| Validar limites de segurança localmente | ✓ | (no hub) | ✓ |
| Reportar estado e telemetria | ✓ | (no hub) | ✓ |
| Manter conexão persistente aguardando ordens | ✓ (com o hub) | (no hub) | ✓ (com o agente) |
| Dar feedback do que já aconteceu (resultado, progresso, eventos) | ✓ | (no hub) | ✓ |

### Conexão persistente e feedback

O firmware **não age por conta própria nem fica sob consulta (polling)**. Depois de se anunciar, ele **mantém a conexão aberta** com o hub (perfil 1) ou com o agente (perfil 3) e fica **esperando ordens**. Ao mesmo tempo, ele **conta de volta tudo o que já aconteceu**, para que o agente nunca opere às cegas.

- **Escuta contínua:** o canal fica aberto (por exemplo WebSocket, MQTT, serial ou BLE com notificações). O firmware recebe o comando assim que ele é emitido, sem depender de o agente perguntar.
- **Reconexão automática:** se a conexão cair, o firmware tenta reconectar sozinho (com espera crescente entre tentativas) e **se anuncia de novo** ao voltar. Enquanto estiver offline, mantém só ações seguras e já autorizadas.
- **Confirmação de recebimento:** cada ordem recebe um `ack` imediato, aceita ou recusada (com o motivo, por exemplo "fora dos limites").
- **Feedback do que aconteceu:** o firmware reporta, na ordem em que ocorrem:
  - o **progresso** de ações longas (`em_execucao`, 40 %…);
  - o **resultado final** (`concluido`, `falhou`, `cancelado`), com o valor lido ou o erro;
  - **eventos espontâneos** (limite atingido, sensor desconectado, botão local acionado, reinício);
  - o **estado atual** assim que a conexão é restabelecida, e o histórico recente das ações que ocorreram durante a queda.
- **Correlação:** toda mensagem de feedback carrega o `id` da ordem que a originou, e o agente consegue relacionar ordem e resultado mesmo que cheguem fora de hora.
- **Heartbeat:** o firmware envia sinais periódicos de vida, e o hub ou o agente detecta quando um device parou de responder.

```mermaid
sequenceDiagram
    participant Ag as Agente / Hub
    participant FW as Firmware

    FW->>Ag: Anuncia-se + manifesto
    Note over Ag,FW: Conexão persistente aberta
    FW-->>Ag: heartbeat (periódico)
    Ag->>FW: ordem #42: read_humidity
    FW-->>Ag: ack #42 (aceita)
    FW-->>Ag: resultado #42: concluido, 22%
    FW-->>Ag: evento: sensor_desconectado
    Note over Ag,FW: Conexão cai
    FW->>Ag: Reconecta + estado atual + ações ocorridas na queda
```

> **Segurança:** os limites físicos (corrente máxima, ângulo máximo, temperatura de corte) devem ser validados **o mais perto do hardware possível**, no firmware ou no driver do hub, e nunca apenas no agente.

---

## Fluxo de uma operação

Exemplo: o agente precisa regar uma planta usando um sensor de umidade (Device A, com conhecimento) e uma bomba d'água (Device B, simples).

```mermaid
sequenceDiagram
    participant Ag as Agente coordenador
    participant Hub as Hub
    participant A as Device A (sensor)
    participant B as Device B (bomba)

    Note over A,Hub: Ao ligar
    A->>Hub: Anuncia-se + envia manifesto
    Hub->>Hub: Registra A e carrega driver de B

    Note over Ag,Hub: Descoberta
    Ag->>Hub: Quais devices e capacidades existem?
    Hub-->>Ag: Conhecimento de A (do firmware) + B (do hub)

    Note over Ag,B: Operação
    Ag->>Hub: Ler umidade em A
    Hub->>A: read_humidity
    A-->>Hub: 22%
    Hub-->>Ag: 22%
    Ag->>Hub: Ligar bomba B por 30 s
    Hub->>B: GPIO 17 = HIGH (30 s)
    Hub-->>Ag: Concluído
```

---

## Manifesto de conhecimento

Cada fonte de conhecimento (firmware ou hub) publica um manifesto em formato padronizado. Rascunho do formato:

```yaml
device:
  id: sensor-umidade-01
  tipo: sensor
  perfil: firmware-via-hub        # firmware-via-hub | simples | direto
  descricao: Sensor capacitivo de umidade do solo

capacidades:
  - nome: read_humidity
    descricao: Lê a umidade do solo em porcentagem
    retorno: { tipo: number, unidade: "%", faixa: [0, 100] }

  - nome: calibrate
    descricao: Calibra os pontos seco e molhado
    parametros:
      - { nome: ponto, tipo: enum, valores: [seco, molhado] }

eventos:                          # o que o firmware reporta por conta própria
  - { nome: sensor_desconectado, descricao: Perda de leitura do sensor }

limites:
  intervalo_minimo_leitura_ms: 500
  heartbeat_s: 10
```

Para um device simples, o **hub** publica o manifesto em nome dele, apontando para o driver que sabe operá-lo:

```yaml
device:
  id: bomba-01
  tipo: atuador
  perfil: simples
  descricao: Bomba d'água 12 V acionada por relé
  driver: gpio-relay              # driver que mora no hub
  conexao: { gpio: 17 }

capacidades:
  - nome: run
    descricao: Liga a bomba por um tempo determinado
    parametros:
      - { nome: duracao_s, tipo: number, faixa: [1, 120] }

limites:
  tempo_maximo_continuo_s: 120
  pausa_minima_s: 60
```

---

## Estrutura do repositório

Organização proposta:

```
agente-hub/
├── agent/            # Agente coordenador: descoberta, planejamento e execução
├── hub/              # Hub: registro, roteamento e drivers
│   └── drivers/      # Conhecimento e drivers de devices simples
├── firmware/         # SDK de firmware para devices com conhecimento
│   ├── simulators/   # Firmwares simulados (via hub e direto)
│   └── examples/     # Exemplos por placa (ESP32, RP2040, STM32…)
├── spec/             # Especificação do manifesto e do protocolo
└── docs/             # Diagramas e guias
```

---

## Como contribuir

O projeto ainda está na fase de arquitetura, e as contribuições mais úteis agora são:

1. **Discutir a especificação** do manifesto e do protocolo (em `spec/`).
2. **Propor drivers** para hardware simples comum (relés, servos, sensores).
3. **Portar o SDK de firmware** para novas placas.
4. **Revisar a segurança**: limites físicos, autenticação de devices e isolamento de rede.

Abra uma issue antes de grandes mudanças para alinharmos a direção.

---

## Licença

Distribuído sob a [Licença Apache 2.0](LICENSE).
