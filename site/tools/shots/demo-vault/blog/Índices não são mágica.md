---
type: post
id: {{id:post:indices}}
created: {{t:-3@20:40}}
title: "Índices não são mágica"
date: {{d:-3}}
labels: ["postgresql", "desempenho"]
draft: false
---
Na semana passada uma consulta da API levava 1,8 segundo. Criei um índice e ela continuou lenta. O problema não era a falta de índice: era a consulta.

## O filtro escondido

A consulta fazia `WHERE lower(email) = $1`. O índice estava em `email`. Para o PostgreSQL, `lower(email)` é outra coisa: ele não consegue usar a ordem guardada no índice para achar o resultado de uma função.

```sql
CREATE INDEX usuarios_email_lower_idx ON usuarios (lower(email));
```

Com um índice de expressão, o plano trocou o `Seq Scan` por um `Index Scan` e o tempo caiu para 3 milissegundos.

## O que fica

- Ler o plano com `EXPLAIN ANALYZE` antes de criar qualquer índice.
- Indexar exatamente o que a consulta compara.
- Conferir depois se o índice está sendo usado: índice sem uso só deixa as escritas mais lentas.
