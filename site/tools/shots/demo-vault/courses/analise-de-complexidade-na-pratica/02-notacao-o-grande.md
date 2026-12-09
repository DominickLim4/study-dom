---
type: lesson
id: {{id:lesson:analise-de-complexidade-na-pratica/02-notacao-o-grande}}
course: {{id:course:analise-de-complexidade-na-pratica}}
title: "Notação O grande"
---
Na aula anterior contamos passos exatos: `n`, `n - 1`, `3n + 2`. Na prática, os detalhes dessa conta mudam com a linguagem e com o jeito de escrever o código, e importam pouco quando `n` é grande. A notação **O grande** guarda só a parte que manda no crescimento.

## A regra prática

Para chegar ao O grande de uma contagem:

1. **Fique com o termo que cresce mais rápido.** Em `n² + 100n + 7`, para `n` grande o `n²` domina: com `n = 10 000`, ele vale 100 milhões, e `100n` vale só 1 milhão.
2. **Descarte as constantes que multiplicam.** `3n` e `n` crescem do mesmo jeito: dobrar `n` dobra os dois.

Assim, `3n + 2` é O(n), `n² + 100n + 7` é O(n²), e `5` é O(1).

Formalmente, dizer que um custo é O(f(n)) significa que, a partir de algum tamanho, ele fica **abaixo de uma constante vezes f(n)**. É um limite superior: descreve no máximo quão rápido o custo cresce.

## As classes mais comuns

Da mais barata para a mais cara:

- **O(1)**, constante: ler `xs[i]`, consultar um `dict` (em média).
- **O(log n)**, logarítmica: busca binária. A cada passo o problema cai pela metade, então dobrar `n` acrescenta só um passo.
- **O(n)**, linear: percorrer uma lista uma vez.
- **O(n log n)**: boas ordenações, como o `sorted` do Python.
- **O(n²)**, quadrática: comparar cada elemento com todos os outros.
- **O(2ⁿ)**, exponencial: testar todos os subconjuntos de um conjunto.

## Vendo as classes crescerem

O programa imprime quantos passos cada classe representaria para alguns tamanhos. A diferença entre elas fica enorme rápido.

```py
import math

print(f"{'n':>6} {'log n':>6} {'n log n':>9} {'n²':>12}")
for n in (8, 64, 1024, 65536):
    print(f"{n:>6} {math.log2(n):>6.0f} {n * math.log2(n):>9.0f} {n * n:>12}")

# O(log n) na prática: quantas vezes dá para dividir por 2 até chegar a 1
n, divisoes = 1_000_000, 0
while n > 1:
    n //= 2
    divisoes += 1
print("divisões até 1 partindo de um milhão:", divisoes)  # 19
```

Com 65 536 elementos, um algoritmo O(log n) faz cerca de 16 passos, um O(n log n) pouco mais de um milhão, e um O(n²) mais de quatro bilhões.

## O que o O grande não diz

Ele ignora constantes, então não decide sozinho entre dois algoritmos da mesma classe, nem garante que um O(n log n) ganhe de um O(n²) para listas pequenas. É uma ferramenta para entradas grandes e para prever crescimento, não para medir milissegundos.

## Atividades

```quiz
id: 02-analise-quiz-1
question: "Qual é o O grande de um custo de `4n² + 10n + 3` passos?"
options: ["O(n)", "O(n²)", "O(4n²)", "O(n² + n)"]
answer: 1
explanation: "Fica o termo dominante, n², sem a constante que o multiplica."
```

```quiz
id: 02-analise-quiz-2
question: "Um algoritmo O(log n) leva 20 passos com n = 1 milhão. Quantos passos, aproximadamente, com n = 2 milhões?"
options: ["21", "40", "400"]
answer: 0
explanation: "Dobrar n acrescenta uma divisão por 2: um passo a mais."
```

```card
id: 02-analise-card-3
front: "Por que se descartam as constantes na notação O grande?"
back: "Porque elas não mudam como o custo cresce: 3n e n dobram juntos quando n dobra; e dependem de detalhes da máquina e da linguagem."
```

```exercise
id: 02-analise-exercise-4
prompt: "Devolva quantas vezes é preciso fazer a divisão inteira de `n` por 2 até chegar a 1. `n` é um inteiro maior ou igual a 1. (É o piso de log₂ n.)"
lang: py
entry: passosAteUm
starter: "def passosAteUm(n):\n    pass\n"
cases: [{ args: [1], expected: 0 }, { args: [2], expected: 1 }, { args: [8], expected: 3 }, { args: [9], expected: 3 }, { args: [1000000], expected: 19 }]
```
