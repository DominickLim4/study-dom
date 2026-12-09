---
id: {{id:note:grafos}}
created: {{d:-47}}
tags: [grafos]
---
As duas buscas visitam todos os vértices alcançáveis; o que muda é a **ordem**. A BFS usa uma fila e anda em camadas; a DFS usa uma pilha (ou a recursão) e vai fundo antes de voltar.

![[BFS em camadas.excalidraw]]

## BFS: menor número de arestas

```python
from collections import deque

def distancias(grafo, origem):
    dist = {origem: 0}
    fila = deque([origem])
    while fila:
        v = fila.popleft()
        for vizinho in grafo[v]:
            if vizinho not in dist:
                dist[vizinho] = dist[v] + 1
                fila.append(vizinho)
    return dist
```

Num grafo sem pesos, `dist` é o menor número de arestas até cada vértice. Custo `O(V + E)`.

## DFS: estrutura do grafo

A DFS serve para detectar ciclos, achar componentes conectados e fazer ordenação topológica. O ponto central é **voltar** quando um caminho acaba e seguir pelo próximo vizinho ainda não visitado. Para vetores ordenados, [[Dois ponteiros]] costuma resolver antes de qualquer grafo.

```card
id: c-grafos-bfs-fila
front: "Que estrutura a BFS usa para guardar os vértices a visitar, e por quê?"
back: "Uma fila (FIFO): os vértices saem na ordem em que foram descobertos, então a busca anda em camadas de distância."
```

```card
id: c-grafos-custo
front: "Qual é o custo de BFS e DFS com lista de adjacência?"
back: "`O(V + E)`: cada vértice entra uma vez e cada aresta é olhada uma vez (duas, em grafo não dirigido)."
```
