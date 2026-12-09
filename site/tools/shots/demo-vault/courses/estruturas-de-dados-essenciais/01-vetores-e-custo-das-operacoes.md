---
type: lesson
id: {{id:lesson:estruturas-de-dados-essenciais/01-vetores-e-custo-das-operacoes}}
course: {{id:course:estruturas-de-dados-essenciais}}
title: "Vetores e o custo das operações"
---
Um vetor guarda os elementos lado a lado na memória, numa faixa contínua. Essa escolha simples decide o custo de quase tudo o que se faz com ele. A `list` do Python é um vetor dinâmico: por baixo há uma faixa contínua de referências que cresce quando falta espaço.

## Acesso por posição: O(1)

Como os elementos estão em sequência e cada referência ocupa o mesmo tamanho, o endereço do elemento `i` é calculado com uma conta: início da faixa mais `i` vezes o tamanho de uma referência. Não importa se a lista tem dez ou dez milhões de elementos, `xs[i]` custa o mesmo. Isso é tempo **constante**, O(1).

## Acrescentar no fim: O(1) amortizado

`append` coloca o elemento na primeira vaga depois do último. Quase sempre há vaga, porque o vetor reserva mais espaço do que usa. Quando a reserva acaba, ele aloca uma faixa maior e copia tudo para lá, o que custa O(n) naquela vez. Como a reserva cresce proporcionalmente ao tamanho, essas cópias ficam cada vez mais raras, e a média por `append`, ao longo de muitas operações, continua constante. Chamamos isso de custo **amortizado** O(1).

## Inserir ou remover no começo ou no meio: O(n)

Para abrir espaço na posição 0, todos os elementos precisam andar uma casa para a direita. Remover do começo faz o contrário: todos andam uma casa para a esquerda. Quanto mais longa a lista, mais deslocamentos. `xs.insert(0, x)` e `xs.pop(0)` são O(n); `xs.pop()`, que tira do fim, é O(1).

## Procurar um valor: O(n)

`x in xs` e `xs.index(x)` olham elemento por elemento até achar. No pior caso, o valor não está lá e a lista inteira é percorrida. Se a busca é frequente, outra estrutura (uma tabela hash, assunto de outra aula) ou uma lista ordenada com busca binária costumam ser melhores.

## Vendo a diferença

O programa abaixo monta a mesma lista de duas formas: acrescentando no fim e inserindo no começo. Os números exatos dependem da máquina, mas a segunda forma fica muito mais lenta à medida que `n` cresce, porque cada inserção desloca tudo o que já está lá.

```py
import time

def monta_no_fim(n):
    xs = []
    for i in range(n):
        xs.append(i)
    return xs

def monta_no_comeco(n):
    xs = []
    for i in range(n):
        xs.insert(0, i)
    return xs

for n in (5_000, 20_000):
    inicio = time.perf_counter()
    monta_no_fim(n)
    meio = time.perf_counter()
    monta_no_comeco(n)
    fim = time.perf_counter()
    print(f"n={n}: append {meio - inicio:.4f}s, insert(0) {fim - meio:.4f}s")
```

Quadruplicar `n` deixa a versão com `append` mais ou menos quatro vezes mais lenta (custo total linear), enquanto a versão com `insert(0, …)` fica umas dezesseis vezes mais lenta, ou mais (custo total quadrático).

## Resumo

- `xs[i]` e `xs[i] = v`: O(1).
- `xs.append(v)` e `xs.pop()`: O(1) amortizado.
- `xs.insert(0, v)` e `xs.pop(0)`: O(n).
- `v in xs`: O(n).

## Atividades

```quiz
id: 01-estruturas-quiz-1
question: "Qual é o custo de `xs.insert(0, v)` numa lista do Python com n elementos?"
options: ["O(1)", "O(log n)", "O(n)", "O(n²)"]
answer: 2
explanation: "Todos os n elementos precisam andar uma posição para abrir espaço no começo."
```

```quiz
id: 01-estruturas-quiz-2
question: "Por que dizemos que `append` é O(1) amortizado, e não simplesmente O(1)?"
options: ["Porque às vezes o vetor precisa ser copiado para uma faixa maior, mas isso é raro o bastante para a média continuar constante", "Porque o Python ordena a lista depois de cada append", "Porque append percorre a lista para achar o fim"]
answer: 0
explanation: "A cópia custa O(n) quando acontece, mas a reserva cresce proporcionalmente e a média por operação fica constante."
```

```card
id: 01-estruturas-card-3
front: "Por que o acesso `xs[i]` num vetor é O(1)?"
back: "Os elementos ficam numa faixa contínua de mesmo tamanho; o endereço de i é calculado com uma conta, sem percorrer nada."
```

```exercise
id: 01-estruturas-exercise-4
prompt: "Devolva uma nova lista com os elementos de `xs` rodados `k` posições para a direita: o último elemento passa a ser o primeiro, e assim por diante. `k` é um inteiro maior ou igual a 0 e pode ser maior que o tamanho da lista."
lang: py
entry: rotacionar
starter: "def rotacionar(xs, k):\n    pass\n"
cases: [{ args: [[1, 2, 3, 4, 5], 2], expected: [4, 5, 1, 2, 3] }, { args: [[], 3], expected: [] }, { args: [[7], 10], expected: [7] }, { args: [[1, 2, 3], 3], expected: [1, 2, 3] }, { args: [[1, 2, 3], 4], expected: [3, 1, 2] }]
```
