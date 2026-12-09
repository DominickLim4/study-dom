---
type: lesson
id: {{id:lesson:sql-na-pratica/03-agrupar-e-contar}}
course: {{id:course:sql-na-pratica}}
title: "Agrupar e contar"
---
`GROUP BY cliente_id` junta as linhas de cada cliente numa só, e as agregações resumem cada grupo: `COUNT(*)`, `SUM(total)`, `AVG(total)`.

## Filtrar grupos

O `WHERE` filtra antes de agrupar; o `HAVING` filtra depois: `HAVING COUNT(*) >= 3` deixa só os clientes com três pedidos ou mais.
