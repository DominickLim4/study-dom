import {
  TRACKS_DIR,
  changeRoadmapCategories,
  planRoadmap,
  withRoadmapCategory,
  slugKey,
  type Roadmap,
  type RoadmapEdge,
  type RoadmapMark,
  type RoadmapNode,
  type RoadmapSide,
} from '@/vault'
import type { WrittenCourse } from './courses'
import { stableId, type SampleWriter } from './writer'

// The example roadmaps: three short ones over the example notes, lessons, problems and courses
// (a spine of main blocks with their topics), and a bigger "Python" with topics on both sides,
// subtopics, outside resources, modules of a course and blocks without items. The items are
// references (where to study the topic); the blocks go by the marks the history records.
// Development only, like the rest of samples/.

interface Block {
  title: string
  body?: string
  /** Link targets ('Curso#Módulo' for a module); '' (a lesson that is not there) is left out. */
  links?: string[]
  resources?: [title: string, url: string][]
  side?: RoadmapSide
  topics?: Block[]
}

interface SampleRoadmap {
  key: string
  title: string
  description: string
  /** Its category in the list of roadmaps. */
  category: string
  blocks: Block[]
  /** Extra edges by block title (first block with that title). */
  edges?: [from: string, to: string, style: RoadmapEdge['style']][]
  /** Hand marks for the history, by block title, with how many days ago. */
  marks?: [title: string, status: RoadmapMark, ago: number][]
}

/** A mark the history records against a written roadmap. */
export interface SampleMark {
  track: string
  node: string
  status: RoadmapMark
  ago: number
}

function roadmapOf(sample: SampleRoadmap): { roadmap: Roadmap; keys: Map<string, string> } {
  const used = new Set<string>()
  const keys = new Map<string, string>()
  const nodes: RoadmapNode[] = []
  const add = (block: Block, parent: string | null) => {
    const base = slugKey(block.title)
    let key = base
    for (let number = 2; used.has(key); number++) key = `${base}-${String(number)}`
    used.add(key)
    if (!keys.has(block.title)) keys.set(block.title, key)
    const node: RoadmapNode = {
      key,
      title: block.title,
      kind: parent === null ? 'main' : 'topic',
      body: block.body ?? '',
      links: (block.links ?? [])
        .filter((target) => target !== '')
        .map((written) => {
          const [target = '', heading] = written.split('#')
          return heading === undefined ? { target } : { target, heading }
        }),
      resources: (block.resources ?? []).map(([title, url]) => ({ title, url })),
    }
    if (parent !== null) node.parent = parent
    if (block.side !== undefined) node.side = block.side
    nodes.push(node)
    for (const topic of block.topics ?? []) add(topic, key)
  }
  for (const block of sample.blocks) add(block, null)
  const edges = (sample.edges ?? []).map(([from, to, style]) => ({
    from: keys.get(from) ?? '',
    to: keys.get(to) ?? '',
    style,
  }))
  return { roadmap: { description: sample.description, nodes, edges, extraLines: [] }, keys }
}

/** The categories of the example roadmaps in the list's order; the last one is empty. */
const CATEGORY_ORDER = ['Linguagens', 'Fundamentos', 'Carreira', 'Ferramentas']

function samples(courses: WrittenCourse[]): SampleRoadmap[] {
  const lesson = (key: string, index: number) =>
    (courses.find((course) => course.key === key)?.lessons[index]?.file ?? '').replace(/\.md$/u, '')
  return [
    {
      key: 'python',
      title: 'Primeiros passos em Python',
      category: 'Linguagens',
      description: 'Notas, aulas e um problema para sair do zero em Python.',
      blocks: [
        {
          title: 'Começo',
          links: ['Variáveis e tipos', lesson('python', 0)],
          topics: [{ title: 'Condicionais', links: [lesson('python', 1)] }],
        },
        {
          title: 'Coleções',
          links: ['Listas e dicionários'],
          topics: [{ title: 'Listas e tuplas', links: [lesson('python', 3)] }],
        },
        {
          title: 'Funções',
          links: ['Funções'],
          topics: [{ title: 'Praticar', links: ['Soma de dois'] }],
        },
        { title: 'O curso inteiro', links: ['Python do zero'] },
      ],
      marks: [
        ['Começo', 'done', 30],
        ['Condicionais', 'done', 25],
        ['Coleções', 'doing', 4],
      ],
    },
    {
      key: 'entrevistas',
      title: 'Preparação para entrevistas',
      category: 'Carreira',
      description: 'O roteiro e os problemas que mais aparecem em entrevistas técnicas.',
      blocks: [
        {
          title: 'O roteiro',
          links: ['Entrevistas técnicas'],
          topics: [{ title: 'Complexidade', links: ['Complexidade de algoritmos'] }],
        },
        {
          title: 'Busca e pilhas',
          links: ['Busca binária'],
          topics: [
            { title: 'Soma de dois', links: ['Soma de dois'] },
            { title: 'Parênteses balanceados', links: ['Parênteses balanceados'] },
          ],
        },
        {
          title: 'Programação dinâmica',
          body: 'Comece pelo caso pequeno e guarde o que já calculou.',
          topics: [
            { title: 'Maior soma de subarray', links: ['Maior soma de subarray'] },
            { title: 'Distância de edição', links: ['Distância de edição'] },
          ],
        },
        { title: 'Grafos', topics: [{ title: 'Contar ilhas', links: ['Contar ilhas'] }] },
      ],
      marks: [
        ['O roteiro', 'done', 20],
        ['Soma de dois', 'done', 12],
        ['Busca e pilhas', 'doing', 2],
      ],
    },
    {
      key: 'algoritmos',
      title: 'Algoritmos essenciais',
      category: 'Fundamentos',
      description: 'Das estruturas básicas aos grafos.',
      blocks: [
        {
          title: 'Estruturas básicas',
          links: [lesson('estruturas', 0)],
          topics: [{ title: 'Pilhas e filas', links: ['Pilhas e filas', lesson('estruturas', 2)] }],
        },
        {
          title: 'Grafos',
          links: ['Grafos'],
          topics: [{ title: 'Ilhas', links: ['Contar ilhas'] }],
        },
        {
          title: 'Problemas clássicos',
          topics: [
            { title: 'Anagramas', links: ['Agrupar anagramas'] },
            { title: 'Mediana', links: ['Mediana de duas listas'] },
          ],
        },
        { title: 'O curso', links: ['Estruturas de dados'] },
      ],
      marks: [
        ['Estruturas básicas', 'done', 14],
        ['Grafos', 'doing', 6],
      ],
    },
    {
      key: 'python-roadmap',
      title: 'Python',
      category: 'Linguagens',
      description:
        'Um mapa de Python do primeiro script a programas testados. Cada bloco mostra onde ' +
        'estudar o assunto no app; quem marca o que já foi feito é você.',
      blocks: [
        {
          title: 'Introdução',
          body: 'O que é Python e como rodar um programa.',
          topics: [
            {
              title: 'Instalar o Python',
              side: 'left',
              resources: [['Downloads', 'https://www.python.org/downloads/']],
            },
            { title: 'O REPL' },
            { title: 'Primeiro script' },
          ],
        },
        {
          title: 'Sintaxe básica',
          links: ['Variáveis e tipos', 'Python do zero#Fundamentos'],
          topics: [
            { title: 'Variáveis e tipos', links: [lesson('python', 0)] },
            { title: 'Operadores' },
            {
              title: 'Strings',
              topics: [{ title: 'Fatiamento' }, { title: 'f-strings' }],
            },
            { title: 'Condicionais', links: [lesson('python', 1)] },
            { title: 'Laços', links: [lesson('python', 2)] },
          ],
        },
        {
          title: 'Estruturas de dados',
          links: ['Listas e dicionários', 'Python do zero#Estruturas'],
          topics: [
            { title: 'Listas e tuplas', links: [lesson('python', 3)] },
            { title: 'Dicionários', links: [lesson('python', 4)] },
            { title: 'Conjuntos' },
            { title: 'Compreensões' },
          ],
        },
        {
          title: 'Funções',
          links: ['Funções'],
          topics: [
            { title: 'Parâmetros e retorno', links: [lesson('python', 5)] },
            { title: 'Escopo' },
            { title: 'Lambdas' },
            { title: 'Decoradores', topics: [{ title: 'functools' }] },
          ],
        },
        {
          title: 'Módulos e pacotes',
          topics: [
            { title: 'import' },
            {
              title: 'pip e ambientes virtuais',
              resources: [['Guia de pacotes', 'https://packaging.python.org/pt-br/latest/']],
            },
            { title: 'Biblioteca padrão' },
          ],
        },
        {
          title: 'Erros e arquivos',
          topics: [
            { title: 'Exceções' },
            { title: 'Ler e escrever arquivos' },
            { title: 'Gerenciadores de contexto' },
          ],
        },
        {
          title: 'Orientação a objetos',
          body: 'Classes quando os dados e o comportamento andam juntos.',
          topics: [
            { title: 'Classes', topics: [{ title: 'Métodos especiais' }] },
            { title: 'Herança' },
            { title: 'Dataclasses' },
          ],
        },
        {
          title: 'Testes e qualidade',
          topics: [
            { title: 'pytest', resources: [['Documentação', 'https://docs.pytest.org/']] },
            { title: 'Tipagem com mypy' },
            { title: 'Formatação' },
          ],
        },
        {
          title: 'Projetos',
          topics: [
            { title: 'Soma de dois', links: ['Soma de dois'] },
            { title: 'Contar ilhas', links: ['Contar ilhas'] },
            { title: 'Um script útil' },
          ],
        },
      ],
      edges: [
        ['Compreensões', 'Lambdas', 'dotted'],
        ['pytest', 'Projetos', 'solid'],
      ],
      marks: [
        ['Introdução', 'done', 60],
        ['O REPL', 'done', 60],
        ['Primeiro script', 'done', 59],
        ['Instalar o Python', 'done', 61],
        ['Operadores', 'done', 40],
        ['Strings', 'doing', 20],
        ['Conjuntos', 'skip', 15],
        ['Escopo', 'doing', 3],
      ],
    },
  ]
}

/** Writes the example roadmaps (each once); the hand marks the history records for them. */
export async function writeRoadmaps(
  writer: SampleWriter,
  courses: WrittenCourse[],
): Promise<SampleMark[]> {
  const marks: SampleMark[] = []
  for (const sample of samples(courses)) {
    const { roadmap, keys } = roadmapOf(sample)
    const plan = planRoadmap({ title: sample.title, roadmap }, writer.clock.ago(90, 20))
    const id = stableId(`trilha-${sample.key}`)
    const text = plan.text.replaceAll(plan.id, id)
    const filed = withRoadmapCategory(text, sample.category)
    await writer.item(
      'trilhas',
      [
        {
          path: `${TRACKS_DIR}/${plan.name.stem}${plan.name.ext}`,
          data: filed.ok ? filed.text : text,
        },
      ],
      id,
    )
    for (const [title, status, ago] of sample.marks ?? []) {
      marks.push({ track: id, node: keys.get(title) ?? '', status, ago })
    }
  }
  // The order of the list, with a category that has no roadmap yet; a name already listed (or a
  // settings file that cannot be read) is left as it is.
  for (const name of CATEGORY_ORDER) {
    await changeRoadmapCategories(writer.fs, { op: 'add', name }).catch(() => undefined)
  }
  return marks
}
