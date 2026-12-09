---
type: lesson
id: {{id:lesson:python-para-backend/03-async-e-await}}
course: {{id:course:python-para-backend}}
title: "async e await"
---
Um serviço web passa boa parte do tempo esperando: o banco, outra API, o disco. Com `async` e `await`, enquanto uma tarefa espera, outra roda.

## O laço de eventos

Uma função `async def` devolve uma corrotina. O `await` pausa a corrotina até o resultado chegar e devolve a vez ao laço de eventos do `asyncio`, que segue com as outras.

## Esperar várias de uma vez

`await asyncio.gather(a(), b())` roda as duas e espera pelas duas: o tempo total fica perto do da mais lenta, não da soma.
