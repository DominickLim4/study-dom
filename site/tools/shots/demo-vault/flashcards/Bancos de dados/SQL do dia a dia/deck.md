---
type: deck
id: {{id:deck:sql}}
title: "SQL do dia a dia"
description: "Consultas, junções e agregações que caem em toda entrevista."
color: blue
---
```card
id: c-sql-1
front: "Diferença entre `WHERE` e `HAVING`"
back: "`WHERE` filtra linhas antes do agrupamento; `HAVING` filtra grupos depois do `GROUP BY`."
```

```card
id: c-sql-2
front: "O que um `LEFT JOIN` devolve quando não há par na tabela da direita?"
back: "A linha da esquerda, com as colunas da direita em `NULL`."
```

```card
id: c-sql-3
front: "Como contar valores distintos de uma coluna?"
back: "`COUNT(DISTINCT coluna)`"
```

```card
id: c-sql-4
front: "`NULL = NULL` é verdadeiro?"
back: "Não: o resultado é `NULL`. Para comparar, use `IS NULL` ou `IS NOT DISTINCT FROM`."
```

```card
id: c-sql-5
front: "Para que serve uma CTE (`WITH`)?"
back: "Dar nome a uma subconsulta e reutilizá-la; com `RECURSIVE`, percorrer hierarquias."
```

```card
id: c-sql-6
front: "O que faz `ROW_NUMBER() OVER (PARTITION BY cliente ORDER BY data)`?"
back: "Numera as linhas de cada cliente pela data, recomeçando em 1 a cada cliente."
```

```card
id: c-sql-7
front: "Diferença entre `UNION` e `UNION ALL`"
back: "`UNION` remove repetidas (e custa uma ordenação); `UNION ALL` mantém todas."
```

```card
id: c-sql-8
front: "Quando usar `EXISTS` em vez de `IN`?"
back: "Para testar se há ao menos uma linha relacionada: para na primeira e lida bem com `NULL`."
```
