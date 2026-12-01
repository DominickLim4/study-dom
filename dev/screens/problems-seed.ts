// Synthetic problems for the development screens: a few problems in each status, with cases,
// solutions and attempts in the log, and one whose problem.md is broken. Statements are short
// summaries written here; nothing is copied from any platform.
import type { VaultFS } from '@/platform/types'
import {
  appendEvent,
  createProblem,
  createSolution,
  newAttemptEvent,
  readTests,
  saveTests,
  type NewProblem,
  type ProblemTests,
  type SolutionLang,
} from '@/vault'

export const TWO_SUM_DIR = 'problems/Two Sum'
const DEVICE = 'dev-screens'

interface Seed {
  problem: NewProblem
  statement: string
  cases: ProblemTests['cases']
  solutions: { lang: SolutionLang; code: string }[]
  /** Attempts as [passed, total, days ago]. */
  attempts: [number, number, number][]
}

const seeds: Seed[] = [
  {
    problem: {
      title: 'Two Sum',
      difficulty: 'easy',
      topics: ['arrays', 'hash'],
      patterns: ['complemento'],
      source: 'https://leetcode.com/problems/two-sum/',
      entry: 'twoSum',
    },
    statement:
      'Dada uma lista de inteiros e um alvo, devolver os índices dos dois números que somam o alvo. Há exatamente uma resposta; o mesmo elemento não pode ser usado duas vezes.\n\nIdeia: guardar num mapa o índice de cada número já visto e procurar o complemento.',
    cases: [
      { id: 'c1', name: 'básico', args: [[2, 7, 11, 15], 9], expected: [0, 1] },
      { id: 'c2', name: 'par no fim', args: [[3, 2, 4], 6], expected: [1, 2] },
      { id: 'c3', name: 'repetidos', args: [[3, 3], 6], expected: [0, 1] },
    ],
    solutions: [
      {
        lang: 'js',
        code: `function twoSum(nums, target) {
  for (let i = 0; i < nums.length; i++) {
    for (let j = i; j < nums.length; j++) {
      if (nums[i] + nums[j] === target) return [i, j]
    }
  }
  return null
}
`,
      },
    ],
    attempts: [[1, 3, 2]],
  },
  {
    problem: {
      title: 'Busca binária',
      difficulty: 'easy',
      topics: ['arrays'],
      patterns: ['busca binária'],
      entry: 'search',
    },
    statement: 'Encontrar a posição de um valor numa lista ordenada, ou -1.',
    cases: [
      { id: 'c1', args: [[-1, 0, 3, 5, 9, 12], 9], expected: 4 },
      { id: 'c2', args: [[-1, 0, 3, 5, 9, 12], 2], expected: -1 },
    ],
    solutions: [
      {
        lang: 'py',
        code: 'def search(nums, target):\n    lo, hi = 0, len(nums) - 1\n    while lo <= hi:\n        mid = (lo + hi) // 2\n        if nums[mid] == target:\n            return mid\n        if nums[mid] < target:\n            lo = mid + 1\n        else:\n            hi = mid - 1\n    return -1\n',
      },
    ],
    attempts: [
      [1, 2, 9],
      [2, 2, 6],
    ],
  },
  {
    problem: {
      title: 'LRU Cache',
      difficulty: 'medium',
      topics: ['hash', 'listas ligadas'],
      patterns: ['design'],
      entry: 'run',
    },
    statement: 'Um cache de capacidade fixa que descarta o item usado há mais tempo.',
    cases: [],
    solutions: [],
    attempts: [],
  },
  {
    problem: {
      title: 'Caminhos numa grade',
      difficulty: 'medium',
      topics: ['programação dinâmica'],
      patterns: ['tabela 2D'],
      entry: 'uniquePaths',
    },
    statement:
      'Quantos caminhos levam do canto superior esquerdo ao inferior direito, só para a direita ou para baixo.',
    cases: [{ id: 'c1', args: [3, 7], expected: 28 }],
    solutions: [],
    attempts: [[0, 1, 1]],
  },
  {
    problem: {
      title: 'Mediana de duas listas',
      difficulty: 'hard',
      topics: ['arrays'],
      patterns: ['busca binária', 'partição'],
      entry: 'median',
    },
    statement: 'A mediana da união de duas listas ordenadas, em tempo logarítmico.',
    cases: [],
    solutions: [],
    attempts: [],
  },
]

export async function seedProblems(fs: VaultFS, now: Date = new Date()): Promise<void> {
  for (const seed of seeds) {
    const created = await createProblem(fs, seed.problem, now)
    const { text } = await fs.readText(created.path)
    await fs.write(
      created.path,
      text.replace('## Enunciado\n', `## Enunciado\n\n${seed.statement}\n`),
    )
    const read = await readTests(fs, created.dir)
    if (read.status === 'ok' && seed.cases.length > 0) {
      await saveTests(fs, created.dir, { ...read.tests, cases: seed.cases }, read)
    }
    for (const solution of seed.solutions) {
      const file = await createSolution(fs, created.dir, solution.lang, created.entry)
      await fs.write(file.path, solution.code)
    }
    for (const [passed, total, daysAgo] of seed.attempts) {
      const at = new Date(now.getTime() - daysAgo * 86_400_000)
      const event = newAttemptEvent(
        {
          problem: created.id,
          solution:
            seed.solutions[0] === undefined ? 'solucao.js' : `solucao.${seed.solutions[0].lang}`,
          lang: seed.solutions[0]?.lang ?? 'js',
          passed,
          total,
          durationMs: 18 * 60_000,
        },
        DEVICE,
        at,
      )
      await appendEvent(fs, DEVICE, event)
    }
  }
  // A problem.md someone edited by hand: no id, a difficulty the app does not know.
  await fs.write(
    'problems/Rascunho quebrado/problem.md',
    '---\ntype: problem\ntitle: Rascunho quebrado\ndifficulty: impossível\ntopics: [grafos]\n---\n## Enunciado\n',
  )
}
