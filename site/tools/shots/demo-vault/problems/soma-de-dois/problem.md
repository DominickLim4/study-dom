---
type: problem
id: {{id:problem:soma-de-dois}}
created: {{d:-118}}
title: Soma de dois
difficulty: easy
topics: [vetores, hash]
patterns: [tabela hash, complemento]
---
## Enunciado

Dada uma lista de inteiros `nums` e um inteiro `alvo`, devolva os índices `[i, j]`, com `i < j`, de dois elementos cuja soma é `alvo`.

Se houver mais de um par possível, escolha o de **menor `j`**; havendo empate em `j`, o de **menor `i`**. Se nenhum par somar `alvo`, devolva a lista vazia `[]`. Um mesmo índice não pode ser usado duas vezes.

**Exemplo 1.** `nums = [3, 2, 4]`, `alvo = 6` → `[1, 2]`. O primeiro elemento, 3, só formaria 6 consigo mesmo, o que não vale; `2 + 4 = 6`.

**Exemplo 2.** `nums = [1, 5, 5, 1]`, `alvo = 6` → `[0, 1]`. Os pares `(0, 1)`, `(0, 2)`, `(1, 3)` e `(2, 3)` somam 6; o de menor `j` é `(0, 1)`.

**Restrições**

- `0 ≤ len(nums) ≤ 10⁴`
- `-10⁹ ≤ nums[k], alvo ≤ 10⁹`
- Dá para resolver numa só passada pela lista.

## Anotações
