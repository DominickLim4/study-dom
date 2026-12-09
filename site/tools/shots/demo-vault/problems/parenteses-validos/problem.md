---
type: problem
id: {{id:problem:parenteses-validos}}
created: {{d:-104}}
title: Parênteses válidos
difficulty: easy
topics: [strings, pilhas]
patterns: [pilha]
---
## Enunciado

Recebemos um texto `s` formado só pelos caracteres `(`, `)`, `[`, `]`, `{` e `}`. Diga se ele está **bem fechado**: todo símbolo que abre é fechado pelo símbolo do mesmo tipo, e os fechamentos acontecem na ordem inversa das aberturas (o último aberto é o primeiro a ser fechado). O texto vazio está bem fechado.

**Exemplo 1.** `s = "([{}])"` → `true`. Cada abertura encontra o seu par, de dentro para fora.

**Exemplo 2.** `s = "([)]"` → `false`. O `)` chega quando o último símbolo aberto ainda é `[`.

**Restrições**

- `0 ≤ len(s) ≤ 10⁴`
- `s` contém apenas `()[]{}`.

## Anotações
