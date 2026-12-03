import {
  OUTLINE_LIMITS,
  checkRoadmap,
  noteFileName,
  parseRoadmapOutline,
  planRoadmap,
  slugKey,
  type OutlineProblem,
  type Roadmap,
  type RoadmapPromptInput,
  type TrackPlan,
} from '@/vault'
import { createStrings } from './strings'
import { readTemplate } from './templates'

// What the "Novo roadmap" guide holds and how it becomes a file. Pure: the checks the guide shows,
// the request it builds and the roadmap it writes come from here. The steps that build the request
// (aiRequest) and read the reply (checkReply) stand alone, so a later "send it for me" (the
// desktop app calling a chat's command line) can run them without the guide.

const text = createStrings

/** How the roadmap starts; 'import' is "Importar roadmap…": an outline the person already has. */
export type RoadmapWay = 'blank' | 'template' | 'ai' | 'import'

/** The guide's draft for the session (the AI form and reply are kept on the device: AiDraft). */
export interface RoadmapGuideDraft {
  way: RoadmapWay | null
  /** 0: choosing the way (the paste, for an import); then that way's steps (see stepNames). */
  step: number
  blank: { title: string; description: string }
  /** The template chosen, and the name it will have (its own until renamed). */
  template: { id: string | null; title: string }
  /** The name of a generated or imported roadmap, and the reply title it was proposed from. */
  ai: { title: string; from: string | null }
}

/** The guide's way of opening: "Novo roadmap", or "Importar roadmap…" straight on the paste. */
export type RoadmapGuideMode = 'new' | 'import'

export function emptyGuideDraft(): RoadmapGuideDraft {
  return {
    way: null,
    step: 0,
    blank: { title: '', description: '' },
    template: { id: null, title: '' },
    ai: { title: '', from: null },
  }
}

export interface AiForm {
  topic: string
  level: string
  language: 'pt' | 'en'
  blocks: number
  depth: 1 | 2
  knows: string
}

/** What the "Gerar com IA" way keeps on the device: the form and the pasted reply. */
export interface AiDraft {
  form: AiForm
  reply: string
}

export const EMPTY_AI: AiDraft = {
  form: { topic: '', level: text.levels[0], language: 'pt', blocks: 8, depth: 1, knows: '' },
  reply: '',
}

export function clampBlocks(n: number): number {
  if (!Number.isFinite(n)) return EMPTY_AI.form.blocks
  return Math.min(OUTLINE_LIMITS.maxBlocks, Math.max(OUTLINE_LIMITS.minBlocks, Math.round(n)))
}

/** A stored AiDraft taken back with every field checked (it may come from an older version). */
export function readAiDraft(stored: unknown): AiDraft | null {
  if (typeof stored !== 'object' || stored === null) return null
  const value = stored as Partial<AiDraft>
  const form = value.form as Partial<AiForm> | undefined
  if (typeof form !== 'object') return null
  return {
    reply: typeof value.reply === 'string' ? value.reply : '',
    form: {
      topic: typeof form.topic === 'string' ? form.topic : '',
      level: typeof form.level === 'string' ? form.level : EMPTY_AI.form.level,
      language: form.language === 'en' ? 'en' : 'pt',
      blocks: typeof form.blocks === 'number' ? clampBlocks(form.blocks) : EMPTY_AI.form.blocks,
      depth: form.depth === 2 ? 2 : 1,
      knows: typeof form.knows === 'string' ? form.knows : '',
    },
  }
}

export function aiRequestKey(vaultId: string): string {
  return `roadmap-request:${vaultId}`
}

/** Where each mode keeps its draft: an import never touches a "Novo roadmap" in progress. */
export function guideDraftKeys(
  mode: RoadmapGuideMode,
  vaultId: string,
): { session: string; device: string } {
  return mode === 'import'
    ? { session: `roadmap-import:${vaultId}`, device: `roadmap-import-text:${vaultId}` }
    : { session: `roadmap-guide:${vaultId}`, device: aiRequestKey(vaultId) }
}

/** The empty draft of a mode: an import starts on its own way, at the paste. */
export function emptyDraftFor(mode: RoadmapGuideMode): RoadmapGuideDraft {
  return mode === 'import' ? { ...emptyGuideDraft(), way: 'import' } : emptyGuideDraft()
}

/** The guide holds something the person typed or chose: closing it asks first. */
export function isGuideDirty(draft: RoadmapGuideDraft, ai: AiDraft | null): boolean {
  if (draft.way === 'blank') {
    return draft.blank.title.trim() !== '' || draft.blank.description.trim() !== ''
  }
  if (draft.way === 'template') return draft.template.id !== null
  if (draft.way === 'ai') return ai !== null && (ai.form.topic.trim() !== '' || ai.reply !== '')
  if (draft.way === 'import') return ai !== null && ai.reply !== ''
  return false
}

export function stepNames(way: RoadmapWay | null): readonly string[] {
  return way === null ? text.steps.blank : text.steps[way]
}

/** The input of roadmapPrompt for the form (what the person knows only when they said it). */
export function promptInput(form: AiForm): RoadmapPromptInput {
  return {
    topic: form.topic,
    level: form.level,
    language: form.language,
    blocks: clampBlocks(form.blocks),
    depth: form.depth,
    ...(form.knows.trim() === '' ? {} : { knows: form.knows }),
  }
}

export interface ReplyNote {
  /** 1-based line of the reply; 0 for the whole reply. */
  line: number
  message: string
  /** The line as written, when there is one. */
  quote: string
}

export interface ReplyCheck {
  title: string
  roadmap: Roadmap
  blocks: number
  topics: number
  /** The reply gives a roadmap the app can write. */
  usable: boolean
  /** What was left out or changed, in plain words. */
  notes: ReplyNote[]
}

function noteOf(problem: OutlineProblem): ReplyNote {
  return {
    line: problem.line,
    message: text.problem[problem.code] ?? '',
    quote: problem.text.trim(),
  }
}

/** Counts of a roadmap: its main blocks, its topics (subtopics included) and its links. */
export function sizeOf(roadmap: Roadmap): { blocks: number; topics: number; links: number } {
  let blocks = 0
  let links = 0
  for (const node of roadmap.nodes) {
    if (node.kind === 'main') blocks++
    links += node.resources.length + node.links.length
  }
  return { blocks, topics: roadmap.nodes.length - blocks, links }
}

/** The pasted reply read as a roadmap, with what the guide says about it. */
export function checkReply(reply: string): ReplyCheck {
  const outline = parseRoadmapOutline(reply)
  const { blocks, topics } = sizeOf(outline.roadmap)
  return {
    title: outline.title,
    roadmap: outline.roadmap,
    blocks,
    topics,
    usable: blocks > 0 && checkRoadmap(outline.roadmap).length === 0,
    notes: outline.problems.map(noteOf),
  }
}

/** A new roadmap with only its description and a first main block to start from. */
export function blankRoadmap(description: string): Roadmap {
  return {
    description: description.trim(),
    nodes: [
      {
        key: slugKey(text.firstBlock),
        title: text.firstBlock,
        kind: 'main',
        body: '',
        links: [],
        resources: [],
      },
    ],
    edges: [],
    extraLines: [],
  }
}

/** The error under a name field, or null when a file can be named after it. */
export function nameError(title: string): string | null {
  return title.trim() === '' || noteFileName(title) === null ? text.nameMissing : null
}

/** What the guide will write: the name and the roadmap (null while the way is not filled in). */
export function outcomeOf(
  draft: RoadmapGuideDraft,
  ai: AiDraft | null,
): { title: string; roadmap: Roadmap } | null {
  switch (draft.way) {
    case 'blank':
      return { title: draft.blank.title.trim(), roadmap: blankRoadmap(draft.blank.description) }
    case 'template': {
      const template = draft.template.id === null ? null : readTemplate(draft.template.id)
      return template === null
        ? null
        : { title: draft.template.title.trim(), roadmap: template.roadmap }
    }
    case 'ai':
    case 'import': {
      if (ai === null) return null
      const reply = checkReply(ai.reply)
      return reply.usable ? { title: draft.ai.title.trim(), roadmap: reply.roadmap } : null
    }
    default:
      return null
  }
}

/** The file of `outcome`, exactly as it will be written; null when it cannot be one. */
export function planOf(outcome: { title: string; roadmap: Roadmap } | null): TrackPlan | null {
  if (outcome === null || nameError(outcome.title) !== null) return null
  try {
    return planRoadmap(outcome)
  } catch {
    return null
  }
}

/** The name proposed for a generated roadmap: the reply's title, else the topic. */
export function proposedAiTitle(reply: ReplyCheck, form: AiForm): string {
  return reply.title.trim() === '' ? form.topic.trim() : reply.title.trim()
}

/** The main blocks of a roadmap with how many topics hang under each (subtopics included). */
export function spineOf(roadmap: Roadmap): { key: string; title: string; topics: number }[] {
  const parentOf = new Map<string, string>()
  for (const node of roadmap.nodes)
    if (node.parent !== undefined) parentOf.set(node.key, node.parent)
  const mainOf = (key: string): string => {
    let at = key
    const seen = new Set<string>()
    for (let parent = parentOf.get(at); parent !== undefined; parent = parentOf.get(at)) {
      if (seen.has(parent)) break
      seen.add(parent)
      at = parent
    }
    return at
  }
  const counts = new Map<string, number>()
  for (const node of roadmap.nodes) {
    if (node.kind !== 'topic') continue
    const main = mainOf(node.key)
    counts.set(main, (counts.get(main) ?? 0) + 1)
  }
  return roadmap.nodes
    .filter((node) => node.kind === 'main')
    .map((node) => ({ key: node.key, title: node.title, topics: counts.get(node.key) ?? 0 }))
}
