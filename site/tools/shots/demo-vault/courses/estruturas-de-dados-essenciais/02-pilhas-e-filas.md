---
type: lesson
id: {{id:lesson:estruturas-de-dados-essenciais/02-pilhas-e-filas}}
course: {{id:course:estruturas-de-dados-essenciais}}
title: "Pilhas e filas"
---
Pilhas e filas não são estruturas novas na memória: são **regras de uso**. Ambas guardam uma sequência e só deixam mexer nas pontas. O que muda é qual ponta sai primeiro.

## Pilha: o último a entrar é o primeiro a sair

Pense numa pilha de pratos: você coloca no topo e tira do topo. Em inglês a regra se chama LIFO (*last in, first out*). As operações são três: **empilhar** (colocar no topo), **desempilhar** (tirar do topo) e **espiar** o topo sem tirar.

Em Python, uma `list` já é uma boa pilha, desde que o topo seja o **fim** da lista: `append` empilha e `pop()` desempilha, ambos O(1) amortizado. Usar o começo da lista como topo seria um erro de custo, porque `insert(0, …)` e `pop(0)` deslocam todos os elementos (O(n)).

Pilhas aparecem sempre que algo precisa ser "desfeito na ordem inversa": a pilha de chamadas de funções, o desfazer de um editor, a verificação de parênteses (cada fechamento precisa casar com a abertura mais recente) e a busca em profundidade num grafo.

## Fila: o primeiro a entrar é o primeiro a sair

Uma fila de banco: quem chega entra no fim, quem é atendido sai do começo. A regra é FIFO (*first in, first out*). As operações são **enfileirar** no fim e **desenfileirar** no começo.

Aqui a `list` é uma armadilha: tirar do começo com `pop(0)` custa O(n). A estrutura certa é `collections.deque`, uma fila de duas pontas feita para isso: `append` e `popleft` são O(1). Filas aparecem em agendadores de tarefas, buffers de mensagens e na busca em largura, que visita primeiro tudo o que está a um passo, depois a dois passos, e assim por diante.

## As duas em ação

O exemplo usa uma pilha para inverter uma sequência de ações (como um "desfazer") e uma fila para atender pedidos na ordem de chegada.

```py
from collections import deque

# Pilha: desfazer na ordem inversa
acoes = []
for acao in ["digitar", "negrito", "apagar"]:
    acoes.append(acao)          # empilha no fim
while acoes:
    print("desfazendo:", acoes.pop())   # desempilha do fim

# Fila: atender na ordem de chegada
fila = deque()
for pedido in ["ana", "bia", "caio"]:
    fila.append(pedido)         # enfileira no fim
while fila:
    print("atendendo:", fila.popleft())  # desenfileira do começo
```

A saída mostra `apagar`, `negrito`, `digitar` (ordem inversa) e depois `ana`, `bia`, `caio` (ordem de chegada).

## Como escolher

Pergunte-se: quando eu tirar um elemento, quero o **mais recente** ou o **mais antigo**? O mais recente pede uma pilha; o mais antigo pede uma fila. E, em Python, a pilha usa o fim de uma `list`, enquanto a fila usa um `deque`.

## Atividades

```quiz
id: 02-estruturas-quiz-1
question: "Qual estrutura atende pedidos na ordem em que chegaram?"
options: ["Pilha", "Fila", "Nenhuma das duas"]
answer: 1
explanation: "A fila é FIFO: o primeiro a entrar é o primeiro a sair."
```

```quiz
id: 02-estruturas-quiz-2
question: "Quais operações são O(1) (amortizado, no caso da lista) em Python?"
options: ["`list.append` e `list.pop()`", "`list.pop(0)`", "`deque.append` e `deque.popleft()`", "`list.insert(0, x)`"]
answer: [0, 2]
explanation: "Tirar ou inserir no começo de uma list desloca todos os elementos; o deque foi feito para as duas pontas."
```

```card
id: 02-estruturas-card-3
front: "Por que não usar `list.pop(0)` para implementar uma fila em Python?"
back: "Porque remover do começo desloca todos os elementos, custo O(n); `collections.deque.popleft()` faz o mesmo em O(1)."
```

```exercise
id: 02-estruturas-exercise-4
prompt: "Dado um texto `s` de letras minúsculas, remova repetidamente pares de letras iguais e vizinhas até não sobrar nenhum par, e devolva o que restou. Por exemplo, em \"abbaca\" sai \"bb\", o que junta \"aa\", que também sai, restando \"ca\". Dica: uma pilha resolve em uma passada."
lang: py
entry: removerAdjacentes
starter: "def removerAdjacentes(s):\n    pass\n"
cases: [{ args: ["abbaca"], expected: "ca" }, { args: [""], expected: "" }, { args: ["aa"], expected: "" }, { args: ["abc"], expected: "abc" }, { args: ["aaa"], expected: "a" }]
```
