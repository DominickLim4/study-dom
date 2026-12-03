import { ExternalLink, Trash2, X } from 'lucide-react'
import {
  useId,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from 'react'
import { Button, IconButton } from '@/ui'
import { MarkdownBlocks } from '@/ui/MarkdownBlocks'
import {
  roadmapEdges,
  type IndexedRoadmapNode,
  type IndexedTrackItem,
  type Roadmap,
  type RoadmapEdgeStyle,
  type RoadmapLink,
  type RoadmapMark,
  type RoadmapNode,
  type RoadmapNodeStatus,
  type RoadmapResource,
  type RoadmapSide,
  type VaultIndex,
} from '@/vault'
import { itemSituation, itemTarget, linkItems, sameLinks, type ItemTarget } from './data'
import { linkKey, type Candidate } from './picker'
import type { AddKind } from './roadmap-canvas'
import { canMoveUnder, lineBetween } from './roadmap-edit'
import { ItemPicker } from './roadmap-picker'
import { roadmapStrings as text } from './roadmap-strings'

// The side panel of a block (a sheet on a phone): what it is about, what to study, outside links
// and the marks, when reading; its fields, links and place in the tree, when editing.

/** True for an address the app opens (in a new tab): http and https only. */
export function opensOutside(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function withModifier(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey
}

/** Why the marks cannot be set: none, no id, or a block not saved yet. */
export type MarkBlock = null | 'no-id' | 'unsaved'

/** The name shown for a link the index does not know. */
function linkName(link: RoadmapLink): string {
  if (link.alias !== undefined) return link.alias
  return link.heading === undefined ? link.target : `${link.target} › ${link.heading}`
}

/** The linkKeys of a block's links, as far as the index resolved them. */
function linkedKeys(items: readonly (IndexedTrackItem | undefined)[]): Set<string> {
  return new Set(
    items.flatMap((item) =>
      item === undefined || item.path === null ? [] : [linkKey(item.path, item.heading)],
    ),
  )
}

/** The kind, the situation and, for a course or its section, the lessons done. */
function itemMeta(item: IndexedTrackItem): string {
  const kind = item.kind === 'course' && item.heading !== undefined ? 'module' : item.kind
  const situation = itemSituation(item)
  return [
    text.kind[kind],
    situation === null ? null : text.situation(kind, situation),
    item.lessons === undefined || item.lessons.total === 0
      ? null
      : text.lessons(item.lessons.done, item.lessons.total),
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Linking things to a block while reading: what it needs, or why it cannot. */
export type RefsControl =
  | { can: 'no' }
  /** An old track: its blocks are its items; linking more goes through the editor. */
  | { can: 'old' }
  | {
      can: 'yes'
      index: VaultIndex | null
      path: string
      /** A change being written. */
      busy: boolean
      onLinks: (links: RoadmapLink[], change: { added?: Candidate; removed?: string }) => void
      searchRef: Ref<HTMLInputElement>
    }

interface Shared {
  node: RoadmapNode
  onClose: () => void
}

export interface ViewPanelProps extends Shared {
  status: RoadmapNodeStatus
  /** The block's mark by hand, as far as this page knows it. */
  mark: RoadmapMark | null
  info: IndexedRoadmapNode | undefined
  /** An old track's block, which its item makes done (the 'Feito' mark does not apply). */
  byItems: boolean
  /** The block's items, from the index (see blockItems). */
  items: IndexedTrackItem[]
  /** Every item of the track, for links the block's items do not show yet. */
  allItems: IndexedTrackItem[]
  refs: RefsControl
  marks: MarkBlock
  /** The mark being recorded, if any (undefined: none). */
  busy: RoadmapMark | null | undefined
  onMark: (status: RoadmapMark | null) => void
  onOpenItem: (target: ItemTarget, beside: boolean) => void
  /** Records a plain note of the block as studied. */
  onStudied: (item: IndexedTrackItem) => void
}

function PanelFrame({
  title,
  onClose,
  children,
  editing,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  editing: boolean
}) {
  const heading = useId()
  return (
    <aside
      className="rm-panel"
      aria-labelledby={heading}
      data-editing={editing || undefined}
      data-panel-in="side"
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault()
          onClose()
        }
      }}
    >
      <header className="rm-panel-head">
        <h2 id={heading} className="rm-panel-title">
          {title}
        </h2>
        <IconButton label={text.close} icon={<X />} onClick={onClose} />
      </header>
      <div className="rm-panel-body">{children}</div>
    </aside>
  )
}

export function ViewPanel({
  node,
  status,
  mark,
  info,
  byItems,
  items,
  allItems,
  refs,
  marks,
  busy,
  onMark,
  onOpenItem,
  onStudied,
  onClose,
}: ViewPanelProps) {
  const word = status === null ? text.status.none : text.status[status]
  const markButton = (
    value: RoadmapMark | null,
    label: string,
    pressed: boolean,
    disabled = false,
  ) => (
    <Button
      size="sm"
      className="rm-mark-button"
      aria-pressed={value === null ? undefined : pressed}
      disabled={disabled || marks !== null}
      busy={busy === value}
      onClick={() => {
        onMark(value)
      }}
    >
      {label}
    </Button>
  )
  const resources = node.resources
  const found = linkItems(node.links, items, allItems)
  const linked = linkedKeys(found)
  return (
    <PanelFrame
      title={node.title.trim() === '' ? '—' : node.title}
      onClose={onClose}
      editing={false}
    >
      <p className="rm-panel-status" data-status={status ?? undefined}>
        <span className="rm-dot" aria-hidden="true" />
        {word}
        {byItems && info !== undefined ? ` · ${String(info.done)} de ${String(info.total)}` : ''}
      </p>
      <section className="rm-section" aria-label={text.marks}>
        <div className="rm-marks" role="group" aria-label={text.marks}>
          {markButton('done', text.markDone, mark === 'done' && !byItems, byItems)}
          {markButton('doing', text.markDoing, mark === 'doing')}
          {markButton('skip', text.markSkip, mark === 'skip')}
          {markButton(null, text.markClear, false, mark === null)}
        </div>
        {marks === 'no-id' ? (
          <p className="rm-quiet">{text.noId}</p>
        ) : marks === 'unsaved' ? (
          <p className="rm-quiet">{text.unsavedBlock}</p>
        ) : byItems ? (
          <p className="rm-quiet">{text.doneByItem}</p>
        ) : null}
      </section>
      <section className="rm-section">
        <h3 className="rm-section-title">{text.body}</h3>
        <MarkdownBlocks text={node.body} empty={<p className="rm-quiet">{text.noBody}</p>} />
      </section>
      {node.links.length > 0 || refs.can === 'yes' ? (
        <section className="rm-section rm-refs">
          <h3 className="rm-section-title">{text.refs}</h3>
          {node.links.length === 0 ? (
            <p className="rm-quiet">
              {text.noRefs} {text.refsHint}
            </p>
          ) : (
            <ul className="rm-items">
              {node.links.map((link, at) => {
                const item = found[at]
                const target = item === undefined ? null : itemTarget(item)
                const name = item?.title ?? linkName(link)
                return (
                  <li
                    key={`${link.target}#${link.heading ?? ''}:${String(at)}`}
                    className="rm-item rm-ref"
                    data-status={item?.status}
                  >
                    {target === null ? (
                      <span className="rm-item-title">{name}</span>
                    ) : (
                      <a
                        className="rm-item-title"
                        href="#"
                        onClick={(event) => {
                          event.preventDefault()
                          onOpenItem(target, withModifier(event))
                        }}
                      >
                        {name}
                      </a>
                    )}
                    {refs.can === 'yes' ? (
                      <IconButton
                        className="rm-ref-remove"
                        label={text.refRemove(name)}
                        icon={<X />}
                        disabled={refs.busy}
                        onClick={() => {
                          refs.onLinks(
                            node.links.filter((_, index) => index !== at),
                            { removed: name },
                          )
                        }}
                      />
                    ) : null}
                    {item === undefined ? null : <span className="rm-quiet">{itemMeta(item)}</span>}
                    {item?.kind === 'note' && item.status === 'open' && item.id !== undefined ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="rm-item-action"
                        onClick={() => {
                          onStudied(item)
                        }}
                      >
                        {text.markStudied}
                      </Button>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}
          {refs.can === 'yes' ? (
            <ItemPicker
              index={refs.index}
              from={refs.path}
              linked={linked}
              quiet
              busy={refs.busy}
              label={text.refSearch}
              placeholder={text.refSearchHint}
              shortcut="/"
              inputRef={refs.searchRef}
              onPick={(link, candidate) => {
                if (node.links.some((other) => sameLinks(other, link))) return
                refs.onLinks([...node.links, link], { added: candidate })
              }}
            />
          ) : refs.can === 'old' ? (
            <p className="rm-quiet">{text.refsOld}</p>
          ) : null}
        </section>
      ) : null}
      {resources.length > 0 ? (
        <section className="rm-section">
          <h3 className="rm-section-title">{text.resources}</h3>
          <ul className="rm-items">
            {resources.map((resource, index) => (
              <li key={`${resource.url}:${String(index)}`} className="rm-item">
                {opensOutside(resource.url) ? (
                  <a
                    className="rm-item-title"
                    href={resource.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={text.resourceHint}
                  >
                    {resource.title || resource.url}
                    <ExternalLink className="rm-outside" aria-hidden="true" />
                  </a>
                ) : (
                  <span className="rm-item-title">
                    {resource.title || resource.url}{' '}
                    <span className="rm-quiet">({text.notOpened})</span>
                  </span>
                )}
                {resource.note === undefined ? null : (
                  <span className="rm-quiet">{resource.note}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </PanelFrame>
  )
}

export interface EditPanelProps extends Shared {
  roadmap: Roadmap
  items: IndexedTrackItem[]
  allItems: IndexedTrackItem[]
  index: VaultIndex | null
  path: string
  onRename: (title: string) => void
  onBody: (body: string) => void
  onSide: (side: RoadmapSide | null) => void
  onLinks: (links: RoadmapLink[]) => void
  onResources: (resources: RoadmapResource[]) => void
  onMoveUnder: (parent: string | null) => void
  onLine: (to: string, style: RoadmapEdgeStyle) => void
  onLineRemove: (to: string) => void
  onAdd: (kind: AddKind) => void
  onDelete: () => void
}

export function EditPanel(props: EditPanelProps) {
  const { node, roadmap, items } = props
  const ids = { title: useId(), body: useId(), place: useId(), side: useId(), line: useId() }
  const [title, setTitle] = useState(node.title)
  const [body, setBody] = useState(node.body)
  const [seen, setSeen] = useState({ title: node.title, body: node.body, key: node.key })
  // Undo, or another block: the fields follow the roadmap.
  if (seen.key !== node.key || seen.title !== node.title || seen.body !== node.body) {
    setSeen({ title: node.title, body: node.body, key: node.key })
    setTitle(node.title)
    setBody(node.body)
  }
  const [lineTo, setLineTo] = useState('')
  const [resource, setResource] = useState({ title: '', url: '', tried: false })
  const byKey = new Map(roadmap.nodes.map((other) => [other.key, other]))
  const parent = node.parent === undefined ? undefined : byKey.get(node.parent)
  const places = roadmap.nodes.filter(
    (other) => other.key !== node.key && canMoveUnder(roadmap, node.key, other.key),
  )
  const drawn = roadmapEdges(roadmap).filter(
    (edge) => !edge.implied && (edge.from === node.key || edge.to === node.key),
  )
  const linkable = roadmap.nodes.filter(
    (other) => other.key !== node.key && lineBetween(roadmap, node.key, other.key) === null,
  )
  const titleOf = (key: string) => byKey.get(key)?.title ?? key
  const found = linkItems(node.links, items, props.allItems)
  const linked = linkedKeys(found)
  const urlOk = opensOutside(resource.url.trim())

  const commitTitle = () => {
    if (title !== node.title) props.onRename(title)
  }
  const commitBody = () => {
    if (body !== node.body) props.onBody(body)
  }

  return (
    <PanelFrame title={node.title.trim() === '' ? '—' : node.title} onClose={props.onClose} editing>
      <div className="rm-field">
        <label className="rm-label" htmlFor={ids.title}>
          {text.blockTitle}
        </label>
        <input
          id={ids.title}
          className="ui-input"
          value={title}
          maxLength={200}
          onChange={(event) => {
            setTitle(event.target.value)
          }}
          onBlur={commitTitle}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              commitTitle()
            }
          }}
        />
      </div>
      <div className="rm-field">
        <label className="rm-label" htmlFor={ids.body}>
          {text.blockBody}
        </label>
        <textarea
          id={ids.body}
          className="ui-input"
          rows={4}
          value={body}
          aria-describedby={`${ids.body}-hint`}
          onChange={(event) => {
            setBody(event.target.value)
          }}
          onBlur={commitBody}
        />
        <p id={`${ids.body}-hint`} className="rm-quiet">
          {text.blockBodyHint}
        </p>
      </div>
      <div className="rm-field-row">
        <div className="rm-field">
          <label className="rm-label" htmlFor={ids.place}>
            {text.place}
          </label>
          <select
            id={ids.place}
            className="ui-input"
            value={node.parent ?? ''}
            onChange={(event) => {
              props.onMoveUnder(event.target.value === '' ? null : event.target.value)
            }}
          >
            <option value="">{text.placeSpine}</option>
            {places.map((other) => (
              <option key={other.key} value={other.key}>
                {text.placeUnder(other.title)}
              </option>
            ))}
          </select>
        </div>
        {node.kind === 'topic' && parent?.kind === 'main' ? (
          <div className="rm-field">
            <label className="rm-label" htmlFor={ids.side}>
              {text.side}
            </label>
            <select
              id={ids.side}
              className="ui-input"
              value={node.side ?? ''}
              onChange={(event) => {
                const value = event.target.value
                props.onSide(value === 'left' || value === 'right' ? value : null)
              }}
            >
              <option value="">{text.sideAuto}</option>
              <option value="left">{text.sideLeft}</option>
              <option value="right">{text.sideRight}</option>
            </select>
          </div>
        ) : null}
      </div>
      <div className="rm-adds" role="group" aria-label={text.newBlock}>
        {node.kind === 'main' ? (
          <>
            <Button
              size="sm"
              onClick={() => {
                props.onAdd('left')
              }}
            >
              {text.addLeft}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                props.onAdd('right')
              }}
            >
              {text.addRight}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                props.onAdd('below')
              }}
            >
              {text.addBelow}
            </Button>
          </>
        ) : (
          <>
            <Button
              size="sm"
              onClick={() => {
                props.onAdd('child')
              }}
            >
              {text.addChild}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                props.onAdd('sibling')
              }}
            >
              {text.addSibling}
            </Button>
          </>
        )}
      </div>

      <section className="rm-section">
        <h3 className="rm-section-title">{text.itemsEdit}</h3>
        {node.links.length === 0 ? (
          <p className="rm-quiet">{text.noItems}</p>
        ) : (
          <ul className="rm-items">
            {node.links.map((link, at) => {
              const name = found[at]?.title ?? linkName(link)
              return (
                <li key={`${link.target}:${String(at)}`} className="rm-item rm-item-edit">
                  <span className="rm-item-title">{name}</span>
                  <IconButton
                    label={text.removeItem(name)}
                    icon={<X />}
                    onClick={() => {
                      props.onLinks(node.links.filter((_, index) => index !== at))
                    }}
                  />
                </li>
              )
            })}
          </ul>
        )}
        <ItemPicker
          index={props.index}
          from={props.path}
          linked={linked}
          onPick={(link) => {
            if (node.links.some((other) => sameLinks(other, link))) return
            props.onLinks([...node.links, link])
          }}
        />
      </section>

      <section className="rm-section">
        <h3 className="rm-section-title">{text.resourcesEdit}</h3>
        {node.resources.length === 0 ? (
          <p className="rm-quiet">{text.noResources}</p>
        ) : (
          <ul className="rm-items">
            {node.resources.map((item, at) => (
              <li key={`${item.url}:${String(at)}`} className="rm-item rm-item-edit">
                <span className="rm-item-title">{item.title || item.url}</span>
                <IconButton
                  label={text.removeResource(item.title || item.url)}
                  icon={<X />}
                  onClick={() => {
                    props.onResources(node.resources.filter((_, index) => index !== at))
                  }}
                />
              </li>
            ))}
          </ul>
        )}
        <form
          className="rm-resource-form"
          onSubmit={(event) => {
            event.preventDefault()
            if (!urlOk) {
              setResource((previous) => ({ ...previous, tried: true }))
              return
            }
            const url = resource.url.trim()
            props.onResources([...node.resources, { title: resource.title.trim() || url, url }])
            setResource({ title: '', url: '', tried: false })
          }}
        >
          <input
            className="ui-input"
            aria-label={text.resourceTitle}
            placeholder={text.resourceTitle}
            value={resource.title}
            onChange={(event) => {
              setResource((previous) => ({ ...previous, title: event.target.value }))
            }}
          />
          <input
            className="ui-input"
            type="url"
            aria-label={text.resourceUrl}
            placeholder={text.resourceUrl}
            value={resource.url}
            aria-invalid={resource.tried && !urlOk ? true : undefined}
            onChange={(event) => {
              setResource((previous) => ({ ...previous, url: event.target.value }))
            }}
          />
          <Button size="sm" type="submit">
            {text.resourceAdd}
          </Button>
          {resource.tried && !urlOk ? (
            <p className="rm-error" role="alert">
              {text.resourceBad}
            </p>
          ) : null}
        </form>
      </section>

      <section className="rm-section">
        <h3 className="rm-section-title">{text.linksTitle}</h3>
        {drawn.length === 0 ? (
          <p className="rm-quiet">{text.noLinks}</p>
        ) : (
          <ul className="rm-items">
            {drawn.map((edge) => {
              const other = edge.from === node.key ? edge.to : edge.from
              return (
                <li key={`${edge.from}\n${edge.to}`} className="rm-item rm-item-edit">
                  <span className="rm-item-title">{text.lineWith(titleOf(other))}</span>
                  <select
                    className="ui-input rm-line-style"
                    aria-label={`${text.lineStyle}: ${titleOf(other)}`}
                    value={edge.style}
                    onChange={(event) => {
                      props.onLine(other, event.target.value === 'solid' ? 'solid' : 'dotted')
                    }}
                  >
                    <option value="solid">{text.solid}</option>
                    <option value="dotted">{text.dotted}</option>
                  </select>
                  <IconButton
                    label={`${text.removeLine}: ${titleOf(other)}`}
                    icon={<X />}
                    onClick={() => {
                      props.onLineRemove(other)
                    }}
                  />
                </li>
              )
            })}
          </ul>
        )}
        {linkable.length === 0 ? null : (
          <div className="rm-line-form">
            <label className="rm-label" htmlFor={ids.line}>
              {text.linkTo}
            </label>
            <div className="rm-line-form-row">
              <select
                id={ids.line}
                className="ui-input"
                value={lineTo}
                onChange={(event) => {
                  setLineTo(event.target.value)
                }}
              >
                <option value="">{text.linkPick}</option>
                {linkable.map((other) => (
                  <option key={other.key} value={other.key}>
                    {other.title.trim() === '' ? other.key : other.title}
                  </option>
                ))}
              </select>
              <Button
                size="sm"
                disabled={lineTo === ''}
                onClick={() => {
                  if (lineTo === '') return
                  const other = byKey.get(lineTo)
                  props.onLine(
                    lineTo,
                    other?.kind === 'main' && node.kind === 'main' ? 'solid' : 'dotted',
                  )
                  setLineTo('')
                }}
              >
                {text.linkAdd}
              </Button>
            </div>
          </div>
        )}
      </section>

      <div className="rm-panel-foot">
        <Button variant="danger" size="sm" icon={<Trash2 />} onClick={props.onDelete}>
          {text.delete}
        </Button>
      </div>
    </PanelFrame>
  )
}
