# spec

Especificação do Hadia (v0.1): o manifesto de conhecimento e o protocolo de comunicação.

| Documento | Conteúdo |
|---|---|
| [manifest.md](manifest.md) | O que um device publica sobre si: ações, parâmetros, regras. Exemplos para os três perfis. |
| [manifest.schema.json](manifest.schema.json) | JSON Schema do device + manifesto. |
| [protocol.md](protocol.md) | Mensagens (`register`, `invoke`, `res`), presença, reconexão, prazos, fluxos e o que está planejado para a v0.2. |

A implementação de referência está em `agent/`, `hub/` e `firmware/`.
