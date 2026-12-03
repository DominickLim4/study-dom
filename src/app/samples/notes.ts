import { dailyNotePath, formatTask, localDate, type TaskMeta } from '@/vault'
import { DRAWINGS } from './drawings'
import { stableId, noteText, type Clock, type SampleWriter } from './writer'

// Notes of the example content: a few folders of study notes linked to each other, with code,
// a table, tasks around today and two embedded drawings; a few days of the diary; and a small
// blog. Invented text, written for a student of programming.

export const NOTES_DIR = 'notes/Exemplos'
/** The first note written: when it already exists, the content was loaded before. */
export const WELCOME_NOTE = `${NOTES_DIR}/Comece aqui.md`

/** Ids of notes a track or the history points at. */
export const NOTE_IDS = {
  variaveis: stableId('nota-variaveis'),
  listas: stableId('nota-listas'),
  funcoes: stableId('nota-funcoes'),
  complexidade: stableId('nota-complexidade'),
  buscaBinaria: stableId('nota-busca-binaria'),
  grafos: stableId('nota-grafos'),
  pilhas: stableId('nota-pilhas'),
  promises: stableId('nota-promises'),
  git: stableId('nota-git'),
} as const

const task = (text: string, meta: TaskMeta = {}) => formatTask(text, meta)

interface SampleNote {
  path: string
  id: string
  /** Days before today it was created. */
  created: number
  body: (clock: Clock) => string
}

const NOTES: SampleNote[] = [
  {
    path: WELCOME_NOTE,
    id: stableId('nota-comece-aqui'),
    created: 200,
    body: () => `# Comece aqui

Este vault tem **conteúdo de exemplo** para experimentar cada parte do study-dom. Nada aqui é seu: pode editar, mover ou apagar à vontade.

- Notas em pastas, ligadas umas às outras: comece por [[Complexidade de algoritmos]] ou [[Variáveis e tipos]].
- Desenhos dentro das notas: [[Grafos]] e [[Comandos do dia a dia]].
- Tarefas com data e prioridade espalhadas pelas notas: veja a tela **Tarefas**.
- Problemas com casos de teste, cursos com atividades, trilhas, flashcards e um blog.
- Meses de histórico de estudo, para a Home e o Perfil terem o que mostrar.

${task('Abrir a tela de Revisão e responder os cartões de hoje')}
${task('Resolver um problema que ainda está aberto')}
`,
  },
  {
    path: `${NOTES_DIR}/Python/Variáveis e tipos.md`,
    id: NOTE_IDS.variaveis,
    created: 190,
    body: () => `# Variáveis e tipos

Em Python, uma variável é só um nome que aponta para um valor. O tipo pertence ao valor, não ao nome.

\`\`\`python
idade = 21          # int
altura = 1.75       # float
nome = "Lia"        # str
estudando = True    # bool
print(type(idade), type(nome))
\`\`\`

## Tipos básicos

| Tipo | Exemplo | Mutável? |
| --- | --- | --- |
| \`int\` | \`42\` | não |
| \`float\` | \`3.14\` | não |
| \`str\` | \`"texto"\` | não |
| \`list\` | \`[1, 2, 3]\` | sim |
| \`dict\` | \`{"a": 1}\` | sim |

Próximo passo: [[Listas e dicionários]].
`,
  },
  {
    path: `${NOTES_DIR}/Python/Listas e dicionários.md`,
    id: NOTE_IDS.listas,
    created: 185,
    body: (clock) => `# Listas e dicionários

Listas guardam itens em ordem; dicionários ligam chaves a valores. Voltar para [[Variáveis e tipos]].

\`\`\`python
notas = [7.5, 8.0, 9.5]
notas.append(10)
media = sum(notas) / len(notas)

contagem = {}
for palavra in "o rato roeu a roupa do rei de roma".split():
    contagem[palavra[0]] = contagem.get(palavra[0], 0) + 1
print(media, contagem)
\`\`\`

- Buscar por índice numa lista custa \`O(1)\`; procurar um valor custa \`O(n)\`.
- Buscar por chave num dicionário custa \`O(1)\` em média.

## Para praticar

${task('Refazer o exercício de contar palavras com collections.Counter', { due: clock.day(-2), priority: 'medium' })}
${task('Ler sobre list comprehension', { due: clock.day(0) })}
- [x] Entender a diferença entre lista e tupla
`,
  },
  {
    path: `${NOTES_DIR}/Python/Funções.md`,
    id: NOTE_IDS.funcoes,
    created: 170,
    body: () => `# Funções

Uma função dá nome a um pedaço de código e o torna reutilizável.

\`\`\`py
def saudacao(nome, pontuacao="!"):
    return f"Olá, {nome}{pontuacao}"

saudacao("Lia")
\`\`\`

Parâmetros com valor padrão vêm depois dos obrigatórios. Funções também são valores: dá para passá-las como argumento (veja \`sorted(lista, key=len)\`).

Relacionado: [[Listas e dicionários]], [[Complexidade de algoritmos]].
`,
  },
  {
    path: `${NOTES_DIR}/JavaScript/Promises e async.md`,
    id: NOTE_IDS.promises,
    created: 120,
    body: (clock) => `# Promises e async/await

Uma Promise representa um valor que ainda vai chegar. \`async/await\` é só uma forma mais legível de esperar por ela.

\`\`\`js
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms))

async function principal() {
  console.log('começou')
  await espera(200)
  console.log('200 ms depois')
}
principal()
\`\`\`

> Erros dentro de uma função \`async\` viram uma Promise rejeitada: use \`try/catch\` em volta do \`await\`.

${task('Escrever um exemplo com Promise.all e Promise.allSettled', { due: clock.day(1), priority: 'high' })}
${task('Comparar com callbacks do Node', { due: clock.day(6), priority: 'low' })}

Veja também [[Arrays em JavaScript]].
`,
  },
  {
    path: `${NOTES_DIR}/JavaScript/Arrays em JavaScript.md`,
    id: stableId('nota-arrays-js'),
    created: 115,
    body: () => `# Arrays em JavaScript

Os métodos que mais uso, todos sem alterar o array original:

\`\`\`js
const xs = [5, 1, 4, 2, 3]
console.log(xs.map((x) => x * 2))
console.log(xs.filter((x) => x % 2 === 1))
console.log(xs.reduce((soma, x) => soma + x, 0))
console.log(xs.toSorted((a, b) => a - b))
\`\`\`

| Método | Devolve | Altera o original? |
| --- | --- | --- |
| \`map\` | novo array | não |
| \`sort\` | o mesmo array | **sim** |
| \`toSorted\` | novo array | não |
| \`forEach\` | \`undefined\` | não |

Ligado a [[Promises e async]] quando os itens vêm de uma API.
`,
  },
  {
    path: `${NOTES_DIR}/Algoritmos/Complexidade de algoritmos.md`,
    id: NOTE_IDS.complexidade,
    created: 160,
    body: () => `# Complexidade de algoritmos

A notação O descreve como o custo cresce com o tamanho da entrada, ignorando constantes.

| Notação | Nome | Exemplo |
| --- | --- | --- |
| \`O(1)\` | constante | acessar \`xs[i]\` |
| \`O(log n)\` | logarítmica | [[Busca binária]] |
| \`O(n)\` | linear | percorrer uma lista |
| \`O(n log n)\` | linearítmica | ordenar |
| \`O(n²)\` | quadrática | dois laços aninhados |

Regra prática: com \`n = 10⁵\`, um algoritmo \`O(n²)\` já fica lento demais para um juiz online.

Próximos: [[Pilhas e filas]], [[Grafos]].
`,
  },
  {
    path: `${NOTES_DIR}/Algoritmos/Busca binária.md`,
    id: NOTE_IDS.buscaBinaria,
    created: 150,
    body: (clock) => `# Busca binária

Acha um valor numa lista **ordenada** olhando o meio e descartando metade a cada passo: \`O(log n)\`.

\`\`\`python
def busca(xs, alvo):
    lo, hi = 0, len(xs) - 1
    while lo <= hi:
        meio = (lo + hi) // 2
        if xs[meio] == alvo:
            return meio
        if xs[meio] < alvo:
            lo = meio + 1
        else:
            hi = meio - 1
    return -1

busca([1, 3, 5, 7, 9, 11], 7)
\`\`\`

Cuidado com o laço infinito quando \`lo\` e \`hi\` não se movem. Ver [[Complexidade de algoritmos]].

${task('Resolver a variação "primeira posição maior ou igual ao alvo"', { due: clock.day(-4), priority: 'high' })}
`,
  },
  {
    path: `${NOTES_DIR}/Algoritmos/Grafos.md`,
    id: NOTE_IDS.grafos,
    created: 140,
    body: (clock) => `# Grafos

Um grafo é um conjunto de vértices ligados por arestas. Representações comuns: lista de adjacência (grafos esparsos) e matriz (grafos densos).

![[Grafo de exemplo.excalidraw]]

## Busca em largura (BFS)

Visita por camadas usando uma fila; acha o menor caminho em grafos sem pesos. A fila vem de [[Pilhas e filas]].

\`\`\`python
from collections import deque

def bfs(grafo, origem):
    vistos = {origem}
    fila = deque([origem])
    ordem = []
    while fila:
        v = fila.popleft()
        ordem.append(v)
        for w in grafo[v]:
            if w not in vistos:
                vistos.add(w)
                fila.append(w)
    return ordem

bfs({1: [2, 3], 2: [4, 5], 3: [6], 4: [], 5: [], 6: []}, 1)
\`\`\`

## Revisão

${task('Implementar DFS iterativa com pilha', { due: clock.day(0), priority: 'high' })}
${task('Estudar Dijkstra e por que falha com pesos negativos', { due: clock.day(3), priority: 'medium' })}
${task('Ler sobre ordenação topológica', { due: clock.day(10) })}
- [x] Desenhar as camadas da BFS num exemplo
`,
  },
  {
    path: `${NOTES_DIR}/Algoritmos/Pilhas e filas.md`,
    id: NOTE_IDS.pilhas,
    created: 145,
    body: () => `# Pilhas e filas

- **Pilha** (LIFO): o último a entrar é o primeiro a sair. Usada em parênteses balanceados e DFS.
- **Fila** (FIFO): o primeiro a entrar é o primeiro a sair. Usada na BFS de [[Grafos]].

\`\`\`js
const pilha = []
pilha.push(1); pilha.push(2)
console.log(pilha.pop()) // 2

const fila = [1, 2]
console.log(fila.shift()) // 1 (O(n) em array; use um índice para filas grandes)
\`\`\`
`,
  },
  {
    path: `${NOTES_DIR}/Git/Comandos do dia a dia.md`,
    id: NOTE_IDS.git,
    created: 100,
    body: (clock) => `# Comandos do dia a dia

![[Fluxo do Git.excalidraw]]

\`\`\`bash
git status
git switch -c minha-feature
git add -p
git commit -m "feat: adiciona busca"
git push -u origin minha-feature
\`\`\`

| Quero… | Comando |
| --- | --- |
| desfazer mudanças num arquivo | \`git restore arquivo\` |
| tirar do stage | \`git restore --staged arquivo\` |
| ver o histórico resumido | \`git log --oneline --graph\` |
| trazer o remoto sem juntar | \`git fetch\` |

${task('Praticar git rebase -i num repositório de teste', { due: clock.day(2), priority: 'medium' })}
${task('Configurar chave SSH no GitHub', { due: clock.day(-1), priority: 'high' })}
`,
  },
  {
    path: `${NOTES_DIR}/Carreira/Plano de estudos.md`,
    id: stableId('nota-plano'),
    created: 60,
    body: (clock) => `# Plano de estudos

O que quero dominar nos próximos meses, em ordem.

| Bloco | Meta | Onde |
| --- | --- | --- |
| Python | escrever scripts sem consultar a sintaxe | curso Python do zero |
| Algoritmos | 50 problemas resolvidos | Problemas + trilha de entrevistas |
| Git | fluxo de branches sem medo | [[Comandos do dia a dia]] |
| Inglês | ler documentação sem tradutor | flashcards de verbos |

## Esta semana

${task('Terminar o módulo Estruturas do curso de Python', { due: clock.day(-3), priority: 'high' })}
${task('Resolver 3 problemas médios', { due: clock.day(0), priority: 'medium' })}
${task('Revisar os flashcards de Git', { due: clock.day(0), priority: 'low' })}
${task('Escrever um post sobre o que aprendi de grafos', { due: clock.day(4) })}
${task('Montar um portfólio no GitHub', { due: clock.day(20), priority: 'low' })}
${task('Assistir à palestra sobre testes automatizados')}
- [x] Escolher os cursos do semestre
`,
  },
  {
    path: `${NOTES_DIR}/Carreira/Entrevistas técnicas.md`,
    id: stableId('nota-entrevistas'),
    created: 45,
    body: () => `# Entrevistas técnicas

Roteiro para resolver um problema ao vivo:

1. Repetir o enunciado com as próprias palavras e perguntar sobre os limites.
2. Dar exemplos pequenos, inclusive casos de borda (lista vazia, um elemento).
3. Propor a solução ingênua e dizer a [[Complexidade de algoritmos|complexidade]] dela.
4. Melhorar: hash, dois ponteiros, [[Busca binária]], BFS…
5. Codar falando, e testar com os exemplos.

> Falar o raciocínio vale tanto quanto acertar.
`,
  },
]

const DIARY: { ago: number; body: (clock: Clock) => string }[] = [
  {
    ago: 0,
    body: (clock) => `# Diário

Manhã curta: revisei os cartões de Python e reli [[Grafos]].

${task('Fechar a aula de dicionários', { due: clock.day(0), priority: 'high' })}
${task('Tentar de novo o problema Mediana de duas listas', { due: clock.day(1) })}
`,
  },
  {
    ago: 1,
    body: () => `# Diário

Duas sessões de foco de 25 minutos. Resolvi **Parênteses balanceados** depois de errar o caso da pilha vazia.

- [x] Revisar flashcards de inglês
- [x] Ler a nota [[Pilhas e filas]]
`,
  },
  {
    ago: 2,
    body: (clock) => `# Diário

Dia cansativo; só fiz a revisão. Anotei a dúvida sobre \`rebase\` em [[Comandos do dia a dia]].

${task('Perguntar no fórum sobre conflito no rebase', { due: clock.day(-1), priority: 'low' })}
`,
  },
  {
    ago: 5,
    body: () => `# Diário

Comecei o curso de Estruturas de dados. A tabela de [[Complexidade de algoritmos]] ajudou muito.
`,
  },
]

const BLOG_SETTINGS = `---
type: blog
title: "Diário de uma estudante de tecnologia"
description: "Anotações públicas sobre o que estou aprendendo."
author: "Lia"
---
Estudo programação por conta própria e escrevo aqui o que aprendo pelo caminho.
`

function post(
  id: string,
  created: Date,
  title: string,
  labels: string[],
  draft: boolean,
  body: string,
) {
  return `---
type: post
id: ${id}
created: ${created.toISOString()}
title: ${JSON.stringify(title)}
date: ${localDate(created)}
labels: ${JSON.stringify(labels)}
draft: ${String(draft)}
---
${body}`
}

/** Notes, the diary and drawings; the diary only on the first load (its days move with today). */
export async function writeNotes(writer: SampleWriter, firstLoad: boolean): Promise<void> {
  const { clock } = writer
  for (const note of NOTES) {
    await writer.item(
      'notas',
      [{ path: note.path, data: noteText(note.id, clock.ago(note.created, 19), note.body(clock)) }],
      note.id,
    )
  }
  for (const drawing of DRAWINGS) {
    await writer.item('desenhos', [{ path: drawing.path, data: drawing.text() }])
  }
  if (!firstLoad) return
  for (const day of DIARY) {
    const date = clock.ago(day.ago, 8)
    const path = dailyNotePath(date)
    if (await writer.exists(path)) continue
    await writer.item('diarias', [
      { path, data: noteText(stableId(`diario-${path}`), date, day.body(clock)) },
    ])
  }
}

export const POST_IDS = {
  organizo: stableId('post-organizo'),
  problemas: stableId('post-problemas'),
  rebase: stableId('post-rebase'),
} as const

/** The blog's settings (only when it has none) and three posts, one of them a draft. */
export async function writeBlog(writer: SampleWriter): Promise<void> {
  const { clock } = writer
  await writer.file('blog/blog.md', BLOG_SETTINGS)
  const posts = [
    {
      path: 'blog/Como organizo meus estudos.md',
      text: post(
        POST_IDS.organizo,
        clock.ago(75, 21),
        'Como organizo meus estudos',
        ['estudos', 'produtividade'],
        false,
        `Depois de alguns meses tentando de tudo, cheguei a uma rotina simples:

1. **Sessões de foco de 25 minutos**, no máximo quatro por dia.
2. **Revisão espaçada** todo dia, mesmo que só cinco minutos.
3. **Um problema por dia**, de preferência de manhã.

O mais importante foi parar de anotar tudo e passar a anotar só o que eu precisaria explicar para alguém.
`,
      ),
    },
    {
      path: 'blog/O que aprendi resolvendo problemas.md',
      text: post(
        POST_IDS.problemas,
        clock.ago(12, 20),
        'O que aprendi resolvendo problemas de algoritmos',
        ['algoritmos', 'python'],
        false,
        `Três padrões resolvem a maior parte dos problemas fáceis e médios:

- **Mapa de complementos** (Soma de dois);
- **Pilha** (Parênteses balanceados);
- **BFS ou DFS numa grade** (Contar ilhas).

\`\`\`python
def soma_de_dois(nums, alvo):
    vistos = {}
    for i, x in enumerate(nums):
        if alvo - x in vistos:
            return [vistos[alvo - x], i]
        vistos[x] = i
\`\`\`

Errar os casos de borda continua sendo meu ponto fraco.
`,
      ),
    },
    {
      path: 'blog/Rebase sem medo.md',
      text: post(
        POST_IDS.rebase,
        clock.ago(1, 22),
        'Rebase sem medo',
        ['git'],
        true,
        `Rascunho: explicar a diferença entre merge e rebase com o desenho do fluxo do Git.

- [ ] escrever o exemplo com três commits
- [ ] mostrar como sair de um conflito
`,
      ),
    },
  ]
  for (const item of posts) {
    await writer.item('posts', [{ path: item.path, data: item.text }])
  }
}
