---
id: {{id:note:ponteiros}}
created: {{d:-88}}
tags: [padrões]
---
Dois índices andam pelo mesmo vetor, em geral um de cada ponta, e cada passo descarta uma parte das possibilidades. Transforma muitos `O(n²)` em `O(n)`.

## Quando reconhecer

- O vetor está **ordenado** (ou pode ser ordenado sem perder a resposta).
- A pergunta é sobre **pares** ou um trecho contíguo.
- Mover um ponteiro tem efeito previsível na soma, no tamanho ou na condição.

```python
def tem_par_com_soma(nums, alvo):
    i, j = 0, len(nums) - 1
    while i < j:
        soma = nums[i] + nums[j]
        if soma == alvo:
            return True
        if soma < alvo:
            i += 1   # precisa de mais: anda a ponta menor
        else:
            j -= 1   # passou: anda a ponta maior
    return False
```

Problemas em que usei: [[problems/palindromo-ignorando-pontuacao/problem|Palíndromo ignorando pontuação]] e [[problems/mesclar-listas-ordenadas/problem|Mesclar listas ordenadas]].
