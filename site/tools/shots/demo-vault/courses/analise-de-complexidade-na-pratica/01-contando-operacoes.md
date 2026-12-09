---
type: lesson
id: {{id:lesson:analise-de-complexidade-na-pratica/01-contando-operacoes}}
course: {{id:course:analise-de-complexidade-na-pratica}}
title: "Contando operações"
---
Cronometrar um programa responde quanto ele demorou **nesta máquina, com esta entrada, agora**. Troque o computador, feche o navegador ou rode de novo, e o número muda. Para comparar algoritmos precisamos de uma medida que não dependa disso: **quantos passos básicos** o algoritmo executa em função do tamanho da entrada, que costumamos chamar de `n`.

## O que é um passo básico

Um passo básico é qualquer operação cujo custo não depende de `n`: somar dois números, comparar dois valores, ler `xs[i]`, atribuir a uma variável. Cada uma leva um tempo diferente na prática, mas todas levam um tempo **limitado por uma constante**. Isso basta para a análise: o que interessa é **como a quantidade de passos cresce** quando `n` cresce.

Cuidado com operações que parecem um passo só e não são. `x in xs` numa lista, `xs.index(x)`, `sum(xs)`, `sorted(xs)` e `xs[a:b]` percorrem ou copiam elementos; o custo delas depende do tamanho.

## Contando um exemplo

Considere procurar o maior valor de uma lista:

```py
def maior(xs):
    passos = 0
    melhor = xs[0]
    passos += 1
    for x in xs[1:]:
        passos += 1          # uma comparação por elemento
        if x > melhor:
            melhor = x
    return melhor, passos

for n in (1, 10, 100, 1000):
    _, passos = maior(list(range(n)))
    print(n, passos)
```

A saída mostra que o número de passos contados é exatamente `n`: uma leitura inicial e uma comparação para cada um dos outros `n - 1` elementos. Dobrar a lista dobra o trabalho. Dizemos que o custo cresce **linearmente**.

## Melhor caso, pior caso

Às vezes a quantidade de passos depende não só do tamanho, mas do **conteúdo** da entrada. Procurar um valor numa lista termina no primeiro passo se ele for o primeiro elemento (melhor caso) e só termina depois de olhar todos se ele não estiver lá (pior caso). Na maior parte das vezes, analisamos o **pior caso**: ele é uma garantia, vale para qualquer entrada daquele tamanho.

## Para que serve

Com a contagem, dá para prever: se um algoritmo faz cerca de `n` passos e demorou 1 segundo com um milhão de elementos, com dois milhões deve demorar uns 2 segundos. Se fizesse cerca de `n²` passos, demoraria uns 4. Essa previsão, sem rodar nada, é o que a análise de complexidade oferece. Na próxima aula, a notação O grande vai deixar essa contagem mais curta, guardando só o que importa para entradas grandes.

## Atividades

```quiz
id: 01-analise-quiz-1
question: "Por que contamos passos em vez de medir o tempo em segundos para comparar algoritmos?"
options: ["Porque o tempo em segundos depende da máquina e do momento, e a contagem mostra como o custo cresce com a entrada", "Porque medir tempo é impossível em Python", "Porque a contagem dá sempre um número menor"]
answer: 0
```

```quiz
id: 01-analise-quiz-2
question: "Quais destas operações numa `list` do Python NÃO são um passo de custo constante?"
options: ["`xs[i]`", "`x in xs`", "`sum(xs)`", "`a + b` com dois inteiros pequenos"]
answer: [1, 2]
explanation: "`x in xs` e `sum(xs)` percorrem a lista: o custo cresce com o tamanho dela."
```

```card
id: 01-analise-card-3
front: "O que é o pior caso de um algoritmo?"
back: "A entrada de um dado tamanho que faz o algoritmo executar mais passos; analisá-lo dá uma garantia para qualquer entrada daquele tamanho."
```
