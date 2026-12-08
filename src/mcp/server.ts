import { McpServer, type CallToolResult } from '@modelcontextprotocol/server'
import { addLesson, createCourse, getCourse, listCourses, writeLesson } from './courses'
import { describeFailure } from './errors'
import { formatGuide } from './format-guide'
import {
  addLessonInput,
  createCourseInput,
  createRoadmapInput,
  formatGuideInput,
  getCourseInput,
  getRoadmapInput,
  listCoursesInput,
  listRoadmapsInput,
  overviewInput,
  writeLessonInput,
} from './inputs'
import type { ToolOutput } from './output'
import { vaultOverview } from './overview'
import { createRoadmap, getRoadmap, listRoadmaps } from './roadmaps'
import { withVault, type OpenedVault, type VaultSource } from './vault'

// The study-dom MCP server: ten tools over the vault the app uses, as a second writer that only
// reads and creates (see second-writer.ts). Each call finds and opens the vault anew, so a folder
// chosen in the app meanwhile is the one used; calls run one at a time, so two writes of one
// conversation never race each other. Descriptions are written for the model that calls them;
// what the tools answer is short Portuguese text the model can relay to the person.

export const SERVER_NAME = 'study-dom'

const INSTRUCTIONS = [
  'study-dom is a personal study app whose data is a folder of Markdown files (the vault).',
  'This server reads the vault and creates roadmaps and courses the app shows at once.',
  'Before creating anything, call format_guide once and follow it; call vault_overview to see the categories in use.',
  'It never deletes, renames or rewrites what exists: to change a roadmap or a lesson that already has text, the person edits it in the app.',
  'Write the content in the language the person uses (Portuguese by default). Answers of the tools are in Portuguese; relay them briefly.',
].join(' ')

const READ = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
}
const CREATE = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
}

export interface ServerOptions {
  version: string
  /** The clock for dates written into new courses; the system clock when absent. */
  now?: () => Date
}

function result(output: ToolOutput): CallToolResult {
  const text = output.path === undefined ? output.text : `${output.text}\n\nCaminho: ${output.path}`
  return { content: [{ type: 'text', text }] }
}

function failure(error: unknown): CallToolResult {
  return { content: [{ type: 'text', text: describeFailure(error) }], isError: true }
}

export function createStudyDomServer(source: VaultSource, options: ServerOptions): McpServer {
  const now = options.now ?? (() => new Date())
  const server = new McpServer(
    { name: SERVER_NAME, title: 'study-dom', version: options.version },
    { instructions: INSTRUCTIONS, capabilities: { tools: {} } },
  )

  let queue: Promise<unknown> = Promise.resolve()
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task)
    queue = next.catch(() => undefined)
    return next
  }
  const onVault =
    <I>(task: (vault: OpenedVault, input: I) => Promise<ToolOutput>) =>
    (input: I): Promise<CallToolResult> =>
      serial(() => withVault(source, (vault) => task(vault, input))).then(result, failure)

  server.registerTool(
    'vault_overview',
    {
      title: 'Visão geral do cofre',
      description:
        'Counts what the study-dom vault holds (notes, courses with their lessons and pending lessons, roadmaps, problems) and lists the course and roadmap categories in use. Call it first to learn the vault and to reuse existing category names.',
      inputSchema: overviewInput,
      annotations: READ,
    },
    onVault((vault) => vaultOverview(vault)),
  )

  server.registerTool(
    'format_guide',
    {
      title: 'Formato de roadmaps e cursos',
      description:
        'Explains the formats create_roadmap, create_course, write_lesson and add_lesson accept: limits, how to write lessons, the activity blocks (quiz, exercise, card) the app runs, and an example roadmap. Read it before writing anything; it does not touch the vault.',
      inputSchema: formatGuideInput,
      annotations: READ,
    },
    (input) => Promise.resolve(result(formatGuide(input))),
  )

  server.registerTool(
    'list_roadmaps',
    {
      title: 'Listar roadmaps',
      description:
        'Lists the roadmaps of the vault with their path, title, category and number of blocks.',
      inputSchema: listRoadmapsInput,
      annotations: READ,
    },
    onVault((vault) => listRoadmaps(vault)),
  )

  server.registerTool(
    'get_roadmap',
    {
      title: 'Ler um roadmap',
      description:
        'Shows one roadmap as an outline: its blocks in order, their topics and subtopics, resources and links to vault items.',
      inputSchema: getRoadmapInput,
      annotations: READ,
    },
    onVault((vault, input: { roadmap: string }) => getRoadmap(vault, input)),
  )

  server.registerTool(
    'create_roadmap',
    {
      title: 'Criar um roadmap',
      description:
        'Creates a new roadmap (a study map: main blocks in study order, each with topics and optional subtopics, web resources and links to notes, lessons or courses already in the vault). It never replaces one: a title in use gets " 2". The file is read back and checked before the answer. Follow format_guide.',
      inputSchema: createRoadmapInput,
      annotations: CREATE,
    },
    onVault(createRoadmap),
  )

  server.registerTool(
    'list_courses',
    {
      title: 'Listar cursos',
      description:
        'Lists the courses of the vault with their folder, title, category, level and lesson counts (written and pending).',
      inputSchema: listCoursesInput,
      annotations: READ,
    },
    onVault((vault) => listCourses(vault)),
  )

  server.registerTool(
    'get_course',
    {
      title: 'Ler um curso',
      description:
        'Shows a course outline (modules and lessons, marking pending ones), or with "lesson" the text of one lesson.',
      inputSchema: getCourseInput,
      annotations: READ,
    },
    onVault((vault, input: { course: string; lesson?: string | undefined }) =>
      getCourse(vault, input),
    ),
  )

  server.registerTool(
    'create_course',
    {
      title: 'Criar um curso',
      description:
        'Creates a new course folder: course.md with the outline and one Markdown file per lesson given with text. Lessons without markdown stay pending (write them later with write_lesson). It never replaces a course: a title in use gets a folder " 2". Activity blocks are checked with the app\'s reader; an invalid one refuses the call with the reason, and nothing is written. Follow format_guide.',
      inputSchema: createCourseInput,
      annotations: CREATE,
    },
    onVault((vault, input: Parameters<typeof createCourse>[1]) =>
      createCourse(vault, input, now()),
    ),
  )

  server.registerTool(
    'write_lesson',
    {
      title: 'Escrever uma aula pendente',
      description:
        'Writes the text of a pending lesson of a course (one listed in the outline without a file yet). It refuses a lesson that already has text: the server never rewrites lessons.',
      inputSchema: writeLessonInput,
      annotations: CREATE,
    },
    onVault(writeLesson),
  )

  server.registerTool(
    'add_lesson',
    {
      title: 'Adicionar uma aula',
      description:
        'Adds a new lesson to an existing course: links it in the outline (at the end of a module, or at a 1-based position) and, with markdown, writes its text; without markdown it stays pending. This is the only change the server makes to an existing file, and it is refused if course.md changed meanwhile.',
      inputSchema: addLessonInput,
      annotations: CREATE,
    },
    onVault(addLesson),
  )

  return server
}
