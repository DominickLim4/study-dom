import { PROBLEMS_DIR, planProblem, type NewProblem, type SolutionLang } from '@/vault'
import { stableId, type SampleWriter } from './writer'

// Problems of the example content: easy, medium and hard, in Python and JavaScript, each with test
// cases; most with a working solution and a history of attempts. Statements are written here in
// our own words; nothing is copied from any judge.

export interface SampleProblem {
  input: NewProblem & { lang: SolutionLang }
  /** Replaces the stub of the first solution: code that passes every case. */
  solution?: string
  /** Attempts as [days ago, cases passed]; the total is the number of cases. */
  attempts: [number, number][]
}

export const PROBLEMS: SampleProblem[] = [
  {
    input: {
      title: 'Soma de dois',
      difficulty: 'easy',
      topics: ['arrays', 'hash'],
      patterns: ['mapa de complementos'],
      entry: 'somaDeDois',
      lang: 'py',
      statement:
        'Dada uma lista de inteiros `nums` e um `alvo`, devolva os índices dos dois números cuja soma é o alvo. Sempre existe exatamente uma resposta e o mesmo elemento não pode ser usado duas vezes.\n\n**Dica:** guarde num dicionário o índice de cada número já visto.',
      cases: [
        { name: 'básico', args: [[2, 7, 11, 15], 9], expected: [0, 1] },
        { name: 'par no fim', args: [[3, 2, 4], 6], expected: [1, 2] },
        { name: 'repetidos', args: [[3, 3], 6], expected: [0, 1] },
      ],
    },
    solution: `def somaDeDois(nums, alvo):
    vistos = {}
    for i, x in enumerate(nums):
        if alvo - x in vistos:
            return [vistos[alvo - x], i]
        vistos[x] = i
    return []
`,
    attempts: [
      [150, 2],
      [149, 3],
      [60, 3],
    ],
  },
  {
    input: {
      title: 'Palíndromo válido',
      difficulty: 'easy',
      topics: ['strings'],
      patterns: ['dois ponteiros'],
      entry: 'ehPalindromo',
      lang: 'js',
      statement:
        'Diga se o texto é um palíndromo considerando só letras e dígitos, sem diferenciar maiúsculas e ignorando acentos.',
      cases: [
        { name: 'frase', args: ['A man, a plan, a canal: Panama'], expected: true },
        { name: 'não é', args: ['race a car'], expected: false },
        { name: 'vazio', args: [' '], expected: true },
        { name: 'acentos', args: ['Socorram-me, subi no ônibus em Marrocos'], expected: true },
      ],
    },
    solution: `function ehPalindromo(texto) {
  const limpo = texto
    .normalize('NFD')
    .replace(/\\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
  let i = 0
  let j = limpo.length - 1
  while (i < j) {
    if (limpo[i] !== limpo[j]) return false
    i++
    j--
  }
  return true
}
`,
    attempts: [
      [120, 3],
      [120, 4],
    ],
  },
  {
    input: {
      title: 'Parênteses balanceados',
      difficulty: 'easy',
      topics: ['pilha', 'strings'],
      patterns: ['pilha'],
      entry: 'balanceado',
      lang: 'py',
      statement:
        'Um texto com `()[]{}` está balanceado quando cada abertura é fechada pelo mesmo tipo, na ordem certa. Devolva `True` ou `False`.',
      cases: [
        { name: 'simples', args: ['()[]{}'], expected: true },
        { name: 'tipos trocados', args: ['(]'], expected: false },
        { name: 'aninhado', args: ['([{}])'], expected: true },
        { name: 'sem fechar', args: ['(('], expected: false },
        { name: 'vazio', args: [''], expected: true },
      ],
    },
    solution: `def balanceado(texto):
    pares = {")": "(", "]": "[", "}": "{"}
    pilha = []
    for c in texto:
        if c in pares:
            if not pilha or pilha.pop() != pares[c]:
                return False
        else:
            pilha.append(c)
    return not pilha
`,
    attempts: [
      [3, 3],
      [1, 4],
      [1, 5],
    ],
  },
  {
    input: {
      title: 'Maior soma de subarray',
      difficulty: 'medium',
      topics: ['arrays', 'programação dinâmica'],
      patterns: ['Kadane'],
      entry: 'maiorSoma',
      lang: 'js',
      statement:
        'Encontre a maior soma possível de um trecho contíguo (com pelo menos um elemento) da lista.',
      cases: [
        { name: 'clássico', args: [[-2, 1, -3, 4, -1, 2, 1, -5, 4]], expected: 6 },
        { name: 'um elemento', args: [[1]], expected: 1 },
        { name: 'quase tudo', args: [[5, 4, -1, 7, 8]], expected: 23 },
        { name: 'só negativos', args: [[-3, -1, -2]], expected: -1 },
      ],
    },
    solution: `function maiorSoma(nums) {
  let atual = 0
  let melhor = -Infinity
  for (const x of nums) {
    atual = Math.max(atual, 0) + x
    melhor = Math.max(melhor, atual)
  }
  return melhor
}
`,
    attempts: [
      [9, 2],
      [8, 3],
    ],
  },
  {
    input: {
      title: 'Agrupar anagramas',
      difficulty: 'medium',
      topics: ['hash', 'strings'],
      patterns: ['chave canônica'],
      entry: 'agrupar',
      lang: 'py',
      statement:
        'Agrupe as palavras que são anagramas umas das outras. Devolva cada grupo em ordem alfabética, e os grupos ordenados pela primeira palavra.',
      cases: [
        {
          name: 'exemplo',
          args: [['eat', 'tea', 'tan', 'ate', 'nat', 'bat']],
          expected: [['ate', 'eat', 'tea'], ['bat'], ['nat', 'tan']],
        },
        { name: 'palavra vazia', args: [['']], expected: [['']] },
      ],
    },
    attempts: [],
  },
  {
    input: {
      title: 'Contar ilhas',
      difficulty: 'medium',
      topics: ['grafos', 'matriz'],
      patterns: ['BFS', 'DFS'],
      entry: 'contarIlhas',
      lang: 'js',
      statement:
        'A grade tem `"1"` (terra) e `"0"` (água). Uma ilha é um grupo de terras ligadas na horizontal ou na vertical. Conte as ilhas.',
      cases: [
        {
          name: 'três ilhas',
          args: [
            [
              ['1', '1', '0', '0', '0'],
              ['1', '1', '0', '0', '0'],
              ['0', '0', '1', '0', '0'],
              ['0', '0', '0', '1', '1'],
            ],
          ],
          expected: 3,
        },
        {
          name: 'uma só',
          args: [
            [
              ['1', '1', '1'],
              ['0', '1', '0'],
              ['1', '1', '1'],
            ],
          ],
          expected: 1,
        },
        { name: 'só água', args: [[['0']]], expected: 0 },
      ],
    },
    solution: `function contarIlhas(grade) {
  const linhas = grade.length
  const colunas = grade[0]?.length ?? 0
  const visto = grade.map((linha) => linha.map(() => false))
  let ilhas = 0
  for (let i = 0; i < linhas; i++) {
    for (let j = 0; j < colunas; j++) {
      if (grade[i][j] !== '1' || visto[i][j]) continue
      ilhas++
      const pilha = [[i, j]]
      visto[i][j] = true
      while (pilha.length > 0) {
        const [a, b] = pilha.pop()
        for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const x = a + da
          const y = b + db
          if (x >= 0 && y >= 0 && x < linhas && y < colunas && grade[x][y] === '1' && !visto[x][y]) {
            visto[x][y] = true
            pilha.push([x, y])
          }
        }
      }
    }
  }
  return ilhas
}
`,
    attempts: [
      [40, 1],
      [39, 3],
      [6, 3],
    ],
  },
  {
    input: {
      title: 'Mediana de duas listas',
      difficulty: 'hard',
      topics: ['arrays'],
      patterns: ['busca binária', 'partição'],
      entry: 'mediana',
      lang: 'py',
      statement:
        'Dadas duas listas ordenadas, devolva a mediana da união delas. O desafio é fazer em `O(log(m + n))`; a versão que junta as listas já passa nos casos.',
      cases: [
        { name: 'ímpar', args: [[1, 3], [2]], expected: 2 },
        {
          name: 'par',
          args: [
            [1, 2],
            [3, 4],
          ],
          expected: 2.5,
        },
        { name: 'uma vazia', args: [[], [1]], expected: 1 },
      ],
    },
    solution: `def mediana(a, b):
    xs = sorted(a + b)
    n = len(xs)
    meio = n // 2
    if n % 2 == 1:
        return xs[meio]
    return (xs[meio - 1] + xs[meio]) / 2
`,
    attempts: [
      [20, 1],
      [2, 2],
    ],
  },
  {
    input: {
      title: 'Distância de edição',
      difficulty: 'hard',
      topics: ['strings', 'programação dinâmica'],
      patterns: ['tabela 2D'],
      entry: 'distancia',
      lang: 'js',
      statement:
        'Quantas operações (inserir, remover ou trocar uma letra) transformam a primeira palavra na segunda, no mínimo?',
      cases: [
        { name: 'horse', args: ['horse', 'ros'], expected: 3 },
        { name: 'intention', args: ['intention', 'execution'], expected: 5 },
        { name: 'vazia', args: ['', 'abc'], expected: 3 },
      ],
    },
    solution: `function distancia(a, b) {
  const linha = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let diagonal = linha[0]
    linha[0] = i
    for (let j = 1; j <= b.length; j++) {
      const acima = linha[j]
      linha[j] = a[i - 1] === b[j - 1] ? diagonal : 1 + Math.min(diagonal, acima, linha[j - 1])
      diagonal = acima
    }
  }
  return linha[b.length]
}
`,
    attempts: [
      [90, 1],
      [88, 3],
      [30, 3],
    ],
  },
]

export interface WrittenProblem {
  id: string
  /** The solution's file name, for the attempts. */
  solution: string
  lang: SolutionLang
  total: number
  attempts: [number, number][]
  difficulty: string
}

/** Writes each problem as the guided screen plans it, with a stable id and a real solution. */
export async function writeProblems(writer: SampleWriter): Promise<WrittenProblem[]> {
  const written: WrittenProblem[] = []
  for (const sample of PROBLEMS) {
    const planned = planProblem(sample.input, writer.clock.ago(160, 20))
    const id = stableId(`problema-${sample.input.title}`)
    const dir = `${PROBLEMS_DIR}/${planned.plan.stem}`
    let solution = ''
    const files = planned.plan.files.map((file) => {
      let text = file.text.replaceAll(planned.id, id)
      if (file.name.startsWith('solutions/')) {
        solution = file.name.slice('solutions/'.length)
        if (sample.solution !== undefined) text = sample.solution
      }
      return { path: `${dir}/${file.name}`, data: text }
    })
    await writer.item('problemas', files, id)
    written.push({
      id,
      solution,
      lang: sample.input.lang,
      total: sample.input.cases?.length ?? 0,
      attempts: sample.attempts,
      difficulty: sample.input.difficulty ?? '',
    })
  }
  return written
}
