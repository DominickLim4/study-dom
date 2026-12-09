---
type: lesson
id: {{id:lesson:sql-na-pratica/02-juncoes}}
course: {{id:course:sql-na-pratica}}
title: "Junções"
---
Os pedidos guardam só o `cliente_id`; o nome está na tabela de clientes. A junção traz as duas lado a lado.

## INNER e LEFT

`INNER JOIN clientes c ON c.id = p.cliente_id` traz só os pedidos com cliente. O `LEFT JOIN` traz todos os pedidos, e as colunas do cliente vêm vazias quando não há par.
