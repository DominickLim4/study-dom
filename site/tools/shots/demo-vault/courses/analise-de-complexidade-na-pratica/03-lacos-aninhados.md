---
type: lesson
id: {{id:lesson:analise-de-complexidade-na-pratica/03-lacos-aninhados}}
course: {{id:course:analise-de-complexidade-na-pratica}}
title: "Laços aninhados e crescimento quadrático"
---
Um laço que percorre a entrada uma vez custa O(n). Quando um laço fica **dentro** de outro, os custos se multiplicam: para cada volta do laço de fora, o de dentro roda inteiro. É assim que surge o custo quadrático, um dos mais comuns e mais fáceis de evitar.

## Multiplicar, não somar

Compare os dois trechos:

- Dois laços **um depois do outro**, cada um sobre a lista inteira: `n + n = 2n` passos, O(n).
- Dois laços **um dentro do outro**, cada um sobre a lista inteira: `n · n = n²` passos, O(n²).

Mesmo quando o laço de dentro começa depois do índice do de fora, como ao comparar cada par uma vez só, o total é `n(n - 1)/2`. Descartando a constante 1/2 e o termo menor, continua O(n²).

## Laços escondidos

Nem todo laço aninhado aparece como dois `for`. Um `x in lista` dentro de um `for` é um laço dentro de outro, porque o `in` percorre a lista. O mesmo vale para `lista.index`, `lista.count`, `lista.remove` e fatias. Ao estimar o custo de um trecho, pergunte quanto custa **cada linha** dentro do laço, não só quantas linhas há.

## Contando na prática

O programa verifica de duas formas se uma lista tem algum valor repetido e mostra quantas comparações cada uma fez.

```py
def tem_repetido_quadratico(xs):
    comparacoes = 0
    for i in range(len(xs)):
        for j in range(i + 1, len(xs)):
            comparacoes += 1
            if xs[i] == xs[j]:
                return True, comparacoes
    return False, comparacoes

def tem_repetido_linear(xs):
    vistos, consultas = set(), 0
    for x in xs:
        consultas += 1
        if x in vistos:      # O(1) em média num set
            return True, consultas
        vistos.add(x)
    return False, consultas

for n in (10, 100, 1000):
    xs = list(range(n))      # sem repetidos: o pior caso
    print(n, tem_repetido_quadratico(xs)[1], tem_repetido_linear(xs)[1])
```

Para `n = 1000` sem repetidos, a versão quadrática faz 499 500 comparações (`1000 · 999 / 2`); a linear, 1000 consultas. Multiplicar `n` por 10 multiplica a primeira por cerca de 100 e a segunda por 10.

## Como sair do quadrático

A pergunta típica do laço de dentro é "existe algum elemento que…?". Quase sempre ela pode ser respondida por uma estrutura que já guardou o que foi visto: um `set` para "já vi este valor?", um `dict` para "onde vi este valor?" ou "quantas vezes?". A troca é memória extra O(n) por tempo O(n). Outra saída é ordenar antes, em O(n log n), e depois resolver em uma passada, por exemplo com dois ponteiros.

Laços aninhados nem sempre são um problema: se o laço de dentro tem tamanho fixo (as quatro direções de uma grade, os 26 caracteres do alfabeto), ele é O(1), e o total continua O(n).

## Atividades

```quiz
id: 03-analise-quiz-1
question: "Qual o custo de `for x in a: if x in b: ...` quando `a` e `b` são listas com n elementos?"
options: ["O(n)", "O(n log n)", "O(n²)"]
answer: 2
explanation: "O `in` numa lista percorre `b`: são n consultas de custo O(n) cada."
```

```quiz
id: 03-analise-quiz-2
question: "E se `b` for convertida antes para `set(b)`?"
options: ["O(n) em média", "O(n²)", "O(log n)"]
answer: 0
explanation: "Construir o set custa O(n) e cada consulta custa O(1) em média."
```

```card
id: 03-analise-card-3
front: "Quantos pares (i, j) com i < j existem numa lista de n elementos, e qual a classe desse número?"
back: "n(n - 1)/2, que é O(n²)."
```

```exercise
id: 03-analise-exercise-4
prompt: "Conte quantos pares de posições `(i, j)`, com `i < j`, têm `xs[i] + xs[j] == alvo`. Tente fazer em uma passada, guardando num dicionário quantas vezes cada valor já apareceu."
lang: py
entry: paresComSoma
starter: "def paresComSoma(xs, alvo):\n    pass\n"
cases: [{ args: [[1, 2, 3, 4], 5], expected: 2 }, { args: [[], 0], expected: 0 }, { args: [[2, 2, 2], 4], expected: 3 }, { args: [[1, -1, 0, 5], 0], expected: 1 }, { args: [[3], 6], expected: 0 }]
```
