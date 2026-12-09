import { isVaultFsError, type VaultPath } from '@/platform/types'
import { frontmatterKeyValue } from '@/vault/frontmatter-edit'
import { joinFrontmatter, readNote, splitFrontmatter } from '@/vault/notes'
import { PACKAGE_LIMITS } from '@/vault/package-format'
import {
  parseRoadmapCategory,
  roadmapCategoryOf,
  withRoadmapCategory,
} from '@/vault/roadmap-categories'
import {
  RoadmapInputError,
  checkRoadmap,
  readRoadmap,
  sameRoadmap,
  slugKey,
  type Roadmap,
  type RoadmapLink,
  type RoadmapNode,
} from '@/vault/roadmap-format'
import { planRoadmap } from '@/vault/roadmaps'
import { TRACKS_DIR, createPlannedTrack } from '@/vault/tracks'
import { ToolInputError, ToolStateError } from './errors'
import type { CreateRoadmapInput, RoadmapNodeInput } from './inputs'
import { findItem, findRoadmap, kindName, linkTargetOf, vaultItems, type VaultItem } from './lookup'
import type { ToolOutput } from './output'
import { revisionOf } from './revision'
import type { OpenedVault } from './vault'

// Roadmaps through the MCP server: listed and read from the index and the file, and created by
// the app's own path (planRoadmap, then createPlannedTrack: a new file under the first free name in
// tracks/, never over another). The roadmap is checked to read back as exactly what was asked
// before it is written, and the written file is read again to be sure.

const encoder = new TextEncoder()

export function oneLine(text: string): string {
  return text.replace(/\s+/gu, ' ').trim()
}

/** Text as a file holds it: LF line breaks, no blank lines or spaces at either end. */
export function tidyText(text: string | undefined): string {
  return (text ?? '').replace(/\r\n?/gu, '\n').trim()
}

export interface Draft {
  roadmap: Roadmap
  /** The input's place of each node, for messages: 'bloco 2', 'bloco 2 › tópico 1'. */
  places: string[]
}

/** The roadmap the input describes, keys given as the app's outline reader gives them. */
async function draftOf(
  input: CreateRoadmapInput,
  linkOf: (ref: NonNullable<RoadmapNodeInput['references']>[number]) => Promise<RoadmapLink>,
): Promise<Draft> {
  const nodes: RoadmapNode[] = []
  const places: string[] = []
  const used = new Set<string>()
  const add = async (
    item: RoadmapNodeInput,
    parent: string | null,
    place: string,
  ): Promise<string> => {
    const base = slugKey(item.title)
    let key = base
    for (let number = 2; used.has(key); number++) key = `${base}-${String(number)}`
    used.add(key)
    const node: RoadmapNode = {
      key,
      title: oneLine(item.title),
      kind: parent === null ? 'main' : 'topic',
      body: tidyText(item.text),
      links: [],
      resources: (item.resources ?? []).map((resource) => ({
        title: oneLine(resource.title),
        url: resource.url,
        ...(resource.note === undefined ? {} : { note: oneLine(resource.note) }),
      })),
    }
    if (parent !== null) node.parent = parent
    for (const ref of item.references ?? []) node.links.push(await linkOf(ref))
    nodes.push(node)
    places.push(place)
    return key
  }
  for (const [b, block] of input.blocks.entries()) {
    const main = await add(block, null, `bloco ${String(b + 1)} ("${oneLine(block.title)}")`)
    for (const [t, topic] of (block.topics ?? []).entries()) {
      const at = `bloco ${String(b + 1)} › tópico ${String(t + 1)} ("${oneLine(topic.title)}")`
      const key = await add(topic, main, at)
      for (const [s, sub] of (topic.subtopics ?? []).entries()) {
        await add(sub, key, `${at} › subtópico ${String(s + 1)} ("${oneLine(sub.title)}")`)
      }
    }
  }
  return {
    roadmap: { description: tidyText(input.description), nodes, edges: [], extraLines: [] },
    places,
  }
}

/** Where `back` (the roadmap as read from its text) differs from `asked`, as advice. */
export function difference(asked: Draft, back: Roadmap): string {
  if (back.description !== asked.roadmap.description) {
    return 'A descrição não volta igual depois de gravada: escreva-a como um ou dois parágrafos simples, sem títulos (##) nem itens de lista.'
  }
  const index = asked.roadmap.nodes.findIndex(
    (node, at) =>
      !sameRoadmap({ ...back, nodes: [node] }, { ...back, nodes: back.nodes.slice(at, at + 1) }),
  )
  const place = asked.places[index] ?? 'um bloco'
  return `O ${place} não volta igual depois de gravado: o texto de um bloco ou tópico deve ser parágrafo simples, sem títulos (##) nem itens de lista ("- ", "1. "); ponha itens como topics ou subtopics, e links como resources ou references.`
}

export function plainError(error: unknown): string | null {
  if (error instanceof RoadmapInputError) return error.message
  if (isVaultFsError(error, 'invalid-path')) {
    return 'o título não tem nenhum caractere que um nome de arquivo aceite'
  }
  return null
}

export async function createRoadmap(
  vault: OpenedVault,
  input: CreateRoadmapInput,
): Promise<ToolOutput> {
  const category = input.category === undefined ? null : parseRoadmapCategory(input.category)
  if (input.category !== undefined && category === null) {
    throw new ToolInputError(
      `A categoria "${input.category}" não serve: use um só nome (sem "/"), de letras, números, espaços e . , + # & ( ) ' -, com até 60 caracteres.`,
    )
  }

  const wantsLinks = input.blocks.some(
    (block) =>
      (block.references?.length ?? 0) > 0 ||
      (block.topics ?? []).some(
        (topic) =>
          (topic.references?.length ?? 0) > 0 ||
          (topic.subtopics ?? []).some((sub) => (sub.references?.length ?? 0) > 0),
      ),
  )
  let items: VaultItem[] = []
  if (wantsLinks) items = await vaultItems(vault.index())
  const from = `${TRACKS_DIR}/roadmap.md`
  const resolve = (target: string) => vault.index().resolveLink(target, from)
  const draft = await draftOf(input, async (ref) => {
    const item = findItem(items, ref)
    const link: RoadmapLink = { target: await linkTargetOf(item, items, resolve) }
    if (ref.note !== undefined) link.note = oneLine(ref.note)
    return link
  })

  const problems = checkRoadmap(draft.roadmap)
  if (problems.length > 0) {
    throw new ToolInputError(
      `O roadmap não pode ser gravado assim: ${problems.slice(0, 5).join('; ')}.`,
    )
  }
  let plan
  try {
    plan = planRoadmap({ title: input.title, roadmap: draft.roadmap })
  } catch (error) {
    const message = plainError(error)
    if (message === null) throw error
    throw new ToolInputError(`O roadmap não pode ser gravado assim: ${message}. Mude o título.`)
  }
  // Read back before writing: what the file will say must be exactly what was asked.
  const preview = readRoadmap(splitFrontmatter(plan.text).body)
  if (!preview.editable || !sameRoadmap(preview.roadmap, draft.roadmap)) {
    throw new ToolInputError(difference(draft, preview.roadmap))
  }
  if (category !== null) {
    const filed = withRoadmapCategory(plan.text, category)
    if (!filed.ok) throw new ToolStateError('A categoria não pôde ser escrita no roadmap.')
    plan = { ...plan, text: filed.text }
  }
  if (encoder.encode(plan.text).length > PACKAGE_LIMITS.maxTextBytes) {
    throw new ToolInputError(
      `O roadmap passaria de ${String(PACKAGE_LIMITS.maxTextBytes)} bytes: encurte os textos ou divida em dois roadmaps.`,
    )
  }

  const created = await createPlannedTrack(vault.fs, plan)
  await verifyRoadmap(vault, created.path, draft.roadmap, input.title, category)

  const blocks = draft.roadmap.nodes.filter((node) => node.kind === 'main').length
  const topics = draft.roadmap.nodes.length - blocks
  const links = draft.roadmap.nodes.reduce((sum, node) => sum + node.links.length, 0)
  const resources = draft.roadmap.nodes.reduce((sum, node) => sum + node.resources.length, 0)
  const lines = [
    `Roadmap criado em ${created.path}.`,
    `Título: ${oneLine(input.title)}${category === null ? '' : ` · categoria: ${category}`}`,
    `${String(blocks)} blocos principais, ${String(topics)} tópicos e subtópicos, ${String(resources)} recursos externos, ${String(links)} referências ao cofre.`,
  ]
  if (created.path !== `${TRACKS_DIR}/${plan.name.stem}${plan.name.ext}`) {
    lines.push('Já havia um arquivo com esse nome; este foi salvo com o próximo número livre.')
  }
  lines.push('Ele aparece em Roadmaps no app study-dom (o app aberto vê o arquivo novo sozinho).')
  return { text: lines.join('\n'), path: created.path }
}

/** Reads the written file again with the app's reader; throws loudly if it is not what was asked. */
export async function verifyRoadmap(
  vault: OpenedVault,
  path: VaultPath,
  roadmap: Roadmap,
  title: string,
  category: string | null,
): Promise<void> {
  const { text } = await vault.fs.readText(path)
  const reading = readRoadmap(splitFrontmatter(text).body)
  const ok =
    reading.format === 'roadmap' &&
    reading.editable &&
    sameRoadmap(reading.roadmap, roadmap) &&
    frontmatterKeyValue(text, 'title') === oneLine(title) &&
    roadmapCategoryOf(text) === category
  if (!ok) {
    throw new ToolStateError(
      `O roadmap foi gravado em ${path}, mas ao relê-lo o app não lê o que foi pedido. Abra-o no app para conferir; o servidor não apaga o que gravou.`,
    )
  }
}

export async function listRoadmaps(vault: OpenedVault): Promise<ToolOutput> {
  const tracks = await vault.index().tracks()
  if (tracks.length === 0) return { text: 'Nenhum roadmap no cofre ainda.' }
  const lines = [`${String(tracks.length)} roadmap(s):`]
  for (const track of tracks) {
    const mains = track.nodes.filter((node) => node.kind === 'main')
    const facts = [
      track.category === undefined ? 'sem categoria' : `categoria: ${track.category}`,
      `${String(mains.length)} blocos`,
      `${String(track.nodes.length - mains.length)} tópicos`,
    ]
    if (track.format === 'track') facts.push('trilha antiga (lida como sequência de itens)')
    lines.push(`- ${track.title} — ${track.path} (${facts.join(', ')})`)
    if (mains.length > 0) lines.push(`  Blocos: ${mains.map((node) => node.title).join(' → ')}`)
  }
  return { text: lines.join('\n') }
}

function renderNode(
  node: RoadmapNode,
  children: Map<string, RoadmapNode[]>,
  depth: number,
): string[] {
  const pad = '  '.repeat(depth)
  const out: string[] = []
  const key = `[chave: ${node.key}]`
  if (node.kind === 'main') out.push('', `## ${node.title} ${key}`)
  else out.push(`${pad}- ${node.title} ${key}`)
  const inner = node.kind === 'main' ? '' : `${pad}  `
  if (node.body !== '') out.push(...node.body.split('\n').map((line) => `${inner}${line}`))
  for (const link of node.links) {
    out.push(
      `${inner}- referência: [[${link.target}${link.heading === undefined ? '' : `#${link.heading}`}]]${link.note === undefined ? '' : ` — ${link.note}`}`,
    )
  }
  for (const resource of node.resources) {
    out.push(
      `${inner}- recurso: ${resource.title} — ${resource.url}${resource.note === undefined ? '' : ` (${resource.note})`}`,
    )
  }
  for (const child of children.get(node.key) ?? []) {
    out.push(...renderNode(child, children, node.kind === 'main' ? 0 : depth + 1))
  }
  return out
}

export async function getRoadmap(
  vault: OpenedVault,
  input: { roadmap: string },
): Promise<ToolOutput> {
  const track = await findRoadmap(vault.index(), input.roadmap)
  const note = await readNote(vault.fs, track.path)
  const reading = readRoadmap(note.body)
  const children = new Map<string, RoadmapNode[]>()
  for (const node of reading.roadmap.nodes) {
    if (node.parent === undefined) continue
    children.set(node.parent, [...(children.get(node.parent) ?? []), node])
  }
  const lines = [
    `# ${track.title}`,
    `Arquivo: ${track.path}`,
    `Revisão: ${await revisionOf(joinFrontmatter(note.frontmatterRaw, note.body))} (para update_roadmap; cada bloco mostra a sua chave)`,
  ]
  if (track.category !== undefined) lines.push(`Categoria: ${track.category}`)
  if (reading.format === 'track') {
    lines.push('Formato: trilha antiga (cada item é um bloco; edite-a no app, não pelo servidor).')
  } else if (!reading.editable) {
    lines.push('Este roadmap abre só para leitura no app (o servidor não o edita).')
  }
  if (reading.roadmap.description !== '') lines.push('', reading.roadmap.description)
  for (const node of reading.roadmap.nodes) {
    if (node.kind === 'main') lines.push(...renderNode(node, children, 0))
  }
  const items = track.items.filter((item) => item.kind !== 'unresolved')
  if (items.length > 0) {
    lines.push('', 'Itens do cofre ligados:')
    for (const item of items)
      lines.push(`- ${item.title} (${kindName(kindOf(item.kind))}, ${item.path ?? ''})`)
  }
  return { text: lines.join('\n'), path: track.path }
}

function kindOf(kind: string): 'note' | 'lesson' | 'course' | 'problem' {
  return kind === 'lesson' || kind === 'course' || kind === 'problem' ? kind : 'note'
}
