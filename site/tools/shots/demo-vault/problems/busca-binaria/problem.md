---
type: problem
id: {{id:problem:busca-binaria}}
created: {{d:-96}}
title: Busca binária
difficulty: easy
topics: [vetores, busca]
patterns: [busca binária, dividir o intervalo]
---
## Enunciado

Dada uma lista `nums` em ordem **estritamente crescente** (sem valores repetidos) e um inteiro `alvo`, devolva a posição de `alvo` em `nums`, ou `-1` se ele não estiver lá.

A ideia é não olhar a lista inteira: compare o alvo com o elemento do meio do intervalo ainda possível e descarte a metade em que ele não pode estar.

**Exemplo 1.** `nums = [-1, 0, 3, 5, 9, 12]`, `alvo = 9` → `4`.

**Exemplo 2.** `nums = [-1, 0, 3, 5, 9, 12]`, `alvo = 2` → `-1`. O intervalo encolhe até ficar vazio sem encontrar o 2.

**Restrições**

- `0 ≤ len(nums) ≤ 10⁴`
- `nums` está em ordem estritamente crescente.
- Espera-se tempo `O(log n)`.

## Anotações

Invariante que me salvou: o alvo, se existir, está sempre em `nums[inicio..fim]`. Com `fim = len(nums) - 1` o laço é `while inicio <= fim`; com `fim = len(nums)` (intervalo aberto à direita) vira `while inicio < fim`. Misturar as duas convenções é o erro clássico.

Calcular o meio como `inicio + (fim - inicio) // 2` não faz diferença em Python, mas evita estouro em linguagens com inteiros de tamanho fixo.
