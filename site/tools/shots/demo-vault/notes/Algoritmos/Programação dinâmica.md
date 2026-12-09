---
id: {{id:note:pd}}
created: {{d:-15}}
tags: [padrões]
marker: alta
---
Programação dinâmica é recursão que lembra o que já calculou. Vale quando o problema tem **subproblemas que se repetem** e a resposta ótima se monta a partir de respostas ótimas menores.

## Receita

1. Definir o estado: o que `f(i)` significa, em uma frase.
2. Escrever a transição: como `f(i)` depende de estados menores.
3. Fixar os casos base — e conferir o menor deles com cuidado.
4. Escolher a ordem: de cima para baixo com memória, ou de baixo para cima com uma tabela.

## Exemplo: contar degraus

`f(n) = f(n − 1) + f(n − 2)`, com `f(0) = f(1) = 1`. Errei o caso base de `f(0)` na primeira tentativa: subir zero degraus tem **uma** maneira, a de não fazer nada.

```python
from functools import cache

@cache
def maneiras(n: int) -> int:
    if n <= 1:
        return 1
    return maneiras(n - 1) + maneiras(n - 2)

for n in (0, 1, 2, 5, 10, 40):
    print(f"{n:>2} degraus → {maneiras(n)} maneiras")
```

Sem `@cache`, a mesma chamada é feita um número exponencial de vezes; com ela, cada `n` é calculado uma vez: `O(n)`.

```card
id: c-pd-quando
front: "Quais são os dois sinais de que um problema pede programação dinâmica?"
back: "Subproblemas que se repetem e subestrutura ótima: a melhor resposta se monta das melhores respostas menores."
```

- [ ] Resolver de novo “contar degraus” sem olhar a nota @due({{d:1}})
