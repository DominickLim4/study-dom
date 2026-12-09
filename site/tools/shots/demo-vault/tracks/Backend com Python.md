---
type: track
id: {{id:track:backend}}
title: Backend com Python
category: Backend
---
Do HTTP à produção: o caminho que estou seguindo para trabalhar com backend.

## Fundamentos da web

Como cliente e servidor conversam.

- [[HTTP e REST]] — métodos, códigos e idempotência
- [MDN: visão geral do HTTP](https://developer.mozilla.org/pt-BR/docs/Web/HTTP/Overview)
- Métodos e códigos de status
- Cabeçalhos e cache HTTP

## Bancos de dados

- [[Índices no PostgreSQL]]
- [[Transações e isolamento]]
- Modelagem relacional
- Índices e planos de consulta
- Transações
  - Níveis de isolamento
  - Travas e deadlocks

## APIs em Python

- Validação de entrada
- Autenticação com tokens
- Testes de integração

## Cache e filas

- [[Cache com Redis]]
- [[Filas e mensageria]]
- Cache-aside
- Consumidores idempotentes

## Sistemas distribuídos

- [[Teorema CAP]]
- Replicação
- Consenso

## Produção

- Contêineres
- Observabilidade
- Logs estruturados

```roadmap
version 1
node metodos-e-codigos-de-status side=left
node cabecalhos-e-cache-http side=right
node modelagem-relacional side=left
node indices-e-planos-de-consulta side=right
node transacoes side=right
node validacao-de-entrada side=left
node autenticacao-com-tokens side=right
node testes-de-integracao side=left
node cache-aside side=left
node consumidores-idempotentes side=right
node replicacao side=left
node consenso side=right
node conteineres side=left
node observabilidade side=right
node logs-estruturados side=right
```
