import { COURSES_DIR, activityBlock, planCourse, splitFrontmatter, type NewActivity } from '@/vault'
import { stableId, type SampleWriter } from './writer'

// Courses of the example content, planned exactly as the guided screen plans a course (course.md
// with the outline, one file per lesson) and given lessons with text, code and activities. One is
// finished, one is half done and one is just started (the history marks which lessons are done).

interface SampleLesson {
  title: string
  body: string
  activities: NewActivity[]
}

interface SampleCourse {
  key: string
  title: string
  level: string
  category: string
  description: string
  modules: { title: string; lessons: SampleLesson[] }[]
  /** How many lessons, from the first, the history marks as done. */
  done: number
}

const quiz = (
  id: string,
  question: string,
  options: string[],
  answer: number,
  explanation: string,
): NewActivity => ({ kind: 'quiz', id, question, options, answer, explanation })

const card = (id: string, front: string, back: string): NewActivity => ({
  kind: 'card',
  id,
  front,
  back,
})

export const COURSES: SampleCourse[] = [
  {
    key: 'python',
    title: 'Python do zero',
    level: 'iniciante',
    category: 'Programação/Python',
    description:
      'Do primeiro print às funções: a base de Python para quem nunca programou, com exemplos que rodam na própria aula.',
    done: 3,
    modules: [
      {
        title: 'Fundamentos',
        lessons: [
          {
            title: 'Variáveis e tipos',
            body: 'Uma variável dá nome a um valor. Python descobre o tipo sozinho.\n\n```py\nidade = 21\nnome = "Lia"\nprint(type(idade), type(nome))\n```\n',
            activities: [
              quiz(
                'q-py-tipos-1',
                'Qual é o tipo de `3.0`?',
                ['int', 'float', 'str'],
                1,
                'Tem ponto decimal: é float.',
              ),
              card(
                'c-py-aula-tipos',
                'Como descobrir o tipo de um valor em Python?',
                '`type(valor)`',
              ),
            ],
          },
          {
            title: 'Condicionais',
            body: '`if`, `elif` e `else` escolhem um caminho. O bloco é definido pela indentação.\n\n```py\nnota = 7\nif nota >= 7:\n    print("aprovada")\nelif nota >= 5:\n    print("recuperação")\nelse:\n    print("reprovada")\n```\n',
            activities: [
              quiz(
                'q-py-cond-1',
                'O que define o bloco de um `if` em Python?',
                ['Chaves', 'Indentação', 'A palavra end'],
                1,
                'Python usa a indentação.',
              ),
              quiz(
                'q-py-cond-2',
                'Quantos `elif` um `if` pode ter?',
                ['Nenhum', 'Um', 'Quantos precisar'],
                2,
                'Não há limite.',
              ),
            ],
          },
          {
            title: 'Laços de repetição',
            body: '`for` percorre uma sequência; `while` repete enquanto a condição vale.\n\n```py\nfor i in range(3):\n    print(i)\n```\n',
            activities: [
              quiz(
                'q-py-laco-1',
                'O que `range(3)` produz?',
                ['1, 2, 3', '0, 1, 2', '0, 1, 2, 3'],
                1,
                'Começa em 0 e para antes do 3.',
              ),
              {
                kind: 'exercise',
                id: 'e-py-laco-1',
                prompt: 'Devolva a soma dos números de 1 até `n`.',
                lang: 'py',
                entry: 'soma_ate',
                starter: 'def soma_ate(n):\n    return 0\n',
                cases: [
                  { args: [3], expected: 6 },
                  { args: [10], expected: 55 },
                ],
              },
            ],
          },
        ],
      },
      {
        title: 'Estruturas',
        lessons: [
          {
            title: 'Listas e tuplas',
            body: 'Listas mudam; tuplas não. Use tuplas para registros que não devem ser alterados.\n\n```py\nxs = [3, 1, 2]\nxs.sort()\nponto = (2, 5)\nprint(xs, ponto)\n```\n',
            activities: [
              quiz(
                'q-py-listas-1',
                'Qual destas é imutável?',
                ['list', 'tuple', 'dict'],
                1,
                'Tuplas não podem ser alteradas.',
              ),
              card(
                'c-py-aula-listas',
                'Como acrescentar um item ao fim de uma lista?',
                '`lista.append(item)`',
              ),
            ],
          },
          {
            title: 'Dicionários',
            body: 'Um dicionário liga chaves a valores, com busca rápida por chave.\n\n```py\nidades = {"Ana": 20, "Bia": 22}\nidades["Caio"] = 19\nprint(idades.get("Davi", "não sei"))\n```\n',
            activities: [
              quiz(
                'q-py-dict-1',
                'O que `d.get("x", 0)` devolve se não houver "x"?',
                ['Um erro', 'None', '0'],
                2,
                'O segundo argumento é o valor padrão.',
              ),
            ],
          },
          {
            title: 'Funções',
            body: 'Funções recebem parâmetros e devolvem valores com `return`.\n\n```py\ndef dobro(x):\n    return 2 * x\n\ndobro(21)\n```\n',
            activities: [
              {
                kind: 'exercise',
                id: 'e-py-func-1',
                prompt: 'Escreva `maior(xs)` que devolve o maior número da lista, sem usar `max`.',
                lang: 'py',
                entry: 'maior',
                starter: 'def maior(xs):\n    pass\n',
                cases: [
                  { args: [[3, 9, 2]], expected: 9 },
                  { args: [[-5, -2]], expected: -2 },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  {
    key: 'git',
    title: 'Git e GitHub',
    level: 'iniciante',
    category: 'Ferramentas/Git',
    description:
      'Controle de versão no dia a dia: commits, branches, merge e pull requests, sem decorar comandos.',
    done: 4,
    modules: [
      {
        title: 'Fundamentos',
        lessons: [
          {
            title: 'O que é controle de versão',
            body: 'O Git guarda fotos (commits) do projeto ao longo do tempo, e permite voltar a qualquer uma.\n',
            activities: [
              quiz(
                'q-git-intro-1',
                'O Git guarda o histórico em…',
                ['Um servidor obrigatório', 'Cada repositório local', 'Só no GitHub'],
                1,
                'Cada cópia tem o histórico inteiro.',
              ),
              quiz(
                'q-git-intro-2',
                'Um commit é…',
                ['Um arquivo', 'Uma foto do projeto', 'Uma branch'],
                1,
                'Um retrato do estado dos arquivos.',
              ),
            ],
          },
          {
            title: 'Primeiro repositório',
            body: '```bash\ngit init\ngit add .\ngit commit -m "primeiro commit"\n```\n',
            activities: [
              quiz(
                'q-git-repo-1',
                'Qual comando põe mudanças no stage?',
                ['git commit', 'git add', 'git push'],
                1,
                '`git add` prepara o próximo commit.',
              ),
              card(
                'c-git-aula-status',
                'Que comando mostra o que mudou e o que está no stage?',
                '`git status`',
              ),
            ],
          },
          {
            title: 'Branches e merge',
            body: 'Uma branch é uma linha de trabalho independente. `git merge` junta duas linhas.\n\n```bash\ngit switch -c nova-ideia\ngit switch main\ngit merge nova-ideia\n```\n',
            activities: [
              quiz(
                'q-git-branch-1',
                'Como criar uma branch e já ir para ela?',
                ['git branch -d', 'git switch -c nome', 'git merge nome'],
                1,
                '`-c` cria a branch.',
              ),
              quiz(
                'q-git-branch-2',
                'Um conflito de merge acontece quando…',
                [
                  'As duas branches mudam as mesmas linhas',
                  'Há muitos commits',
                  'A branch é antiga',
                ],
                0,
                'O Git não sabe qual versão manter.',
              ),
            ],
          },
        ],
      },
      {
        title: 'Colaboração',
        lessons: [
          {
            title: 'GitHub e pull requests',
            body: 'Um pull request pede para juntar uma branch a outra, com revisão e conversa no meio.\n',
            activities: [
              quiz(
                'q-git-pr-1',
                'Qual comando envia commits para o remoto?',
                ['git pull', 'git fetch', 'git push'],
                2,
                '`push` envia; `pull` traz.',
              ),
              quiz(
                'q-git-pr-2',
                'Para que serve a revisão de um PR?',
                [
                  'Deixar o código mais lento',
                  'Outra pessoa conferir a mudança',
                  'Apagar a branch',
                ],
                1,
                'Revisão é a conferência antes de juntar.',
              ),
            ],
          },
        ],
      },
    ],
  },
  {
    key: 'estruturas',
    title: 'Estruturas de dados',
    level: 'intermediário',
    category: 'Computação/Algoritmos',
    description:
      'As estruturas que aparecem em todo problema: custo de cada operação e quando usar cada uma.',
    done: 1,
    modules: [
      {
        title: 'Base',
        lessons: [
          {
            title: 'Complexidade',
            body: 'Medimos o custo pelo número de passos em função do tamanho da entrada.\n',
            activities: [
              quiz(
                'q-ed-comp-1',
                'Percorrer uma lista uma vez custa…',
                ['O(1)', 'O(n)', 'O(n²)'],
                1,
                'Cada elemento é visto uma vez.',
              ),
              quiz(
                'q-ed-comp-2',
                'Dois laços aninhados sobre n itens custam…',
                ['O(n)', 'O(n log n)', 'O(n²)'],
                2,
                'n vezes n.',
              ),
            ],
          },
          {
            title: 'Arrays e listas ligadas',
            body: 'Arrays dão acesso por índice em `O(1)`; listas ligadas inserem no começo em `O(1)`.\n',
            activities: [
              card(
                'c-ed-aula-lista',
                'Inserir no começo de uma lista ligada custa quanto?',
                '`O(1)`',
              ),
            ],
          },
          {
            title: 'Pilhas e filas',
            body: 'Pilha: último a entrar, primeiro a sair. Fila: primeiro a entrar, primeiro a sair.\n',
            activities: [
              quiz(
                'q-ed-pilha-1',
                'Qual estrutura a BFS usa?',
                ['Pilha', 'Fila', 'Heap'],
                1,
                'A fila mantém a ordem por camadas.',
              ),
              {
                kind: 'exercise',
                id: 'e-ed-pilha-1',
                prompt: 'Inverta a lista usando uma pilha (sem `reverse`).',
                lang: 'js',
                entry: 'inverter',
                starter: 'function inverter(xs) {\n  return xs\n}\n',
                cases: [
                  { args: [[1, 2, 3]], expected: [3, 2, 1] },
                  { args: [[]], expected: [] },
                ],
              },
            ],
          },
        ],
      },
      {
        title: 'Estruturas avançadas',
        lessons: [
          {
            title: 'Tabelas hash',
            body: 'Uma função de hash espalha as chaves em baldes; buscar custa `O(1)` em média.\n',
            activities: [
              quiz(
                'q-ed-hash-1',
                'O pior caso de busca numa tabela hash é…',
                ['O(1)', 'O(log n)', 'O(n)'],
                2,
                'Quando todas as chaves caem no mesmo balde.',
              ),
            ],
          },
          {
            title: 'Árvores e heaps',
            body: 'Um heap mantém o menor (ou o maior) elemento na raiz; inserir e remover custam `O(log n)`.\n',
            activities: [
              card('c-ed-aula-heap', 'Custo de inserir num heap binário?', '`O(log n)`'),
            ],
          },
        ],
      },
    ],
  },
]

export interface WrittenCourse {
  id: string
  key: string
  /** Lessons in order: id and the ids of their activities. */
  lessons: { id: string; file: string; quizzes: string[]; activities: string[] }[]
  done: number
  dir: string
}

/** Writes each course as the guided screen plans it, with stable ids and the lessons' content. */
export async function writeCourses(writer: SampleWriter): Promise<WrittenCourse[]> {
  const written: WrittenCourse[] = []
  for (const course of COURSES) {
    const lessons = course.modules.flatMap((module) => module.lessons)
    const planned = planCourse(
      {
        title: course.title,
        level: course.level,
        category: course.category,
        description: course.description,
        modules: course.modules.map((module) => ({
          title: module.title,
          lessons: module.lessons.map((lesson) => ({ title: lesson.title })),
        })),
      },
      writer.clock.ago(180, 19),
    )
    const id = stableId(`curso-${course.key}`)
    const ids = new Map<string, string>([[planned.id, id]])
    planned.lessons.forEach((lesson, index) => {
      ids.set(lesson.id, stableId(`aula-${course.key}-${String(index)}`))
    })
    const withIds = (text: string) => {
      let result = text
      for (const [from, to] of ids) result = result.replaceAll(from, to)
      return result
    }
    const dir = `${COURSES_DIR}/${planned.plan.stem}`
    const files = planned.plan.files.map((file) => {
      const text = withIds(file.text)
      const index = planned.lessons.findIndex((lesson) => lesson.file === file.name)
      const lesson = lessons[index]
      if (lesson === undefined) return { path: `${dir}/${file.name}`, data: text }
      const { frontmatterRaw } = splitFrontmatter(text)
      const blocks = lesson.activities.map((activity) => activityBlock(activity)).join('\n')
      return {
        path: `${dir}/${file.name}`,
        data: `${frontmatterRaw ?? ''}${lesson.body}\n## Atividades\n\n${blocks}`,
      }
    })
    await writer.item('cursos', files, id)
    const lessonIds = planned.lessons.map((lesson, index) => {
      const activities = lessons[index]?.activities ?? []
      return {
        id: ids.get(lesson.id) ?? '',
        file: lesson.file,
        quizzes: activities.filter((a) => a.kind === 'quiz').map((a) => a.id ?? ''),
        activities: activities.map((a) => a.id ?? ''),
      }
    })
    writer.own(
      id,
      lessonIds.flatMap((lesson) => [lesson.id, ...lesson.activities]),
    )
    written.push({ id, key: course.key, lessons: lessonIds, done: course.done, dir })
  }
  return written
}
