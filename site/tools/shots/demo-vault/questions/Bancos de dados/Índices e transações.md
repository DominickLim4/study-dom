# Índices e transações

```quiz
id: q-idx-1
question: "Qual é o nível de isolamento padrão do PostgreSQL?"
options: ["Read uncommitted", "Read committed", "Repeatable read", "Serializable"]
answer: 1
explanation: "No read committed, cada comando vê o que já tinha sido confirmado quando ele começou."
```

```quiz
id: q-idx-2
question: "Um índice composto em `(cliente_id, criado_em)` serve bem a uma consulta que filtra só por `criado_em`."
options: [Certo, Errado]
answer: 1
explanation: "O índice está ordenado primeiro por `cliente_id`. Sem a primeira coluna no filtro, em geral ele não ajuda a buscar."
```

```quiz
id: q-idx-3
question: "O que o `EXPLAIN ANALYZE` faz que o `EXPLAIN` sozinho não faz?"
options: ["Executa a consulta e mostra o tempo e as linhas reais de cada etapa", "Cria os índices que faltam", "Mostra o plano sem executar a consulta"]
answer: 0
explanation: "Como ele executa de verdade, cuidado com `UPDATE` e `DELETE`: rode dentro de uma transação e desfaça com `ROLLBACK`."
```

```quiz
id: q-idx-4
question: "Quais destas propriedades fazem parte do ACID?"
options: [Atomicidade, Consistência, Disponibilidade, Durabilidade]
answer: [0, 1, 3]
explanation: "ACID é atomicidade, consistência, isolamento e durabilidade. Disponibilidade é do teorema CAP."
```

```quiz
id: q-idx-5
question: "Cada índice a mais numa tabela deixa os `INSERT` nela um pouco mais lentos."
options: [Certo, Errado]
answer: 0
explanation: "Cada linha nova também é gravada em cada índice da tabela."
```
