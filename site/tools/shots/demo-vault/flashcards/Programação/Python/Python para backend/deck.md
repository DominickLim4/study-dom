---
type: deck
id: {{id:deck:py}}
title: "Python para backend"
description: "Detalhes da linguagem que aparecem no código de API."
color: yellow
---
```card
id: c-py-1
front: "O que `@functools.cache` faz?"
back: "Guarda o resultado de cada chamada pelos argumentos; a mesma chamada não roda duas vezes."
```

```card
id: c-py-2
front: "Diferença entre `list` e `tuple`"
back: "`list` é mutável; `tuple` é imutável e pode ser chave de dicionário."
```

```card
id: c-py-3
front: "Para que serve `with open(...) as f`?"
back: "Garante que o arquivo é fechado no fim do bloco, mesmo com exceção."
```

```card
id: c-py-4
front: "O que `async def` devolve ao ser chamada?"
back: "Uma corrotina, que só executa quando aguardada com `await` ou agendada num laço de eventos."
```

```card
id: c-py-5
front: "Como criar um dicionário a partir de duas listas?"
back: "`dict(zip(chaves, valores))`"
```

```card
id: c-py-6
front: "Por que não usar lista mutável como valor padrão de parâmetro?"
back: "O valor padrão é criado uma vez só e compartilhado entre as chamadas."
```
