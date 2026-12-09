import { isVaultFsError, type VaultPath } from '@/platform/types'
import { setFrontmatterText } from '@/vault/frontmatter-edit'
import { joinFrontmatter, splitFrontmatter } from '@/vault/notes'
import { PACKAGE_LIMITS } from '@/vault/package-format'
import { parseRoadmapCategory, withRoadmapCategory } from '@/vault/roadmap-categories'
import {
  checkRoadmap,
  readRoadmap,
  sameRoadmap,
  slugKey,
  type Roadmap,
  type RoadmapLink,
  type RoadmapNode,
} from '@/vault/roadmap-format'
import {
  openRoadmap,
  roadmapBody,
  roadmapFileText,
  saveRoadmap,
  type OpenedRoadmap,
} from '@/vault/roadmaps'
import { TRACKS_DIR } from '@/vault/tracks'
import { ToolInputError, ToolStateError } from './errors'
import type { EditedNodeInput, UpdateRoadmapInput } from './inputs'
import { byteLength } from './lessons'
import { findItem, findRoadmap, linkTargetOf, titleKey, vaultItems, type VaultItem } from './lookup'
import type { ToolOutput } from './output'
import { checkRevision, keepPrevious, previousVersionNote } from './revision'
import { difference, oneLine, plainError, tidyText, type Draft } from './roadmaps'
import type { OpenedVault } from './vault'

// update_roadmap: a roadmap already in the vault gets a new title, category, description or
// blocks, under the second writer's rules and through the app's own path for roadmaps (checkRoadmap,
// serializeRoadmap over the file's body, saveRoadmap over the version read). A block's key is its
// identity (the app's progress marks in the log and its layout lines name it), so every block the
// model keeps carries its key; a block it leaves out must be named in removeBlocks, and a new block
// never takes the key of a block that was there (marks of a removed block must not move to it).
// What a kept block does not say (text, resources, references) stays as it was.

interface Flat {
  item: EditedNodeInput
  parent: number | null
  kind: 'main' | 'topic'
  place: string
}

function flatten(blocks: NonNullable<UpdateRoadmapInput['blocks']>): Flat[] {
  const flat: Flat[] = []
  for (const [b, block] of blocks.entries()) {
    const at = `bloco ${String(b + 1)} ("${oneLine(block.title)}")`
    const main = flat.push({ item: block, parent: null, kind: 'main', place: at }) - 1
    for (const [t, topic] of (block.topics ?? []).entries()) {
      const there = `${at} › tópico ${String(t + 1)} ("${oneLine(topic.title)}")`
      const index = flat.push({ item: topic, parent: main, kind: 'topic', place: there }) - 1
      for (const [s, sub] of (topic.subtopics ?? []).entries()) {
        flat.push({
          item: sub,
          parent: index,
          kind: 'topic',
          place: `${there} › subtópico ${String(s + 1)} ("${oneLine(sub.title)}")`,
        })
      }
    }
  }
  return flat
}

/** The key of every input block: its own, the one of the same title, or a new one. */
function settleKeys(flat: readonly Flat[], old: Roadmap, remove: readonly string[]): string[] {
  const oldByKey = new Map(old.nodes.map((node) => [node.key, node]))
  const claimed = new Map<string, number>()
  const keys: (string | undefined)[] = flat.map(() => undefined)
  for (const [index, { item, place }] of flat.entries()) {
    if (item.key === undefined) continue
    if (!oldByKey.has(item.key)) {
      throw new ToolInputError(
        `O ${place} diz a chave "${item.key}", que este roadmap não tem. Use as chaves que get_roadmap mostra; para um bloco novo, deixe "key" de fora.`,
      )
    }
    if (claimed.has(item.key)) {
      throw new ToolInputError(
        `A chave "${item.key}" aparece em dois blocos (${flat[claimed.get(item.key) ?? 0]?.place ?? ''} e ${place}): cada bloco existente fica num lugar só.`,
      )
    }
    claimed.set(item.key, index)
    keys[index] = item.key
  }
  // A block without its key is the block of the same title, when exactly one is left to take.
  for (const [index, { item }] of flat.entries()) {
    if (keys[index] !== undefined) continue
    const same = old.nodes.filter(
      (node) => !claimed.has(node.key) && titleKey(node.title) === titleKey(item.title),
    )
    const [only] = same
    if (only !== undefined && same.length === 1 && !remove.includes(only.key)) {
      claimed.set(only.key, index)
      keys[index] = only.key
    }
  }
  const used = new Set([...oldByKey.keys()])
  return flat.map(({ item }, index) => {
    const known = keys[index]
    if (known !== undefined) return known
    const base = slugKey(item.title)
    let key = base
    for (let number = 2; used.has(key); number++) key = `${base}-${String(number)}`
    used.add(key)
    return key
  })
}

function checkRemovals(old: Roadmap, keys: readonly string[], remove: readonly string[]): string[] {
  const kept = new Set(keys)
  const oldKeys = new Set(old.nodes.map((node) => node.key))
  const wrong = remove.filter((key) => !oldKeys.has(key) || kept.has(key))
  if (wrong.length > 0) {
    throw new ToolInputError(
      `removeBlocks lista chaves que não saem: ${wrong.slice(0, 10).join(', ')} (ou o roadmap não as tem, ou continuam em blocks). Nada foi gravado.`,
    )
  }
  const removed = new Set(remove)
  const lost = old.nodes.filter((node) => !kept.has(node.key) && !removed.has(node.key))
  if (lost.length > 0) {
    throw new ToolInputError(
      `Os blocos ${lost
        .slice(0, 20)
        .map((node) => `"${node.title}" (${node.key})`)
        .join(
          ', ',
        )} não estão em blocks. Para mantê-los (com o progresso marcado no app), ponha-os em blocks com a "key" deles; para tirá-los de propósito, liste as chaves em removeBlocks. Nada foi gravado.`,
    )
  }
  return [...removed]
}

async function rebuilt(
  vault: OpenedVault,
  old: Roadmap,
  input: UpdateRoadmapInput,
  blocks: NonNullable<UpdateRoadmapInput['blocks']>,
): Promise<{ draft: Draft; removed: string[] }> {
  const flat = flatten(blocks)
  const remove = input.removeBlocks ?? []
  const keys = settleKeys(flat, old, remove)
  const removed = checkRemovals(old, keys, remove)
  const oldByKey = new Map(old.nodes.map((node) => [node.key, node]))

  let items: VaultItem[] | null = null
  const from = `${TRACKS_DIR}/roadmap.md`
  const resolve = (target: string) => vault.index().resolveLink(target, from)
  const linkOf = async (
    ref: NonNullable<EditedNodeInput['references']>[number],
  ): Promise<RoadmapLink> => {
    items ??= await vaultItems(vault.index())
    const item = findItem(items, ref)
    const link: RoadmapLink = { target: await linkTargetOf(item, items, resolve) }
    if (ref.note !== undefined) link.note = oneLine(ref.note)
    return link
  }

  const nodes: RoadmapNode[] = []
  for (const [index, { item, parent, kind }] of flat.entries()) {
    const key = keys[index] ?? ''
    const before = oldByKey.get(key)
    const node: RoadmapNode = {
      key,
      title: oneLine(item.title),
      kind,
      body: item.text === undefined ? (before?.body ?? '') : tidyText(item.text),
      links:
        item.references === undefined
          ? (before?.links ?? [])
          : await Promise.all(item.references.map(linkOf)),
      resources:
        item.resources === undefined
          ? (before?.resources ?? [])
          : item.resources.map((resource) => ({
              title: oneLine(resource.title),
              url: resource.url,
              ...(resource.note === undefined ? {} : { note: oneLine(resource.note) }),
            })),
    }
    if (parent !== null) node.parent = keys[parent] ?? ''
    if (before?.position !== undefined) node.position = before.position
    // A side is a topic's right under a main block.
    if (before?.side !== undefined && parent !== null && flat[parent]?.kind === 'main') {
      node.side = before.side
    }
    nodes.push(node)
  }
  const kept = new Set(keys)
  const roadmap: Roadmap = {
    description: input.description === undefined ? old.description : tidyText(input.description),
    nodes,
    edges: old.edges.filter((edge) => kept.has(edge.from) && kept.has(edge.to)),
    extraLines: old.extraLines,
  }
  return { draft: { roadmap, places: flat.map((entry) => entry.place) }, removed }
}

async function opened(vault: OpenedVault, path: VaultPath): Promise<OpenedRoadmap> {
  try {
    return await openRoadmap(vault.fs, path)
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) {
      throw new ToolStateError(
        `O roadmap ${path} sumiu desde que o índice o leu. Nada foi gravado. Chame list_roadmaps.`,
      )
    }
    throw error
  }
}

export async function updateRoadmap(
  vault: OpenedVault,
  input: UpdateRoadmapInput,
  now: Date = new Date(),
): Promise<ToolOutput> {
  const track = await findRoadmap(vault.index(), input.roadmap)
  const open = await opened(vault, track.path)
  const { note, reading } = open
  const current = joinFrontmatter(note.frontmatterRaw, note.body)
  const name = `O roadmap "${oneLine(track.title)}"`
  await checkRevision(input.revision, current, name, 'get_roadmap')
  if (reading.format !== 'roadmap' || !reading.editable) {
    throw new ToolInputError(
      `${name} ${reading.format === 'track' ? 'é uma trilha antiga (lista de itens)' : 'abre só para leitura no app'}; o servidor não o reescreve. Edite-o no app.`,
    )
  }
  if (input.blocks === undefined && input.removeBlocks !== undefined) {
    throw new ToolInputError(
      'removeBlocks só vale junto com blocks (a lista inteira dos blocos que ficam).',
    )
  }
  let category: string | null | undefined
  if (input.category === null) category = null
  else if (input.category !== undefined) {
    category = parseRoadmapCategory(input.category)
    if (category === null) {
      throw new ToolInputError(
        `A categoria "${input.category}" não serve: use um só nome (sem "/"), de letras, números, espaços e . , + # & ( ) ' -, com até 60 caracteres.`,
      )
    }
  }

  const old = reading.roadmap
  let draft: Draft = {
    roadmap: { ...old },
    places: old.nodes.map((node) => `bloco "${node.title}"`),
  }
  let removed: string[] = []
  if (input.blocks !== undefined)
    ({ draft, removed } = await rebuilt(vault, old, input, input.blocks))
  else if (input.description !== undefined) {
    draft.roadmap = { ...old, description: tidyText(input.description) }
  }
  const { roadmap } = draft

  const problems = checkRoadmap(roadmap)
  if (problems.length > 0) {
    throw new ToolInputError(
      `O roadmap não pode ser gravado assim: ${problems.slice(0, 5).join('; ')}. Nada foi gravado.`,
    )
  }
  let body: string
  try {
    body = roadmapBody(open, roadmap)
  } catch (error) {
    const message = plainError(error)
    if (message === null) throw error
    throw new ToolInputError(`O roadmap não pode ser gravado assim: ${message}.`)
  }
  // Read back before writing: what the file will say must be exactly what was asked.
  const preview = readRoadmap(body, open.options)
  if (!preview.editable || !sameRoadmap(preview.roadmap, roadmap)) {
    throw new ToolInputError(difference(draft, preview.roadmap))
  }

  const title = input.title === undefined ? undefined : oneLine(input.title)
  const edit = (text: string): string => {
    let next = text
    if (title !== undefined) {
      const titled = setFrontmatterText(next, 'title', title)
      if (!titled.ok) throw new FrontmatterUneditable()
      next = titled.text
    }
    if (category !== undefined) {
      const filed = withRoadmapCategory(next, category)
      if (!filed.ok) throw new FrontmatterUneditable()
      next = filed.text
    }
    return next
  }
  let text: string
  try {
    text = edit(roadmapFileText(open, roadmap))
  } catch (error) {
    if (!(error instanceof FrontmatterUneditable)) throw error
    throw new ToolStateError(
      `O frontmatter de ${track.path} não pode ser editado linha a linha; mude o título ou a categoria no app. Nada foi gravado.`,
    )
  }
  if (text === current) {
    return {
      text: `Nada mudou: ${name.charAt(0).toLowerCase()}${name.slice(1)} já é assim.`,
      path: track.path,
    }
  }
  if (byteLength(text) > PACKAGE_LIMITS.maxTextBytes) {
    throw new ToolInputError(
      `O roadmap passaria de ${String(PACKAGE_LIMITS.maxTextBytes)} bytes: encurte os textos ou divida em dois roadmaps.`,
    )
  }

  const item = await keepPrevious(vault, track.path, current, now)
  const saved = await saveRoadmap(vault.fs, open, roadmap, edit)
  if (saved.status !== 'saved') {
    throw new ToolStateError(
      `${name} mudou entre a leitura e a gravação (talvez no app): nada foi gravado nele. Uma cópia da versão que você leu ficou na lixeira do cofre. Chame get_roadmap de novo e refaça a mudança.`,
    )
  }
  const back = (await vault.fs.readText(track.path)).text
  const again = readRoadmap(splitFrontmatter(back).body, open.options)
  if (back !== text || again.format !== 'roadmap' || !sameRoadmap(again.roadmap, roadmap)) {
    throw new ToolStateError(
      `${name} foi gravado em ${track.path}, mas ao relê-lo o app não lê o que foi pedido. A versão anterior está na lixeira do cofre. Abra-o no app para conferir.`,
    )
  }

  const mains = roadmap.nodes.filter((node) => node.kind === 'main').length
  const lines = [`Roadmap atualizado em ${track.path}.`]
  if (title !== undefined) lines.push(`Título: ${title} (o arquivo mantém o nome).`)
  if (category !== undefined)
    lines.push(category === null ? 'Sem categoria.' : `Categoria: ${category}.`)
  lines.push(
    `${String(mains)} blocos principais, ${String(roadmap.nodes.length - mains)} tópicos e subtópicos.${removed.length === 0 ? '' : ` Saíram: ${removed.join(', ')}.`}`,
  )
  lines.push(previousVersionNote([item]))
  return { text: lines.join('\n'), path: track.path }
}

class FrontmatterUneditable extends Error {}
