# Protocolo — Hadia v0.1

Como agente, hub e firmware conversam. O protocolo é pequeno de propósito: **registrar devices**, **mandar ordens** e **receber o resultado**, tudo por uma conexão persistente. O formato dos devices está em [manifest.md](manifest.md).

## Visão geral

```
Agente ◄══ WebSocket ══► Hub ◄══ WebSocket ══► Firmware        (perfil 1: via hub)
Agente ◄══ WebSocket ══════════════════════► Firmware          (perfil 3: direto)
```

- **Quem conecta é sempre quem fica "embaixo"**: o firmware conecta no hub (ou no agente), e o hub conecta no agente. Assim devices atrás de NAT ou de redes fechadas funcionam, e **não há polling**: ordens descem pelo mesmo socket em que o device se anunciou.
- Os dois lados do protocolo são idênticos: o agente trata um hub e um firmware direto do mesmo jeito (ambos publicam devices e recebem ordens).
- O hub é **transparente**: repassa ordens e respostas sem interpretá-las. Quem decide é o device.

## Transporte

| Item | Valor |
|---|---|
| Transporte | WebSocket (RFC 6455), mensagens de texto, **uma mensagem = um objeto JSON** UTF-8 |
| Endpoint do firmware | `ws://<hub ou agente>/firmware` |
| Endpoint do hub | `ws://<agente>/hub` |
| Tipo de mensagem | campo `t` (string) em toda mensagem |
| Ordem | mensagens de um socket chegam na ordem em que foram enviadas |

Mensagens com `t` desconhecido ou JSON inválido DEVEM ser ignoradas (não derrubam a conexão).

## Mensagens

### `register`

Direção: firmware → hub/agente, hub → agente.
O emissor anuncia **o conjunto completo** de devices que ele expõe. É um *snapshot*: substitui o que o receptor sabia sobre esses ids.

```json
{
  "t": "register",
  "firmware": "simulator-5100",
  "devices": [
    { "id": "luz-sala", "name": "Luz da sala", "type": "Lâmpada", "status": "online",
      "state": { "energia": "ligada", "brilho": 100 }, "manifest": { "description": "…", "actions": {}, "rules": [] } }
  ]
}
```

| Campo | Descrição |
|---|---|
| `firmware` | Nome do emissor, só para diagnóstico (opcional para hubs). |
| `devices` | Lista de [devices](manifest.md#estrutura), cada um com `manifest` e `state`. |

O emissor DEVE enviar `register`:

1. logo que a conexão abre (inclusive a cada reconexão);
2. **a cada mudança de estado** do device, inclusive as que **não** vieram de uma ordem (botão local, timer interno, sensor);
3. quando um device muda de `status` ou o manifesto muda.

O receptor DEVE guardar `manifest` e `state` recebidos, substituindo os anteriores, e DEVE associar cada `id` à conexão que o anunciou: **é por essa conexão que as ordens para aquele device serão enviadas**. Se o mesmo `id` for anunciado por outra conexão, a mais recente vence.

### `invoke`

Direção: agente → hub → firmware (ou agente → firmware).
Ordem para executar uma ação em um device.

```json
{ "t": "invoke", "id": 42, "device_id": "luz-sala", "action": "definir_brilho", "value": 70, "confirmed": false, "source": "agente" }
```

| Campo | Tipo | Descrição |
|---|---|---|
| `id` | inteiro | Identificador da ordem, único **por conexão e sentido**. Correlaciona a resposta. |
| `device_id` | string | Device alvo. |
| `action` | string | Nome de uma ação do manifesto. |
| `value` | número | Presente quando a ação tem `param`. |
| `confirmed` | booleano | `true` só se a pessoa confirmou explicitamente (ver regra `confirm`). Padrão `false`. |
| `source` | string | Origem: `agente`, `agendamento` ou `manual`. Para registro/auditoria; não altera as regras. |

Ao repassar uma ordem, o hub DEVE trocar o `id` por um próprio (por conexão) e restaurar o original na resposta.

### `res`

Direção: oposta à da ordem. Resposta final a um `invoke`, com o mesmo `id`. **Toda ordem recebe exatamente uma `res`.**

```json
{ "t": "res", "id": 42, "result": { "ok": true, "state": { "energia": "ligada", "brilho": 70 } } }
```

`result` tem uma de três formas:

| Forma | Quando |
|---|---|
| `{ "ok": true, "state": { … } }` | Executou. `state` é o estado **completo** do device depois da ação. |
| `{ "ok": false, "error": "texto" }` | Recusou ou falhou. `error` é uma explicação em português para a IA e para a pessoa. |
| `{ "ok": false, "needs_confirmation": true, "error": "texto" }` | Bloqueada por regra `confirm`. A ordem **não** foi executada; reenviar com `confirmed: true` após a confirmação da pessoa. |

Motivos de recusa que o device DEVE tratar: device offline, ação inexistente, valor ausente/inválido ou fora de `[min, max]`, regra `cooldown` em vigor (informando o tempo restante) e regra `confirm` sem confirmação. Depois de uma `res` com `ok: true`, o device DEVE enviar também um `register` atualizado (ou já tê-lo enviado com o novo estado).

## Presença

Um device está **online** enquanto as duas condições valerem: (1) a conexão do emissor está aberta e (2) o último `register` trouxe `status: "online"`.

- **A conexão é a presença.** Quando o socket de um firmware fecha, o hub marca imediatamente os devices dele como `offline` e republica para o agente. Quando o hub cai, o agente trata todos os devices dele como offline. Não há *timeout* de heartbeat de aplicação.
- **Conexões mortas** (cabo puxado, NAT que expirou): o lado servidor envia um frame **ping** do WebSocket a cada **15 s**; se não recebe **pong** até o próximo ciclo, encerra a conexão.
- **Reconexão:** quem é cliente DEVE reconectar sozinho após uma queda, com espera crescente (1 s, 2 s, 4 s, limitada a 5 s), e reenviar `register` ao abrir. O estado dos devices é sempre reanunciado, nunca presumido.
- Um device PODE reportar `status: "offline"` por conta própria (ex.: sensor desconectado) mantendo a conexão aberta.
- Ordens para device offline DEVEM falhar rápido, com `res` `ok: false`, e não ficar na fila.

## Prazos

| Salto | Prazo para a `res` |
|---|---|
| hub → firmware | 4 s |
| agente → hub (ou firmware direto) | 5 s |

Sem resposta no prazo, quem enviou DEVE devolver `ok: false` com um erro de *timeout* e NÃO DEVE reenviar a ordem automaticamente: o efeito pode já ter ocorrido, e o estado real chega no próximo `register`.

## Fluxos

### Perfil 1: ordem via hub

```mermaid
sequenceDiagram
    participant Ag as Agente
    participant Hub as Hub
    participant FW as Firmware

    FW->>Hub: register (devices + manifestos)
    Hub->>Ag: register (todos os devices)
    Ag->>Hub: invoke #7 luz-sala.definir_brilho 70
    Hub->>FW: invoke #3 luz-sala.definir_brilho 70
    FW-->>Hub: res #3 ok, state
    Hub-->>Ag: res #7 ok, state
    FW->>Hub: register (novo estado)
    Hub->>Ag: register (novo estado)
```

### Perfil 3: firmware direto

```mermaid
sequenceDiagram
    participant Ag as Agente
    participant FW as Firmware

    FW->>Ag: register (devices + manifestos)
    Ag->>FW: invoke #1 cortina.definir_abertura 40
    FW-->>Ag: res #1 ok, state
    Note over Ag,FW: Conexão cai → devices offline no agente
    FW->>Ag: reconecta + register
```

### Ação que exige confirmação

```mermaid
sequenceDiagram
    participant P as Pessoa
    participant Ag as Agente
    participant FW as Firmware

    P->>Ag: "Abra o portão"
    Ag->>FW: invoke portao.abrir (confirmed: false)
    FW-->>Ag: res needs_confirmation
    Ag->>P: "O portão exige confirmação. Confirma?"
    P->>Ag: "Confirmo"
    Ag->>FW: invoke portao.abrir (confirmed: true)
    FW-->>Ag: res ok, state { posicao: aberto }
```

## Como o agente usa o protocolo

Não faz parte do protocolo, mas é o uso previsto: o agente transforma o que recebeu em ferramentas para o modelo de IA (ex.: *function calling*). `register` alimenta `list_devices`/`describe_device` (a IA lê `manifest.description`, `actions` e `rules`), e `invoke_device` vira uma ordem `invoke`. Mensagens de `error` e `needs_confirmation` são devolvidas à IA como resultado da ferramenta, e é ela quem explica à pessoa e pede a confirmação.

## Segurança

A v0.1 **não tem autenticação nem cifra**: use apenas em rede local de confiança (`ws://localhost`). Antes de expor o hub ou o agente além disso:

- usar `wss://` (TLS);
- autenticar cada conexão (token no `Authorization` do handshake) e restringir quais `id`s cada conexão pode anunciar, para um device não se passar por outro;
- manter a validação de limites físicos no firmware/driver, nunca apenas no agente.

## Planejado (v0.2)

Previsto no desenho do projeto, **ainda não implementado**. Os formatos abaixo são propostas.

| Recurso | Proposta |
|---|---|
| **`ack` separado** | `{ "t": "ack", "id": 42, "accepted": true }` imediato ao receber a ordem, antes do resultado (hoje a `res` faz as duas coisas). |
| **Progresso** | `{ "t": "progress", "id": 42, "status": "em_execucao", "percent": 40 }` para ações longas. |
| **Eventos espontâneos** | `{ "t": "event", "device_id": "…", "name": "sensor_desconectado", "data": {} }`, declarados em `manifest.events`. |
| **Estados terminais** | `concluido`, `falhou`, `cancelado` com valor lido ou erro, e cancelamento de ordens (`{ "t": "cancel", "id": 42 }`). |
| **Histórico na reconexão** | Ao reconectar, o firmware envia as ações ocorridas durante a queda junto com o `register`. |
| **Heartbeat de aplicação** | Intervalo declarado pelo device para transportes sem ping (serial, BLE). |
| **Descoberta sob demanda** | `{ "t": "describe", "device_id": "…" }` para reler o manifesto sem esperar um `register`. |
| **Parâmetros múltiplos e retorno tipado** | `params` nomeados e `returns` em ações de leitura. |
| **Autenticação** | Token no handshake e escopo de ids por conexão. |

## Conformidade da implementação de referência

Este repositório implementa o que está descrito fora da seção "Planejado":

| Papel | Onde |
|---|---|
| Agente | `agent/` (`hubLink.js`: servidor `/hub` e `/firmware`) |
| Hub | `hub/` (cliente do agente, servidor `/firmware`) |
| Firmware | `firmware/simulators/hub-simulator` (via hub) e `firmware/simulators/direct-simulator` (direto) |
