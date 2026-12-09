---
id: {{id:note:transacoes}}
created: {{d:-35}}
tags: [postgresql]
---
Uma transação agrupa operações que precisam acontecer juntas ou não acontecer: transferir dinheiro tira de uma conta **e** põe na outra. As garantias têm nome, ACID: atomicidade, consistência, isolamento e durabilidade.

## Níveis de isolamento

O isolamento decide o que uma transação enxerga das outras que rodam ao mesmo tempo. No PostgreSQL, o padrão é `READ COMMITTED`.

| Nível | Leitura suja | Leitura não repetível | Fantasma |
| --- | --- | --- | --- |
| Read committed | Não | Pode | Pode |
| Repeatable read | Não | Não | Não (no PostgreSQL) |
| Serializable | Não | Não | Não |

## Na prática

```sql
BEGIN;
SELECT saldo FROM contas WHERE id = 1 FOR UPDATE;
UPDATE contas SET saldo = saldo - 100 WHERE id = 1;
UPDATE contas SET saldo = saldo + 100 WHERE id = 2;
COMMIT;
```

`FOR UPDATE` trava a linha lida até o fim da transação: duas transferências da mesma conta não leem o mesmo saldo antigo.

Em `SERIALIZABLE`, o banco pode abortar uma transação com erro de serialização; o código precisa **tentar de novo**, não só registrar o erro.

```card
id: c-transacoes-padrao
front: "Qual é o nível de isolamento padrão do PostgreSQL?"
back: "`READ COMMITTED`: cada comando enxerga o que já foi confirmado antes de ele começar."
```

Veja também [[Índices no PostgreSQL]].
