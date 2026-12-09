---
type: deck
id: {{id:deck:http}}
title: "HTTP e APIs"
description: "Códigos de status, cabeçalhos e métodos."
color: teal
---
```card
id: c-http-1
front: "O que significa `409 Conflict`?"
back: "A requisição conflita com o estado atual do recurso, como uma versão desatualizada."
```

```card
id: c-http-2
front: "Para que serve o cabeçalho `ETag`?"
back: "Identificar a versão de um recurso; com `If-None-Match`, o servidor responde `304` se nada mudou."
```

```card
id: c-http-3
front: "Diferença entre `401` e `403`"
back: "`401`: não autenticado. `403`: autenticado, mas sem permissão."
```

```card
id: c-http-4
front: "O que o `Retry-After` indica?"
back: "Quanto tempo esperar antes de tentar de novo, em geral junto com `429` ou `503`."
```

```card
id: c-http-5
front: "Qual método usar para atualizar só um campo?"
back: "`PATCH`."
```
