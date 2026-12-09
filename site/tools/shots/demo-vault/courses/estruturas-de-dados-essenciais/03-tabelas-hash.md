---
type: lesson
id: {{id:lesson:estruturas-de-dados-essenciais/03-tabelas-hash}}
course: {{id:course:estruturas-de-dados-essenciais}}
title: "Tabelas hash"
---
Procurar um valor numa lista custa O(n): é preciso olhar elemento por elemento. A tabela hash troca essa procura por uma conta. É a estrutura por trás do `dict` e do `set` do Python, e talvez a mais usada no dia a dia.

## A ideia

Uma tabela hash é um vetor de **posições** (às vezes chamadas de baldes). Para guardar uma chave, calcula-se um número a partir dela, o **hash**, e esse número indica a posição. Para procurar a chave depois, faz-se a mesma conta e vai-se direto à posição. Nada de percorrer a estrutura inteira.

Duas chaves diferentes podem cair na mesma posição: é uma **colisão**. Toda implementação tem um jeito de resolver isso, seja guardando vários itens por posição, seja procurando a próxima posição livre por uma regra fixa. Com uma boa função de hash e espaço sobrando, as colisões são poucas e cada operação olha só um punhado de posições.

## Quanto custa

- Inserir, procurar e remover: **O(1) em média**.
- No pior caso, se muitas chaves colidirem, uma operação pode chegar a O(n). Com as funções de hash do Python isso é muito raro na prática.
- Quando a tabela enche demais, ela é refeita com mais posições e todas as chaves são redistribuídas. Isso custa O(n) naquela vez, mas, como no `append` da lista, a média continua constante (custo amortizado).

Em troca, a tabela hash **não guarda ordem de valor**: não há como pedir "a menor chave" sem olhar todas. (O `dict` do Python preserva a ordem de inserção, mas isso é outra coisa: não ajuda a achar mínimos nem intervalos.)

## A regra das chaves

Para a conta dar sempre o mesmo resultado, a chave não pode mudar depois de guardada. Por isso o Python só aceita como chave valores **hasheáveis**: números, textos, tuplas de valores hasheáveis. Listas e dicionários, que podem mudar, são recusados.

## Na prática

O exemplo conta quantas vezes cada palavra aparece, depois verifica pertinência num `set` e mostra o erro ao usar uma lista como chave.

```py
texto = "o rato roeu a roupa do rei e o rei riu"

contagem = {}
for palavra in texto.split():
    contagem[palavra] = contagem.get(palavra, 0) + 1
print(contagem["rei"], contagem["o"], contagem.get("gato", 0))  # 2 2 0

vistas = set(texto.split())
print("rato" in vistas, "gato" in vistas)  # True False

try:
    {[1, 2]: "lista como chave"}
except TypeError as erro:
    print("recusado:", erro)
```

Cada `contagem.get` e cada `in vistas` custa O(1) em média, então contar as palavras de um texto com n palavras custa O(n) no total. Fazer o mesmo procurando numa lista de palavras já vistas custaria O(n²).

## Quando usar

Sempre que a pergunta for "já vi isto?" ou "qual o valor associado a esta chave?", pense em `set` ou `dict`. Quando a pergunta envolver ordem ("o menor", "todos entre a e b"), outra estrutura costuma servir melhor, como uma lista ordenada ou uma árvore de busca.

## Atividades

```quiz
id: 03-estruturas-quiz-1
question: "Qual é o custo médio de verificar `x in s` quando `s` é um `set` do Python?"
options: ["O(1)", "O(log n)", "O(n)"]
answer: 0
explanation: "O hash de x leva direto à posição; só as poucas chaves que colidiram ali são comparadas."
```

```quiz
id: 03-estruturas-quiz-2
question: "Qual destes valores NÃO pode ser chave de um `dict`?"
options: ["(1, 2)", "\"abc\"", "[1, 2]", "42"]
answer: 2
explanation: "Listas podem mudar depois de guardadas, então não são hasheáveis."
```

```card
id: 03-estruturas-card-3
front: "O que é uma colisão numa tabela hash?"
back: "Duas chaves diferentes cujo hash leva à mesma posição; a tabela precisa de uma regra para guardar e achar as duas."
```

```exercise
id: 03-estruturas-exercise-4
prompt: "Devolva o primeiro elemento de `xs` que já tinha aparecido antes na lista (ou seja, o primeiro a ter uma segunda ocorrência, lendo da esquerda para a direita). Se nenhum se repetir, devolva `None`."
lang: py
entry: primeiroRepetido
starter: "def primeiroRepetido(xs):\n    pass\n"
cases: [{ args: [[2, 5, 1, 2, 3, 5]], expected: 2 }, { args: [[3, 1, 4, 1, 3]], expected: 1 }, { args: [[1, 2, 3]], expected: null }, { args: [[]], expected: null }, { args: [[-7, -7]], expected: -7 }]
```
