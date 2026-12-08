import { CATEGORY_LIMITS } from '@/vault/course-category'
import { COURSE_LIMITS } from '@/vault/course-format'
import { activitiesSection, rulesSection } from '@/vault/prompts'
import { MAX_ROADMAP_NODES, type RoadmapNode } from '@/vault/roadmap-format'
import { OUTLINE_EXAMPLE, OUTLINE_LIMITS, parseRoadmapOutline } from '@/vault/roadmap-outline'
import { TOOL_LIMITS, type CreateRoadmapInput } from './inputs'
import type { ToolOutput } from './output'

// The formats the writing tools take, told to the model from the same constants their validators
// use: the app's own limits (roadmap-outline, roadmap-format, course-format, course-category), the
// tools' bounds (TOOL_LIMITS) and the very text the app gives a chat when it asks for a lesson
// (prompts.ts: its rules and its activity blocks, each with an example the app's reader accepts).

/** The app's example roadmap (the one its own request to a chat shows), as create_roadmap input. */
export function exampleRoadmap(): CreateRoadmapInput {
  const outline = parseRoadmapOutline(OUTLINE_EXAMPLE)
  const { nodes } = outline.roadmap
  const childrenOf = (key: string) => nodes.filter((node) => node.parent === key)
  const shape = (node: RoadmapNode) => ({
    title: node.title,
    ...(node.body === '' ? {} : { text: node.body }),
    ...(node.resources.length === 0
      ? {}
      : { resources: node.resources.map(({ title, url }) => ({ title, url })) }),
  })
  return {
    title: outline.title,
    description: outline.roadmap.description,
    blocks: nodes
      .filter((node) => node.kind === 'main')
      .map((main) => ({
        ...shape(main),
        topics: childrenOf(main.key).map((topic) => {
          const subtopics = childrenOf(topic.key).map(shape)
          return { ...shape(topic), ...(subtopics.length === 0 ? {} : { subtopics }) }
        }),
      })),
  }
}

function roadmapGuide(): string {
  return [
    '# Roadmap (create_roadmap)',
    '',
    'Um roadmap é um mapa de estudo em árvore: uma sequência de blocos principais, na ordem em que se estuda, e os tópicos de cada bloco. Ele vira um arquivo em tracks/ que o app mostra em Roadmaps.',
    '',
    `- blocks: de ${String(OUTLINE_LIMITS.minBlocks)} a ${String(OUTLINE_LIMITS.maxBlocks)} blocos principais, na ordem de estudo.`,
    `- Cada bloco: title (curto, até seis palavras, sem numeração), text opcional (uma ou duas frases, parágrafo simples: sem títulos "##" e sem itens de lista), topics (até ${String(TOOL_LIMITS.topicsPerBlock)}; de 2 a 6 costuma ser o bom), resources e references.`,
    `- Cada tópico: os mesmos campos, e subtopics (até ${String(TOOL_LIMITS.subtopicsPerTopic)}; um subtópico não tem subtópicos).`,
    `- No total, até ${String(MAX_ROADMAP_NODES)} blocos, tópicos e subtópicos.`,
    `- resources: até ${String(TOOL_LIMITS.resourcesPerBlock)} por bloco, { title, url, note? }, só endereços http:// ou https:// que você tem certeza de que existem (documentação oficial, livros abertos); na dúvida, nenhum.`,
    `- references: até ${String(TOOL_LIMITS.referencesPerBlock)} por bloco, { path } ou { title } de algo que já está no cofre (nota, aula, curso, problema, roadmap), com note opcional. Use list_courses, get_course e list_roadmaps para achar caminhos e títulos; um nome que não existe é recusado com sugestões.`,
    `- category: opcional, um só nome sem "/" (até ${String(CATEGORY_LIMITS.maxNameLength)} caracteres); prefira uma que vault_overview já lista.`,
    '- Títulos repetidos não substituem nada: um roadmap com nome já usado vira "Nome 2".',
    '',
    'Exemplo (o mesmo que o app mostra quando pede um roadmap a um chat):',
    '',
    '```json',
    JSON.stringify(exampleRoadmap(), null, 2),
    '```',
  ].join('\n')
}

function courseGuide(): string {
  return [
    '# Curso (create_course, write_lesson, add_lesson)',
    '',
    'Um curso é uma pasta em courses/ com o course.md (apresentação e sumário) e uma aula em Markdown por arquivo. O app atribui os ids; não escreva ids nem frontmatter.',
    '',
    `- modules: até ${String(COURSE_LIMITS.maxModules)}, cada um com title e lessons, na ordem.`,
    `- lessons: no total até ${String(TOOL_LIMITS.maxLessonFiles)}; cada uma com title (até ${String(COURSE_LIMITS.maxTitleLength)} caracteres) e markdown opcional.`,
    '- Aula sem markdown fica "pendente": aparece no sumário e pode ser escrita depois com write_lesson. Para cursos longos, escreva as primeiras aulas e deixe as outras pendentes.',
    `- markdown: só o corpo da aula, sem frontmatter (---), até ${String(TOOL_LIMITS.maxLessonBytes)} bytes por aula e ${String(TOOL_LIMITS.maxCourseBytes)} bytes no curso inteiro.`,
    `- level: opcional, até ${String(COURSE_LIMITS.maxLevelLength)} caracteres ("iniciante", "intermediário"…).`,
    `- category: opcional, de 1 a ${String(CATEGORY_LIMITS.maxDepth)} nomes separados por "/" ("Backend/Python"), cada um com até ${String(CATEGORY_LIMITS.maxNameLength)} caracteres.`,
    '- language: opcional, "pt", "en", "pt-BR"…',
    '- description: opcional, uma apresentação curta em um parágrafo.',
    '- O curso fica marcado no app como conteúdo gerado, que pode conter erros.',
    '- add_lesson põe uma aula nova num curso existente (no fim de um módulo, ou numa posição); write_lesson escreve uma aula pendente. Nenhuma ferramenta reescreve ou apaga aulas: para mudar uma aula, edite no app.',
    '- Uma atividade inválida (fora do formato, dentro de lista ou citação, sem fechar) faz a aula ser recusada com o motivo, para ela não ficar sem contar no app.',
    '',
    '## Como escrever as aulas',
    '',
    rulesSection('pt'),
    '',
    activitiesSection(),
  ].join('\n')
}

export function formatGuide(input: {
  topic?: 'roadmap' | 'course' | 'all' | undefined
}): ToolOutput {
  const topic = input.topic ?? 'all'
  const parts: string[] = []
  if (topic !== 'course') parts.push(roadmapGuide())
  if (topic !== 'roadmap') parts.push(courseGuide())
  return { text: parts.join('\n\n') }
}
