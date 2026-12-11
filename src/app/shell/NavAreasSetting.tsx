import { createElement, useEffect, useRef, useState } from 'react'
import { Button } from '@/ui'
import { ReorderList } from '@/ui/ReorderList'
import { Switch } from '@/ui/Switch'
import type { NavigationEntry } from '@/vault'
import { strings } from '@/app/strings'
import {
  PINNED_DESTINATION,
  areaIcon,
  areaLabel,
  defaultNavLayout,
  isHideable,
  type AreaId,
} from './nav-model'
import { useAreasRequested, useNavLayoutEditor } from './nav-layout'
import './nav-areas.css'

const text = strings.navAreas
const GROUP_LABELS = new Map<string, string>(Object.entries(strings.nav.groups))

const keyOf = (entry: NavigationEntry) =>
  'group' in entry ? `group:${entry.group}` : `area:${entry.area}`

const nameOf = (entry: NavigationEntry) =>
  'group' in entry
    ? text.group(GROUP_LABELS.get(entry.group) ?? entry.group)
    : areaLabel(entry.area)

function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list]
  const [item] = next.splice(from, 1)
  if (item !== undefined) next.splice(to, 0, item)
  return next
}

/** What is said after a move: the area's group and place in it, or the group's place. */
function movedMessage(next: readonly NavigationEntry[], at: number): string {
  const entry = next[at]
  if (entry === undefined) return ''
  if ('group' in entry) {
    const groups = next.filter((other) => 'group' in other)
    return text.movedGroup(
      GROUP_LABELS.get(entry.group) ?? entry.group,
      groups.indexOf(entry) + 1,
      groups.length,
    )
  }
  let start = 0
  for (let index = at; index >= 0; index--) {
    if ('group' in (next[index] ?? {})) {
      start = index
      break
    }
  }
  let end = next.length
  for (let index = at + 1; index < next.length; index++) {
    if ('group' in (next[index] ?? {})) {
      end = index
      break
    }
  }
  const head = next[start]
  const group = head !== undefined && 'group' in head ? (GROUP_LABELS.get(head.group) ?? '') : ''
  return text.movedArea(areaLabel(entry.area), group, at - start, end - start - 1)
}

/** Whether a group divider at `index` has no shown area under it (it then leaves the bar). */
function emptyAfter(entries: readonly NavigationEntry[], index: number): boolean {
  for (let at = index + 1; at < entries.length; at++) {
    const entry = entries[at]
    if (entry === undefined || 'group' in entry) return true
    if (entry.hidden !== true) return false
  }
  return true
}

function AreaName({ name }: { name: AreaId }) {
  return (
    <span className="nav-areas-name">
      {createElement(areaIcon(name), { 'aria-hidden': 'true' })}
      <span>{areaLabel(name)}</span>
    </span>
  )
}

/**
 * "Áreas do app" (Configurações › Aparência): every area and group divider in one list put in order
 * by hand (the handle, ↑ ↓, the move buttons); an area belongs to the divider above it. Each area
 * has a switch "Mostrar"; Início stays first and shown. Every change is saved at once in the
 * vault's settings and shows in the bar right away. "Organizar áreas…" (a right click on the bar)
 * brings the keyboard here.
 */
export function NavAreasSetting() {
  const { layout, unreadable, arrange } = useNavLayoutEditor()
  const { requested, done } = useAreasRequested()
  const region = useRef<HTMLDivElement>(null)
  const restore = useRef<HTMLButtonElement>(null)
  const [message, setMessage] = useState('')
  const entries = layout.entries
  const pinned = entries.slice(0, 2)
  const movable = entries.slice(2)
  const isDefault = JSON.stringify(entries) === JSON.stringify(defaultNavLayout().entries)
  const firstGroup = pinned[0]

  useEffect(() => {
    if (!requested) return
    done()
    const element = region.current
    if (element === null) return
    ;(element.closest('.settings-row') ?? element).scrollIntoView({ block: 'start' })
    element.focus({ preventScroll: true })
  }, [requested, done])

  const save = (next: readonly NavigationEntry[]) => {
    arrange([...pinned, ...next])
  }

  return (
    <div
      ref={region}
      className="nav-areas"
      role="group"
      aria-label={text.label}
      tabIndex={-1}
      data-tour="settings-areas"
    >
      {unreadable ? (
        <p className="nav-areas-error" role="alert">
          {text.unreadable}
        </p>
      ) : (
        <>
          <p className="nav-areas-hint">{text.hint}</p>
          <div className="nav-areas-fixed">
            <p className="nav-areas-group">
              {firstGroup !== undefined && 'group' in firstGroup
                ? GROUP_LABELS.get(firstGroup.group)
                : null}
            </p>
            <p className="nav-areas-pinned">
              <AreaName name={PINNED_DESTINATION} />
              <span className="nav-areas-note">{text.pinned}</span>
            </p>
          </div>
          <ReorderList
            label={text.list}
            className="nav-areas-list"
            showHint={false}
            items={movable}
            itemKey={keyOf}
            itemName={nameOf}
            rowKind={(entry) => ('group' in entry ? 'group' : 'area')}
            movedMessage={(from, to) =>
              movedMessage([...pinned, ...moved(movable, from, to)], to + 2)
            }
            onMove={(from, to) => {
              save(moved(movable, from, to))
            }}
            renderItem={(entry, index) => {
              if ('group' in entry) {
                return (
                  <span className="nav-areas-divider">
                    <span className="nav-areas-group">{GROUP_LABELS.get(entry.group)}</span>
                    {emptyAfter(movable, index) ? (
                      <span className="nav-areas-note">{text.emptyGroup}</span>
                    ) : null}
                  </span>
                )
              }
              const name = entry.area
              return (
                <span className="nav-areas-area" data-hidden={entry.hidden === true || undefined}>
                  <AreaName name={name} />
                  {isHideable(name) ? (
                    <Switch
                      checked={entry.hidden !== true}
                      label={
                        <span className="ui-visually-hidden">{text.show(areaLabel(name))}</span>
                      }
                      onCheckedChange={(shown) => {
                        save(
                          movable.map((other, at) =>
                            at === index
                              ? shown
                                ? { area: name }
                                : { area: name, hidden: true }
                              : other,
                          ),
                        )
                      }}
                    />
                  ) : null}
                </span>
              )
            }}
          />
        </>
      )}
      <p className="nav-areas-foot">
        <Button
          ref={restore}
          variant="ghost"
          disabled={unreadable || isDefault}
          onClick={() => {
            arrange(defaultNavLayout().entries)
            setMessage(text.restored)
            // The button goes quiet once all is back: the keyboard stays in the section.
            region.current?.focus({ preventScroll: true })
          }}
        >
          {text.restore}
        </Button>
      </p>
      <p className="ui-visually-hidden" aria-live="polite">
        {message}
      </p>
    </div>
  )
}
