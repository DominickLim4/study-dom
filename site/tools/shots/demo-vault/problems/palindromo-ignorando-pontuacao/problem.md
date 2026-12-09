---
type: problem
id: {{id:problem:palindromo-ignorando-pontuacao}}
created: {{d:-80}}
title: Palíndromo ignorando pontuação
difficulty: easy
topics: [strings]
patterns: [dois ponteiros]
---
## Enunciado

Diga se o texto `s` é um palíndromo quando se consideram **apenas letras sem acento (A a Z) e dígitos (0 a 9)**, sem diferenciar maiúsculas de minúsculas. Espaços, pontuação e qualquer outro caractere são ignorados. Um texto sem nenhum caractere considerado conta como palíndromo.

**Exemplo 1.** `s = "Roma me tem amor."` → `true`. Sobra `romametemamor`, que se lê igual nos dois sentidos.

**Exemplo 2.** `s = "0P"` → `false`. Sobram `0` e `p`, que são diferentes.

**Restrições**

- `0 ≤ len(s) ≤ 2 · 10⁵`
- Tente usar memória extra constante, sem montar um texto limpo.

## Anotações
