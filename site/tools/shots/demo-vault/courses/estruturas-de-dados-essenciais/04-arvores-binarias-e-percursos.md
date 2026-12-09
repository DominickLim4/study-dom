---
type: lesson
id: {{id:lesson:estruturas-de-dados-essenciais/04-arvores-binarias-e-percursos}}
course: {{id:course:estruturas-de-dados-essenciais}}
title: "Árvores binárias e percursos"
---
Listas, pilhas e filas são sequências: cada elemento tem um antes e um depois. Uma **árvore** organiza os dados em hierarquia. Ela começa num nó chamado **raiz**; cada nó pode ter filhos, e os nós sem filhos são as **folhas**. Numa **árvore binária**, cada nó tem no máximo dois filhos, chamados esquerdo e direito.

## Medidas de uma árvore

- A **profundidade** de um nó é quantos passos o separam da raiz.
- A **altura** da árvore é o número de nós no caminho mais longo da raiz até uma folha. (Há quem conte arestas em vez de nós; nesta aula contamos nós, então uma árvore só com a raiz tem altura 1 e a árvore vazia tem altura 0.)

A altura importa porque muitas operações descem da raiz até uma folha. Numa árvore equilibrada com n nós, a altura fica perto de log₂ n; numa árvore torta, em que cada nó tem um filho só, ela chega a n, e a árvore se comporta como uma lista.

## Árvore binária de busca

Uma árvore binária de busca segue uma regra: tudo o que está à esquerda de um nó é menor que ele, e tudo à direita é maior. Para procurar um valor, compara-se com a raiz e desce-se para um lado só, descartando o outro, como na busca binária. O custo é proporcional à altura: O(log n) se a árvore estiver equilibrada, O(n) no pior caso.

## Percursos

Percorrer é visitar todos os nós uma vez. Os percursos em profundidade diferem só no momento em que o nó é visitado em relação aos filhos:

- **Pré-ordem**: o nó, depois a subárvore esquerda, depois a direita. Útil para copiar a estrutura.
- **Em ordem**: esquerda, o nó, direita. Numa árvore de busca, sai tudo em ordem crescente.
- **Pós-ordem**: esquerda, direita, o nó. Útil quando o nó depende dos filhos, como ao calcular a altura ou liberar a árvore.

O percurso **em largura** visita nível por nível, da raiz para baixo, usando uma fila (a da aula anterior). Todos os percursos custam O(n): cada nó é visitado uma vez.

## Em código

O exemplo monta uma árvore de busca inserindo valores e imprime os quatro percursos.

```py
from collections import deque

class No:
    def __init__(self, valor):
        self.valor, self.esq, self.dir = valor, None, None

def inserir(raiz, valor):
    if raiz is None:
        return No(valor)
    if valor < raiz.valor:
        raiz.esq = inserir(raiz.esq, valor)
    else:
        raiz.dir = inserir(raiz.dir, valor)
    return raiz

def pre(no):
    return [] if no is None else [no.valor] + pre(no.esq) + pre(no.dir)

def em(no):
    return [] if no is None else em(no.esq) + [no.valor] + em(no.dir)

def pos(no):
    return [] if no is None else pos(no.esq) + pos(no.dir) + [no.valor]

def largura(raiz):
    saida, fila = [], deque([raiz] if raiz else [])
    while fila:
        no = fila.popleft()
        saida.append(no.valor)
        fila.extend(f for f in (no.esq, no.dir) if f)
    return saida

raiz = None
for v in [8, 3, 10, 1, 6, 14]:
    raiz = inserir(raiz, v)

print("pré-ordem:", pre(raiz))      # [8, 3, 1, 6, 10, 14]
print("em ordem: ", em(raiz))       # [1, 3, 6, 8, 10, 14]
print("pós-ordem:", pos(raiz))      # [1, 6, 3, 14, 10, 8]
print("largura:  ", largura(raiz))  # [8, 3, 10, 1, 6, 14]
```

Repare que o percurso em ordem devolveu os valores ordenados: é a regra da árvore de busca aparecendo.

## Atividades

```quiz
id: 04-estruturas-quiz-1
question: "Em uma árvore binária de busca, qual percurso devolve os valores em ordem crescente?"
options: ["Pré-ordem", "Em ordem", "Pós-ordem", "Em largura"]
answer: 1
explanation: "Esquerda (menores), o nó, direita (maiores): aplicado em cada nível, isso produz a sequência ordenada."
```

```quiz
id: 04-estruturas-quiz-2
question: "Qual o custo de procurar um valor numa árvore de busca com n nós em que cada nó tem só o filho direito?"
options: ["O(1)", "O(log n)", "O(n)"]
answer: 2
explanation: "A árvore virou uma lista: a altura é n, e a busca pode descer por todos os nós."
```

```card
id: 04-estruturas-card-3
front: "Que estrutura auxiliar o percurso em largura de uma árvore usa, e por quê?"
back: "Uma fila: os nós são visitados na ordem em que foram descobertos, nível por nível."
```

```exercise
id: 04-estruturas-exercise-4
prompt: "Uma árvore binária é dada como lista `[valor, esquerda, direita]`, em que `esquerda` e `direita` são árvores no mesmo formato ou `None` quando não há filho; a árvore vazia é `None`. Devolva a altura contando nós: árvore vazia tem altura 0, só a raiz tem altura 1."
lang: py
entry: altura
starter: "def altura(arvore):\n    pass\n"
cases: [{ args: [null], expected: 0 }, { args: [[1, null, null]], expected: 1 }, { args: [[8, [3, [1, null, null], [6, null, null]], [10, null, [14, null, null]]]], expected: 3 }, { args: [[1, null, [2, null, [3, null, [4, null, null]]]]], expected: 4 }]
```
