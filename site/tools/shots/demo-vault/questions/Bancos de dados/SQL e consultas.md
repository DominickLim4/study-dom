# SQL e consultas

```quiz
id: q-sql-1
question: "Qual cláusula filtra os grupos depois do `GROUP BY`?"
options: [WHERE, HAVING, "ORDER BY", LIMIT]
answer: 1
explanation: "O `WHERE` filtra as linhas antes de agrupar; o `HAVING` filtra os grupos e pode usar `COUNT(*)` e outras agregações."
```

```quiz
id: q-sql-2
question: "Um `LEFT JOIN` devolve todas as linhas da tabela da esquerda, mesmo as que não têm par na da direita."
options: [Certo, Errado]
answer: 0
explanation: "Sem par, as colunas da tabela da direita vêm como NULL."
```

```quiz
id: q-sql-3
question: "Uma tabela tem 10 linhas, e em 3 delas `email` é NULL. Quanto dá `SELECT COUNT(email)`?"
options: ["10", "7", "3", "NULL"]
answer: 1
explanation: "`COUNT(email)` ignora os NULL. `COUNT(*)` contaria as 10 linhas."
```

```quiz
id: q-sql-4
question: "Numa linha em que `email` é NULL, quais destas condições são verdadeiras?"
options: ["`email IS NULL`", "`email = NULL`", "`email <> 'ana@exemplo.com'`", "`COALESCE(email, '') = ''`"]
answer: [0, 3]
explanation: "Comparar com NULL usando `=` ou `<>` dá desconhecido, e a linha não passa no filtro. Para NULL, use `IS NULL`."
```

```quiz
id: q-sql-5
question: "`UNION` tira as linhas repetidas do resultado; `UNION ALL` mantém todas."
options: [Certo, Errado]
answer: 0
explanation: "Por isso o `UNION ALL` costuma ser mais rápido: não precisa comparar as linhas."
```
