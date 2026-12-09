---
type: problem
id: {{id:problem:mesclar-listas-ordenadas}}
created: {{d:-30}}
title: Mesclar duas listas ordenadas
difficulty: easy
topics: [vetores, ordenação]
patterns: [dois ponteiros, intercalação]
---
## Enunciado

Recebemos duas listas `a` e `b`, cada uma em ordem não decrescente. Devolva uma nova lista, também em ordem não decrescente, com todos os elementos das duas (repetidos inclusive).

Não basta concatenar e ordenar: aproveite que as duas já estão em ordem e percorra cada uma só uma vez.

**Exemplo 1.** `a = [1, 2, 4]`, `b = [1, 3, 4]` → `[1, 1, 2, 3, 4, 4]`.

**Exemplo 2.** `a = []`, `b = [0]` → `[0]`.

**Restrições**

- `0 ≤ len(a), len(b) ≤ 10⁴`
- `-10⁶ ≤ elementos ≤ 10⁶`
- Espera-se tempo `O(len(a) + len(b))`.

## Anotações
