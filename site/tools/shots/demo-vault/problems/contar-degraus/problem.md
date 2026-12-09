---
type: problem
id: {{id:problem:contar-degraus}}
created: {{d:-14}}
title: Contar degraus
difficulty: medium
topics: [programação dinâmica, recursão]
patterns: [recorrência, memoização]
---
## Enunciado

Uma escada tem `n` degraus. A cada passo você sobe 1 ou 2 degraus. De quantas maneiras diferentes dá para chegar ao topo? Duas maneiras são diferentes quando a sequência de passos é diferente: subir `1, 2` não é o mesmo que subir `2, 1`. Com `n = 0` já se está no topo, e isso conta como **uma** maneira (não dar passo nenhum).

**Exemplo 1.** `n = 3` → `3`: `1+1+1`, `1+2` e `2+1`.

**Exemplo 2.** `n = 5` → `8`.

**Restrições**

- `0 ≤ n ≤ 45` (a resposta cabe num inteiro de 32 bits).
- A recursão direta refaz o mesmo cálculo muitas vezes; procure uma solução em tempo `O(n)`.

## Anotações

Primeira tentativa recursiva: correta para `n ≥ 1`, mas exponencial e errada no caso base `n = 0`. A versão com duas variáveis resolve em `O(n)` e `O(1)` de memória.

## Lições

```card
id: c-licao-degraus-base
front: "Em “contar degraus”, quantas maneiras há de subir uma escada de 0 degraus?"
back: "Uma: não dar nenhum passo. Por isso o caso base é `maneiras(0) = 1`, não 0."
```
