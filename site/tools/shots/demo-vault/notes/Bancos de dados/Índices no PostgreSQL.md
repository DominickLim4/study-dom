---
id: {{id:note:indices}}
created: {{d:-41}}
tags: [postgresql, desempenho]
marker: [fixada, alta]
---
Um índice é uma estrutura à parte que aponta para as linhas da tabela. Ele troca espaço e um pouco de custo de escrita por leituras muito mais rápidas: em vez de percorrer a tabela inteira, o banco desce por uma árvore até as linhas que interessam.

## Quando um índice ajuda

O índice padrão do PostgreSQL é uma **B-tree**. Ela serve para igualdade e para intervalos (`=`, `<`, `>`, `BETWEEN`, `ORDER BY`), desde que a consulta filtre pelas colunas na ordem em que o índice foi criado.

```sql
-- pedidos de um cliente, do mais recente para o mais antigo
CREATE INDEX pedidos_cliente_data_idx
  ON pedidos (cliente_id, criado_em DESC);

EXPLAIN ANALYZE
SELECT id, total
FROM pedidos
WHERE cliente_id = 42
ORDER BY criado_em DESC
LIMIT 20;
```

Com o índice, o plano troca o `Seq Scan` por um `Index Scan` e o `Sort` desaparece: as linhas já saem na ordem pedida.

![[plano-de-consulta.png|Antes e depois do índice no plano da consulta]]

## Tipos que mais uso

| Tipo | Serve para | Exemplo |
| --- | --- | --- |
| B-tree | Igualdade, intervalos, ordenação | `WHERE criado_em > now() - interval '7 days'` |
| Hash | Só igualdade | `WHERE token = $1` |
| GIN | Valores compostos: `jsonb`, arrays, busca textual | `WHERE tags @> '{redis}'` |
| BRIN | Tabelas enormes com dados em ordem física | Logs por data de inserção |

## Armadilhas

> Um índice só é usado se a consulta conseguir “enxergar” a coluna como ela foi indexada.

- Função na coluna derruba o índice: `WHERE lower(email) = …` precisa de um índice em `lower(email)`.
- Índice composto vale da esquerda para a direita: `(cliente_id, criado_em)` não ajuda um filtro só por `criado_em`.
- Cada índice a mais deixa `INSERT` e `UPDATE` mais lentos. Conferir os que nunca são usados em `pg_stat_user_indexes`.

Ligado a [[Transações e isolamento]] (índices e bloqueios) e a [[Cache com Redis]], que é a outra saída quando a consulta já está boa e o volume de leituras continua alto.

```card
id: c-indices-composto
front: "Um índice em `(cliente_id, criado_em)` ajuda uma consulta que filtra só por `criado_em`?"
back: "Em geral não: um índice composto é lido da esquerda para a direita, então precisa do filtro em `cliente_id`."
```

```card
id: c-indices-funcao
front: "Por que `WHERE lower(email) = $1` ignora um índice em `email`?"
back: "Porque a consulta compara o resultado de uma função. A saída é um índice de expressão: `CREATE INDEX ON usuarios (lower(email))`."
```

- [ ] Rodar `EXPLAIN ANALYZE` nas três consultas mais lentas da API @due({{d:0}}) @priority(high)
- [ ] Ler sobre índices parciais @due({{d:2}})
