---
type: problem
id: {{id:problem:maior-soma-de-subvetor}}
created: {{d:-52}}
title: Maior soma de subvetor contíguo
difficulty: medium
topics: [vetores, programação dinâmica]
patterns: [Kadane, melhor terminando aqui]
---
## Enunciado

Dada uma lista de inteiros `nums`, encontre o trecho contíguo **não vazio** com a maior soma e devolva essa soma. Se a lista estiver vazia, devolva `0`.

Repare que, se todos os números forem negativos, a resposta é o maior deles: o trecho precisa ter pelo menos um elemento.

**Exemplo 1.** `nums = [-2, 1, -3, 4, -1, 2, 1, -5, 4]` → `6`, pelo trecho `[4, -1, 2, 1]`.

**Exemplo 2.** `nums = [-3, -1, -2]` → `-1`.

**Restrições**

- `0 ≤ len(nums) ≤ 10⁵`
- `-10⁴ ≤ nums[k] ≤ 10⁴`
- Existe solução em uma passada, tempo `O(n)`.

## Anotações
