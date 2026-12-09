---
type: problem
id: {{id:problem:anagramas}}
created: {{d:-71}}
title: Anagramas
difficulty: easy
topics: [strings, hash]
patterns: [contagem de frequência]
---
## Enunciado

Dois textos são anagramas quando um é uma reorganização do outro: os mesmos caracteres, cada um aparecendo o mesmo número de vezes. Dados `a` e `b`, diga se são anagramas. A comparação é exata: maiúsculas e minúsculas são caracteres diferentes, e espaços também contam.

**Exemplo 1.** `a = "gato"`, `b = "toga"` → `true`.

**Exemplo 2.** `a = "aab"`, `b = "abb"` → `false`. As letras são as mesmas, mas as quantidades não.

**Restrições**

- `0 ≤ len(a), len(b) ≤ 5 · 10⁴`
- Dá para resolver em tempo linear, sem ordenar.

## Anotações
