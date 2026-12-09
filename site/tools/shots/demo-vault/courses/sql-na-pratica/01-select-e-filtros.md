---
type: lesson
id: {{id:lesson:sql-na-pratica/01-select-e-filtros}}
course: {{id:course:sql-na-pratica}}
title: "SELECT e filtros"
---
Toda consulta começa dizendo o que trazer e de onde: `SELECT cliente, total FROM pedidos`.

## Filtrar linhas

O `WHERE` deixa passar só as linhas que atendem à condição: `WHERE total > 100 AND status = 'pago'`. Para valores ausentes, use `IS NULL`, nunca `= NULL`.

## Ordenar e limitar

`ORDER BY total DESC LIMIT 10` traz os dez maiores pedidos.
