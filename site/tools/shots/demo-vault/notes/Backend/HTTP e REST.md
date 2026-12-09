---
id: {{id:note:http}}
created: {{d:-63}}
tags: [http, api]
---
REST não é um protocolo: é um jeito de usar o HTTP em que cada coisa tem um endereço (recurso) e os métodos dizem o que fazer com ela.

## Métodos e idempotência

| Método | Uso | Idempotente | Seguro |
| --- | --- | --- | --- |
| `GET` | Ler | Sim | Sim |
| `PUT` | Substituir inteiro | Sim | Não |
| `PATCH` | Mudar parte | Não necessariamente | Não |
| `POST` | Criar, ações | Não | Não |
| `DELETE` | Remover | Sim | Não |

Idempotente: repetir a mesma requisição deixa o servidor no mesmo estado. É o que permite **tentar de novo** depois de um tempo esgotado sem duplicar nada.

## Códigos que importam

- `201 Created` com o cabeçalho `Location` ao criar.
- `204 No Content` quando não há corpo de resposta.
- `400` para entrada inválida, `401` sem autenticação, `403` sem permissão, `404` não existe, `409` conflito de versão.
- `429 Too Many Requests` com `Retry-After`.

```card
id: c-http-idempotente
front: "Por que `PUT` é idempotente e `POST` não?"
back: "`PUT` substitui o recurso inteiro pelo mesmo conteúdo, então repetir dá o mesmo estado; `POST` costuma criar algo novo a cada chamada."
```
