# Manifesto de conhecimento — Hadia v0.1

O **manifesto** é o conhecimento que um device publica sobre si mesmo: o que ele é, o que sabe fazer, quais parâmetros aceita e quais **regras** o agente deve respeitar. É com ele que o agente opera um hardware que nunca viu antes.

- Formato no fio: **JSON** (UTF-8). YAML é aceito como formato de autoria, mas deve ser convertido para JSON antes de ser publicado.
- Quem publica: o **firmware** (perfis 1 e 3) ou o **hub**, em nome de devices simples (perfil 2). O consumidor não precisa saber a diferença.
- Validação formal: [`manifest.schema.json`](manifest.schema.json).
- As palavras **DEVE**, **NÃO DEVE** e **PODE** têm o sentido usual de especificações (obrigatório, proibido, opcional).

## Estrutura

Um device é descrito por um objeto de *anúncio* (identidade + estado) que carrega o manifesto:

```json
{
  "id": "luz-sala",
  "name": "Luz da sala",
  "type": "Lâmpada",
  "status": "online",
  "state": { "energia": "desligada", "brilho": 100 },
  "manifest": { "...": "ver abaixo" }
}
```

| Campo | Tipo | Obrig. | Descrição |
|---|---|:---:|---|
| `id` | string | ✓ | Identificador único e estável do device dentro do sistema. Minúsculas, números e `-`. |
| `name` | string | ✓ | Nome legível, mostrado a pessoas e à IA. |
| `type` | string | ✓ | Categoria livre (`Lâmpada`, `Atuador`, `Sensor`…). |
| `status` | `"online"` \| `"offline"` | ✓ | Disponibilidade reportada pelo próprio device. Quem o roteia ainda pode considerá-lo offline se a conexão cair (ver [protocolo](protocol.md#presença)). |
| `state` | objeto | ✓ | Estado atual: pares `chave → valor` (string, número ou booleano). É a fonte da verdade e DEVE refletir o hardware. |
| `manifest` | objeto | ✓ | O conhecimento do device (abaixo). |

### `manifest`

| Campo | Tipo | Obrig. | Descrição |
|---|---|:---:|---|
| `description` | string | ✓ | O que o device é, em uma frase. A IA lê isto. |
| `actions` | objeto | ✓ | Mapa `nome da ação → definição`. Pelo menos uma ação. |
| `rules` | array | ✓ | Regras que limitam as ações. Pode ser `[]`. |
| `events` | array | | Eventos que o device reporta por conta própria (reservado, ver [protocolo](protocol.md#planejado-v02)). |
| `profile` | `"firmware-via-hub"` \| `"simples"` \| `"direto"` | | Perfil do device (ver README). Informativo. |
| `driver` | string | | Perfil `simples`: nome do driver do hub que opera o hardware. |
| `connection` | objeto | | Perfil `simples`: parâmetros físicos para o driver (ex.: `{ "gpio": 17 }`). |

### Ação (`actions.<nome>`)

O nome da ação é a chave do mapa: minúsculas, números e `_` (`ligar`, `definir_brilho`).

| Campo | Tipo | Obrig. | Descrição |
|---|---|:---:|---|
| `description` | string | | O que a ação faz. Recomendado: melhora a escolha da IA. |
| `param` | objeto | | Parâmetro da ação. Sem `param`, a ação não recebe valor. v0.1 aceita **um** parâmetro, enviado como `value`. |
| `set` | objeto | | Efeito declarativo: pares `chave → valor` aplicados ao `state` ao executar. **Informativo**: permite ao agente prever o resultado. |
| `set_param` | string | | Chave do `state` que recebe o valor de `param` ao executar. Informativo. |

> `set` e `set_param` descrevem o efeito esperado. Quem executa a ação **é o device**, e o `state` devolvido na resposta é que vale.

#### `param`

| Campo | Tipo | Descrição |
|---|---|---|
| `type` | `"number"` (padrão) | v0.1 só define `number`. |
| `min`, `max` | número | Limites **inclusivos**. Ambos obrigatórios para `number`. |
| `unit` | string | Unidade, só para exibição (`%`, `°C`, `min`). |

Valor ausente, não numérico ou fora de `[min, max]` DEVE ser recusado pelo device, e não ajustado em silêncio.

### Regras (`rules[]`)

Toda regra tem `type`, `actions` (lista de ações a que se aplica) e `text` (explicação em linguagem natural, que é repassada à IA e à pessoa quando a regra bloqueia algo).

| `type` | Campos extras | Significado |
|---|---|---|
| `confirm` | — | A ação só executa se a ordem chegar com `confirmed: true`. O agente só DEVE enviar `confirmed: true` depois de uma **confirmação explícita da pessoa** na conversa. Sem isso, o device responde `needs_confirmation`. |
| `cooldown` | `seconds` (número > 0) | Intervalo mínimo entre duas execuções bem-sucedidas **de qualquer ação listada** em `actions`. Dentro do intervalo, a ordem é recusada com o tempo restante. |

Tipos desconhecidos DEVEM ser tratados como bloqueantes por quem os executa e ignorados (com aviso) por quem só os lê: na dúvida, o agente não age.

**Quem aplica as regras.** O **device é a autoridade**: DEVE validar `param` e `rules` ele mesmo (limites físicos o mais perto do hardware possível). Hub e agente PODEM validar antes, só para responder mais rápido e com mensagens melhores. Nunca basta validar só no agente.

## Exemplos

### Device com conhecimento (firmware)

```json
{
  "id": "ar-quarto",
  "name": "Ar-condicionado",
  "type": "Climatizador",
  "status": "online",
  "state": { "energia": "desligado", "temperatura": 24 },
  "manifest": {
    "description": "Ar-condicionado split do quarto.",
    "actions": {
      "ligar":    { "description": "Liga o aparelho.",    "set": { "energia": "ligado" } },
      "desligar": { "description": "Desliga o aparelho.", "set": { "energia": "desligado" } },
      "definir_temperatura": {
        "description": "Liga e ajusta a temperatura.",
        "param": { "type": "number", "min": 16, "max": 30, "unit": "°C" },
        "set": { "energia": "ligado" },
        "set_param": "temperatura"
      }
    },
    "rules": [
      {
        "type": "cooldown",
        "seconds": 180,
        "actions": ["ligar", "desligar"],
        "text": "Intervalo mínimo de 3 min entre ligar/desligar (proteção do compressor)."
      }
    ]
  }
}
```

### Ação que exige confirmação

```json
{
  "id": "portao",
  "name": "Portão da garagem",
  "type": "Atuador",
  "status": "online",
  "state": { "posicao": "fechado" },
  "manifest": {
    "description": "Portão motorizado da garagem.",
    "actions": {
      "abrir":  { "set": { "posicao": "aberto" } },
      "fechar": { "set": { "posicao": "fechado" } }
    },
    "rules": [
      { "type": "confirm", "actions": ["abrir"], "text": "Abrir o portão exige confirmação explícita do usuário." }
    ]
  }
}
```

### Device simples (publicado pelo hub)

```json
{
  "id": "bomba-01",
  "name": "Bomba d'água",
  "type": "Atuador",
  "status": "online",
  "state": { "bomba": "desligada" },
  "manifest": {
    "profile": "simples",
    "driver": "gpio-relay",
    "connection": { "gpio": 17 },
    "description": "Bomba d'água 12 V acionada por relé.",
    "actions": {
      "ligar": {
        "description": "Liga a bomba por um tempo determinado.",
        "param": { "type": "number", "min": 1, "max": 120, "unit": "s" },
        "set": { "bomba": "ligada" },
        "set_param": "duracao_s"
      },
      "desligar": { "set": { "bomba": "desligada" } }
    },
    "rules": [
      { "type": "cooldown", "seconds": 60, "actions": ["ligar"], "text": "Pausa mínima de 60 s entre acionamentos." }
    ]
  }
}
```

## Evolução e compatibilidade

- A versão da especificação é `0.1`. Enquanto a versão principal for `0`, qualquer campo pode mudar entre versões.
- Campos desconhecidos DEVEM ser ignorados por leitores (extensibilidade); só `rules` com `type` desconhecido têm tratamento especial (acima).
- O manifesto PODE mudar a qualquer momento (atualização de firmware): quem o recebe DEVE substituir o conhecimento anterior pelo novo, e não mesclar. A republicação acontece no próximo `register` (ver [protocolo](protocol.md#register)).

## Diferenças em relação ao rascunho do README

O rascunho em YAML do README usa chaves em português (`capacidades`, `limites`, `eventos`) e parâmetros em lista. Esta versão adota nomes em inglês no fio (`actions`, `rules`, `events`), alinhados à implementação de referência, e substitui `limites` por `param.min/max` e por `rules` (`cooldown`), que são verificáveis por máquina. O retorno tipado de capacidades de leitura (`retorno`) e os parâmetros múltiplos ficam para uma próxima versão.
