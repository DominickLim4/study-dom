---
id: 01JF000000000000000000001
created: 2026-11-28T14:30:00.000Z
tags: [grafos, revisao]
---
# Busca em largura (BFS)

Percorre um grafo por camadas a partir de uma origem. Ver também [[Busca em Profundidade|DFS]] e [[Grafos#Representação]]. #algoritmos #grafos

## Ideia

1. Coloque a origem numa fila.
2. Enquanto a fila não estiver vazia:
   - retire o primeiro vértice;
   - visite os vizinhos ainda não vistos e enfileire-os.

> [!tip] Complexidade
> Tempo $O(V + E)$ e espaço $O(V)$.

## Código

```python
from collections import deque

def bfs(grafo, origem):
    vistos = {origem}
    fila = deque([origem])
    while fila:
        v = fila.popleft()
        for w in grafo[v]:
            if w not in vistos:
                vistos.add(w)
                fila.append(w)
    return vistos
```

## Comparação

| Algoritmo | Estrutura | Menor caminho? |
| --- | --- | --- |
| BFS | fila | sim, sem pesos |
| [[Busca em Profundidade\|DFS]] | pilha | não |
| [[Dijkstra]] | heap | sim, pesos ≥ 0 |

![[bfs-camadas.excalidraw]]

## Revisão

- [ ] refazer o exercício de labirinto [due:: 2026-12-05]
- [x] anotar a prova de corretude
- [ ] comparar com [[Dijkstra]] @due(2026-12-08)

<!-- lembrete: adicionar exemplo com grafo bipartido -->

Fonte: material de aula[^aula].

[^aula]: Notas sintéticas de exemplo.
