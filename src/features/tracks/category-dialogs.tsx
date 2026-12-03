import { useId, useMemo, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { useOpenVault } from '@/session'
import { Button, ConfirmDialog, Dialog, DialogContent } from '@/ui'
import { Field } from '@/ui/Guide'
import {
  groupByRoadmapCategory,
  isRoadmapCategoryError,
  parseRoadmapCategory,
  removeRoadmapCategory,
  renameRoadmapCategory,
  roadmapCategoryKey,
  writeRoadmapCategory,
  type IndexedTrack,
  type RoadmapCategoryFailure,
  type RoadmapCategoryList,
} from '@/vault'
import { useCategoryList } from './categories'
import { categoryStrings as text } from './category-strings'
import { useTracksData } from './data'

// The dialogs of the roadmaps' categories: naming one (new or rename), removing one, and moving a
// roadmap into one. Each writes only what it says: the settings list, and the `category` line of
// the roadmaps concerned (against the version read; never over one changed elsewhere).

export type Announce = (message: string, tone: 'positive' | 'negative') => void

/** What a failure to change a category says, in words. */
function failureText(error: unknown): string {
  if (isRoadmapCategoryError(error, 'unreadable')) return text.unreadable
  if (isRoadmapCategoryError(error, 'duplicate')) return text.duplicate
  if (isRoadmapCategoryError(error, 'invalid')) return text.invalid
  return text.failed
}

/** Says what a rename or a removal did, naming the roadmaps it could not change. */
function report(
  done: string,
  failed: readonly RoadmapCategoryFailure[],
  tracks: readonly { path: VaultPath; title: string }[],
  announce: Announce,
) {
  if (failed.length === 0) {
    announce(done, 'positive')
    return
  }
  const titles = failed
    .map((failure) => tracks.find((track) => track.path === failure.path)?.title ?? failure.path)
    .map((title) => `“${title}”`)
    .join(', ')
  announce(`${done} ${text.failedSome(failed.length, titles)}`, 'negative')
}

/** The error of a typed name, or null when it can be used; `taken` holds the other names. */
function nameError(value: string, taken: readonly string[], own?: string): string | null {
  const name = parseRoadmapCategory(value)
  if (name === null) return text.invalid
  const key = roadmapCategoryKey(name)
  if (own !== undefined && roadmapCategoryKey(own) === key) return null
  return taken.some((other) => roadmapCategoryKey(other) === key) ? text.duplicate : null
}

export interface CategoryNameDialogProps {
  onClose: () => void
  /** Every category shown, to refuse a repeated name. */
  names: readonly string[]
  /** Renaming this category (with the roadmaps in it); absent: a new one. */
  renaming?: { name: string; tracks: readonly IndexedTrack[] }
  announce: Announce
}

/** "Nova categoria…" and "Renomear…": one field. Mount it to open it. */
export function CategoryNameDialog({
  onClose,
  names,
  renaming,
  announce,
}: CategoryNameDialogProps) {
  const vault = useOpenVault()
  const { change, show } = useCategoryList()
  const [value, setValue] = useState(renaming?.name ?? '')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const error = nameError(value, names, renaming?.name)

  const save = () => {
    setTried(true)
    const name = parseRoadmapCategory(value)
    if (error !== null || name === null || busy) return
    setBusy(true)
    setFailure(null)
    const run: Promise<() => void> =
      renaming === undefined
        ? change({ op: 'add', name }).then(() => () => {
            announce(text.created(name), 'positive')
          })
        : renameRoadmapCategory(
            vault.fs,
            renaming.tracks.map((track) => track.path),
            renaming.name,
            name,
          ).then(({ list, failed }) => () => {
            show(list)
            report(text.renamed(name), failed, renaming.tracks, announce)
          })
    run.then(
      (done) => {
        setBusy(false)
        onClose()
        done()
      },
      (reason: unknown) => {
        setBusy(false)
        setFailure(failureText(reason))
      },
    )
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent
        title={renaming === undefined ? text.newTitle : text.renameTitle(renaming.name)}
        description={renaming === undefined ? text.newText : text.renameText}
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              {text.cancel}
            </Button>
            <Button variant="primary" busy={busy} onClick={save}>
              {renaming === undefined ? text.create : text.save}
            </Button>
          </>
        }
      >
        <form
          className="rml-dialog-form"
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <Field label={text.field} hint={text.hint} error={tried ? (error ?? failure) : failure}>
            {(control) => (
              <input
                {...control}
                className="ui-input"
                value={value}
                maxLength={120}
                autoComplete="off"
                onChange={(event) => {
                  setValue(event.target.value)
                  setFailure(null)
                }}
              />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export interface RemoveCategoryDialogProps {
  onClose: () => void
  name: string
  tracks: readonly IndexedTrack[]
  announce: Announce
}

/** "Apagar categoria…": the roadmaps in it go to "Sem categoria", after saying so. */
export function RemoveCategoryDialog({
  onClose,
  name,
  tracks,
  announce,
}: RemoveCategoryDialogProps) {
  const vault = useOpenVault()
  const { show } = useCategoryList()
  const [busy, setBusy] = useState(false)
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={text.removeTitle(name)}
      description={text.removeBody(tracks.length)}
      confirmLabel={text.removeConfirm}
      busy={busy}
      onConfirm={() => {
        setBusy(true)
        removeRoadmapCategory(
          vault.fs,
          tracks.map((track) => track.path),
          name,
        ).then(
          ({ list, failed }) => {
            show(list)
            setBusy(false)
            onClose()
            report(text.removed(name), failed, tracks, announce)
          },
          (reason: unknown) => {
            setBusy(false)
            onClose()
            announce(failureText(reason), 'negative')
          },
        )
      }}
    />
  )
}

const NEW = '\u0000new'
const NONE = '\u0000none'

export interface MoveToCategoryDialogProps {
  onClose: () => void
  track: Pick<IndexedTrack, 'path' | 'title' | 'category'>
  /** Every category shown, in order; absent: read here (the roadmap's own screen). */
  names?: readonly string[]
  announce: Announce
}

/** Every category the list shows, in its order: the listed ones, then those only roadmaps use. */
function useShownNames(given: readonly string[] | undefined): readonly string[] {
  const { state } = useCategoryList()
  const { data } = useTracksData()
  return useMemo(() => {
    if (given !== undefined) return given
    const listed = state.status === 'ready' ? state.names : []
    const tracks = data.status === 'ready' ? data.tracks : []
    return groupByRoadmapCategory(tracks, (track) => track.category, listed).sections.map(
      (section) => section.name,
    )
  }, [data, given, state])
}

/**
 * "Mover para categoria…": the categories, "Sem categoria", or a new one typed here. Writes the
 * roadmap's `category` line only if it is still in the category shown; a new category is added to
 * the list after the others.
 */
export function MoveToCategoryDialog({
  onClose,
  track,
  names: given,
  announce,
}: MoveToCategoryDialogProps) {
  const vault = useOpenVault()
  const { state, change } = useCategoryList()
  const names = useShownNames(given)
  const id = useId()
  const current = track.category
  const [choice, setChoice] = useState<string>(() =>
    current === undefined
      ? NONE
      : (names.find((name) => roadmapCategoryKey(name) === roadmapCategoryKey(current)) ?? NONE),
  )
  const [typed, setTyped] = useState('')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const typedError = choice === NEW ? nameError(typed, [], undefined) : null
  const listed: readonly string[] = state.status === 'ready' ? state.names : []

  const save = () => {
    setTried(true)
    if (typedError !== null || busy) return
    let target: string | null
    if (choice === NONE) target = null
    else if (choice === NEW) {
      const name = parseRoadmapCategory(typed) ?? ''
      // A name typed that is already a category goes to that one, as it is spelled.
      target = names.find((other) => roadmapCategoryKey(other) === roadmapCategoryKey(name)) ?? name
    } else target = choice
    setBusy(true)
    const write = async (): Promise<string | null> => {
      const result = await writeRoadmapCategory(vault.fs, track.path, target, {
        expect: current ?? null,
      })
      if (!result.ok) {
        return result.reason === 'refused'
          ? text.refused
          : result.reason === 'not-found'
            ? text.notFound
            : text.changed
      }
      const key = target === null ? null : roadmapCategoryKey(target)
      if (target !== null && !listed.some((name) => roadmapCategoryKey(name) === key)) {
        // Listed so it keeps its place; a name listed meanwhile elsewhere is already there.
        await change({ op: 'add', name: target }).catch(
          (reason: unknown): RoadmapCategoryList | null => {
            if (isRoadmapCategoryError(reason, 'duplicate')) return null
            throw reason
          },
        )
      }
      return null
    }
    write().then(
      (problem) => {
        setBusy(false)
        onClose()
        if (problem === null) announce(text.moved(track.title, target), 'positive')
        else announce(problem, 'negative')
      },
      (reason: unknown) => {
        setBusy(false)
        onClose()
        announce(failureText(reason), 'negative')
      },
    )
  }

  const options = [
    ...names.map((name) => ({ value: name, label: name })),
    { value: NONE, label: text.none },
  ]
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent
        title={text.moveTitle(track.title)}
        description={text.moveText}
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              {text.cancel}
            </Button>
            <Button variant="primary" busy={busy} onClick={save}>
              {text.move}
            </Button>
          </>
        }
      >
        <form
          className="rml-dialog-form"
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <fieldset className="rml-choices">
            <legend className="ui-field-label">{text.choices}</legend>
            {[...options, { value: NEW, label: text.newChoice }].map((option) => (
              <label key={option.value} className="rml-choice">
                <input
                  type="radio"
                  name={`${id}-category`}
                  checked={choice === option.value}
                  onChange={() => {
                    setChoice(option.value)
                  }}
                />
                <span>{option.label}</span>
              </label>
            ))}
          </fieldset>
          {choice === NEW ? (
            <Field label={text.newName} hint={text.hint} error={tried ? typedError : null}>
              {(control) => (
                <input
                  {...control}
                  className="ui-input"
                  value={typed}
                  maxLength={120}
                  autoComplete="off"
                  // The field appears because the person chose to type a name.
                  autoFocus
                  onChange={(event) => {
                    setTyped(event.target.value)
                  }}
                />
              )}
            </Field>
          ) : null}
        </form>
      </DialogContent>
    </Dialog>
  )
}
