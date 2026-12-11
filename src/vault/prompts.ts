import type { VaultPath } from '@/platform/types'
import {
  ACTIVITY_FIELDS,
  ACTIVITY_KINDS,
  ACTIVITY_LIMITS,
  activityBlock,
  type ActivityKind,
  type NewActivity,
} from './activity-format'
import { COURSES_DIR, COURSE_FILE, COURSE_TYPE, LESSON_TYPE } from './course-format'
import { folderName } from './names'
import { BUNDLE_END, bundleSeparator, formatBundle } from './package-format'
import { SOLUTION_LANGS } from './problem-format'
import { TRUE_FALSE_OPTIONS } from './question-format'

// The requests the owner copies into a chat to have a course or a lesson written, and pastes the
// reply back into the importer. Pure text from the same names the importer checks, so the format
// asked for and the format accepted cannot drift apart. No YAML library: page code may import it.

const LANGUAGE_NAMES: Record<string, string> = { pt: 'português', en: 'inglês' }

function languageName(tag: string): string {
  return LANGUAGE_NAMES[tag.toLowerCase().split('-')[0] ?? ''] ?? tag
}

const EXAMPLES: Record<ActivityKind, NewActivity> = {
  quiz: {
    kind: 'quiz',
    question: 'Qual a complexidade da busca binária?',
    options: ['O(n)', 'O(log n)', 'O(1)'],
    answer: 1,
    explanation: 'A cada passo o intervalo cai pela metade.',
  },
  exercise: {
    kind: 'exercise',
    prompt: 'Devolva a soma dos elementos da lista.',
    lang: 'py',
    entry: 'soma',
    starter: 'def soma(xs):\n    pass\n',
    cases: [
      { args: [[1, 2, 3]], expected: 6 },
      { args: [[]], expected: 0 },
    ],
  },
  card: {
    kind: 'card',
    front: 'O que é um heap?',
    back: 'Uma árvore binária completa em que cada nó é maior (ou menor) que os filhos.',
  },
}

const FIELD_HELP: Record<string, string> = {
  question: 'a pergunta',
  options: `as opções, de ${String(ACTIVITY_LIMITS.minOptions)} a ${String(ACTIVITY_LIMITS.maxOptions)}`,
  answer: 'o índice da opção certa (0 é a primeira), ou uma lista de índices se houver mais de uma',
  explanation: 'por que a resposta é essa (opcional)',
  prompt: 'o enunciado',
  lang: `a linguagem: ${SOLUTION_LANGS.join(', ')}`,
  entry: 'o nome da função que os casos chamam (letras, números e _, sem palavra reservada)',
  starter: 'o código inicial, que define a função (opcional)',
  cases: 'os casos: uma lista de { args: [argumentos], expected: resultado }, em valores JSON',
  front: 'a pergunta do cartão de revisão',
  back: 'a resposta',
}

/** How activity blocks are written, each kind with its fields and an example. */
export function activitiesSection(): string {
  const parts = ACTIVITY_KINDS.map((kind) => {
    const fields = ACTIVITY_FIELDS[kind]
      .filter((field) => field !== 'id')
      .map((field) => `  - ${field}: ${FIELD_HELP[field] ?? ''}`)
      .join('\n')
    return `- \`${kind}\`:\n${fields}\n\n${activityBlock(EXAMPLES[kind], { withId: false })}`
  })
  return [
    'Atividades são blocos de código cercados cuja linguagem é o tipo da atividade; o conteúdo é YAML, um campo por linha, começando no início da linha (fora de listas e citações):',
    '',
    parts.join('\n'),
  ].join('\n')
}

export function rulesSection(language: string): string {
  return [
    'Regras:',
    `- Escreva em ${languageName(language)}.`,
    '- Explicações originais, com suas palavras. Não copie textos de livros, cursos ou sites.',
    '- Aulas curtas: de 5 a 10 minutos de leitura, uma ideia central por aula.',
    '- Toda aula termina com a seção "## Atividades", com pelo menos um `quiz` e um `card`; inclua um `exercise` quando o tema tiver código.',
    `- Exemplos de código executáveis em blocos ${SOLUTION_LANGS.map((lang) => `\`\`\`${lang}`).join(', ')}.`,
    '- Não escreva campos `id`: o app cria os ids ao importar.',
    '- Sem HTML.',
  ].join('\n')
}

function bundleSection(paths: readonly string[]): string {
  return [
    'Formato da resposta: só o pacote, sem nenhum texto antes ou depois. Cada arquivo começa com a linha separadora com o seu caminho, e o pacote termina com a linha de fim:',
    '',
    ...paths.map((path) => bundleSeparator(path)),
    '…',
    BUNDLE_END,
  ].join('\n')
}

function frontmatter(fields: Record<string, string>): string {
  return `---\n${Object.entries(fields)
    .map(([key, value]) => `${key}: ${value}`)
    .join('\n')}\n---\n`
}

function exampleLesson(courseId?: string): string {
  const fields: Record<string, string> = { type: LESSON_TYPE }
  if (courseId !== undefined) fields['course'] = JSON.stringify(courseId)
  fields['title'] = 'Busca binária'
  return [
    frontmatter(fields),
    'Texto da aula, com exemplos.',
    '',
    '```py',
    'print(sorted([3, 1, 2]))',
    '```',
    '',
    '## Atividades',
    '',
    ...ACTIVITY_KINDS.map((kind) => activityBlock(EXAMPLES[kind], { withId: false })),
  ].join('\n')
}

export interface CoursePromptInput {
  /** What the course is about. */
  topic: string
  /** As the owner puts it: 'iniciante', 'intermediário'… */
  level: string
  /** The language of the content, as 'pt' or 'en'. */
  language: string
  /** How many lessons the outline has. */
  lessons: number
  /** What the owner already knows, to start from there. */
  knows?: string
  /** Written into the course's `origin`. */
  now?: Date
}

/** The folder a course on `topic` is asked to be written in. */
export function courseFolder(topic: string): VaultPath {
  return `${COURSES_DIR}/${folderName(topic) ?? 'curso'}`
}

/**
 * The request for a new course: its course.md (presentation and outline) and its first lesson,
 * in the package format the importer reads; the other lessons are asked one by one (lessonPrompt).
 */
export function coursePrompt(input: CoursePromptInput): string {
  const dir = courseFolder(input.topic)
  const count = Math.max(1, Math.min(60, Math.round(input.lessons)))
  const at = (input.now ?? new Date()).toISOString().slice(0, 10)
  const example = formatBundle([
    {
      path: `${dir}/${COURSE_FILE}`,
      text: [
        frontmatter({
          type: COURSE_TYPE,
          title: JSON.stringify(input.topic.trim()),
          level: JSON.stringify(input.level.trim()),
          language: input.language,
          origin: `{ by: generated, at: "${at}" }`,
        }),
        'Apresentação curta do curso: o que se aprende e para quem é.',
        '',
        '## Fundamentos',
        '',
        '- [[01-busca-binaria|Busca binária]]',
        '- [[02-heap|Heap]]',
        '',
        '## Prática',
        '',
        '- [[03-fila-de-prioridade|Fila de prioridade]]',
      ].join('\n'),
    },
    { path: `${dir}/01-busca-binaria.md`, text: exampleLesson() },
  ])
  return [
    `Escreva um curso curto sobre: ${input.topic.trim()}.`,
    `Nível: ${input.level.trim()}.`,
    `O que eu já sei: ${input.knows?.trim() === undefined || input.knows.trim() === '' ? 'não informado' : input.knows.trim()}.`,
    '',
    'O que escrever:',
    `- O arquivo do curso, ${dir}/${COURSE_FILE}: o frontmatter (type: ${COURSE_TYPE}, title, level, language, origin), uma apresentação curta e o sumário com ${String(count)} aulas em módulos. Cada módulo é um título "## Nome do módulo"; cada aula é um item "- [[NN-nome|Título da aula]]", em que NN-nome é o nome do arquivo da aula sem ".md": dois dígitos na ordem, depois letras minúsculas sem acento, números e hífens.`,
    `- A primeira aula completa, em ${dir}/NN-nome.md, com o frontmatter (type: ${LESSON_TYPE}, title). As outras aulas ficam só no sumário: vou pedir cada uma depois.`,
    '',
    rulesSection(input.language),
    '',
    activitiesSection(),
    '',
    bundleSection([`${dir}/${COURSE_FILE}`, `${dir}/01-….md`]),
    '',
    'Exemplo de resposta (mostra o formato; o conteúdo é seu):',
    '',
    example,
  ].join('\n')
}

export interface LessonPromptInput {
  course: {
    /** 'courses/<folder>' in the vault. */
    dir: VaultPath
    id: string
    title: string
    level?: string
    language?: string
  }
  /** The outline, in order: module titles and each lesson's link target and title. */
  modules: readonly string[]
  lessons: readonly { target: string; title?: string; module: number; written: boolean }[]
  /** The target of the lesson to write. */
  lesson: string
  knows?: string
}

/** The request for one lesson of an existing course, as a package with that one file. */
export function lessonPrompt(input: LessonPromptInput): string {
  const { course } = input
  const entry = input.lessons.find((lesson) => lesson.target === input.lesson)
  const title = entry?.title ?? input.lesson
  const path = `${course.dir}/${input.lesson}.md`
  const outline: string[] = []
  let module = -1
  for (const lesson of input.lessons) {
    if (lesson.module !== module && lesson.module >= 0) {
      outline.push(`## ${input.modules[lesson.module] ?? ''}`)
    }
    module = lesson.module
    const mark = lesson.target === input.lesson ? '  ← esta' : lesson.written ? ' (já escrita)' : ''
    outline.push(`- ${lesson.target}: ${lesson.title ?? lesson.target}${mark}`)
  }
  const language = course.language ?? 'pt'
  const example = formatBundle([{ path, text: exampleLesson(course.id) }])
  return [
    `Escreva uma aula do curso "${course.title}"${course.level === undefined ? '' : ` (nível ${course.level})`}: "${title}".`,
    `O que eu já sei: ${input.knows?.trim() === undefined || input.knows.trim() === '' ? 'não informado' : input.knows.trim()}.`,
    '',
    'Sumário do curso:',
    ...outline,
    '',
    `Escreva só esta aula, no arquivo ${path}, com o frontmatter (type: ${LESSON_TYPE}, course: ${JSON.stringify(course.id)}, title). Continue de onde as aulas anteriores pararam e não adiante as seguintes.`,
    '',
    rulesSection(language),
    '',
    activitiesSection(),
    '',
    bundleSection([path]),
    '',
    'Exemplo de resposta (mostra o formato; o conteúdo é seu):',
    '',
    example,
  ].join('\n')
}

export interface QuestionsPromptInput {
  /** What the questions are about. */
  topic: string
  /** How many questions to ask for (kept between 1 and 40). */
  count: number
  /** Multiple choice, true or false ("Certo" / "Errado"), or both. */
  kind: 'choice' | 'truefalse' | 'both'
  /** What the owner already knows, to ask at that level. */
  knows?: string
}

const QUESTION_EXAMPLES: Record<'choice' | 'truefalse', NewActivity> = {
  choice: {
    kind: 'quiz',
    question: 'Quantas etapas tem o handshake de abertura do TCP?',
    options: ['Duas', 'Três', 'Quatro'],
    answer: 1,
    explanation: 'SYN, SYN-ACK e ACK.',
  },
  truefalse: {
    kind: 'quiz',
    question: 'O UDP garante que os pacotes cheguem na ordem em que foram enviados.',
    options: [...TRUE_FALSE_OPTIONS],
    answer: 1,
    explanation: 'O UDP não ordena nem confirma a entrega; quem precisa disso usa o TCP.',
  },
}

/**
 * The request for questions on a topic, as ```quiz blocks the paste of "Importar questões…" reads
 * (readPastedQuestions); a true-or-false question is a quiz whose options are "Certo" and "Errado".
 */
export function questionsPrompt(input: QuestionsPromptInput): string {
  const count = Math.max(1, Math.min(40, Math.round(input.count)))
  const knows = input.knows?.trim() ?? ''
  const kinds =
    input.kind === 'choice'
      ? ['choice' as const]
      : input.kind === 'truefalse'
        ? ['truefalse' as const]
        : (['choice', 'truefalse'] as const)
  const what =
    input.kind === 'choice'
      ? 'de múltipla escolha'
      : input.kind === 'truefalse'
        ? 'de certo ou errado'
        : 'de múltipla escolha e de certo ou errado, misturadas'
  const fields = ACTIVITY_FIELDS.quiz
    .filter((field) => field !== 'id')
    .map((field) => `  - ${field}: ${FIELD_HELP[field] ?? ''}`)
    .join('\n')
  return [
    `Escreva ${String(count)} ${count === 1 ? 'questão' : 'questões'} ${what} sobre: ${input.topic.trim()}.`,
    `O que eu já sei: ${knows === '' ? 'não informado' : knows}.`,
    '',
    'Cada questão é um bloco de código cercado cuja linguagem é `quiz`; o conteúdo é YAML, um campo por linha, começando no início da linha (fora de listas e citações):',
    fields,
    ...(input.kind === 'choice'
      ? []
      : [
          `- Uma questão de certo ou errado tem exatamente duas opções, nesta ordem: [${TRUE_FALSE_OPTIONS.join(', ')}].`,
        ]),
    '- Uma questão por bloco. Não escreva a linha id: o app dá um id a cada questão.',
    '- Escreva em português, com acentos. Texto simples: sem HTML; código entre crases.',
    '- Uma explicação curta em cada questão: por que a resposta é essa.',
    '- Responda só com os blocos, sem mais nada.',
    '',
    'Exemplo de resposta (mostra o formato; o conteúdo é seu):',
    '',
    kinds.map((kind) => activityBlock(QUESTION_EXAMPLES[kind], { withId: false })).join('\n'),
  ].join('\n')
}
