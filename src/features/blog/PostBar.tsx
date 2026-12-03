import { Eye, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { VaultPath } from '@/platform/types'
import { SegmentedControl } from '@/ui'
import { isCalendarDate, type FrontmatterValue } from '@/vault'
import { BLOG_LIMITS, cleanLabels, labelCounts, labelKey, postFields } from '@/vault/lazy'
import { useBlogData } from './data'
import { blogStrings } from './strings'
import './blog-app.css'

const text = blogStrings.bar

export interface PostBarProps {
  path: VaultPath
  placement: 'top' | 'end'
  frontmatter: string | null
  setFrontmatter: (key: string, value: FrontmatterValue | null) => boolean
  postHref: (path: VaultPath) => string
  openPost: (path: VaultPath, beside: boolean) => void
  /** True once for a post just created: its title takes the keyboard. */
  takeTitleFocus: (path: VaultPath) => boolean
}

type Status = 'draft' | 'published'

/**
 * Above a post's text in the notes editor: its title, date, labels and whether it is on the blog.
 * Each change is an edit of the note's frontmatter, saved with the note like typing.
 */
export function PostBar(props: PostBarProps) {
  if (props.placement !== 'top') return null
  return <Bar {...props} />
}

function Bar({
  path,
  frontmatter,
  setFrontmatter,
  postHref,
  openPost,
  takeTitleFocus,
}: PostBarProps) {
  const id = useId()
  const fields = useMemo(() => postFields(frontmatter), [frontmatter])
  const data = useBlogData()
  const known = useMemo(
    () =>
      data.status === 'ready' ? labelCounts(data.value.blog.posts).map((label) => label.label) : [],
    [data],
  )
  const [title, setTitle] = useState(fields?.title ?? '')
  const [titleError, setTitleError] = useState(false)
  const [refused, setRefused] = useState(false)
  const [draftLabel, setDraftLabel] = useState('')
  const [labelError, setLabelError] = useState<string | null>(null)
  const titleRef = useRef<HTMLInputElement>(null)

  // What the file says, when it changes under the field (another tab, a reload), unless the
  // field is being typed in.
  const written = fields?.title ?? ''
  const [seen, setSeen] = useState(written)
  const [typing, setTyping] = useState(false)
  if (written !== seen) {
    setSeen(written)
    if (!typing) setTitle(written)
  }

  useEffect(() => {
    if (takeTitleFocus(path)) {
      titleRef.current?.focus()
      titleRef.current?.select()
    }
  }, [path, takeTitleFocus])

  if (fields === null) return null
  const labels = fields.labels
  const status: Status = fields.draft ? 'draft' : 'published'

  const set = (key: string, value: FrontmatterValue | null) => {
    const ok = setFrontmatter(key, value)
    setRefused(!ok)
    return ok
  }

  const addLabel = (raw: string) => {
    const [label] = cleanLabels([raw])
    if (label === undefined) return
    if (labels.some((existing) => labelKey(existing) === labelKey(label))) {
      setDraftLabel('')
      return
    }
    if (labels.length >= BLOG_LIMITS.labels) {
      setLabelError(text.tooManyLabels)
      return
    }
    // The spelling the blog already uses, when the label exists.
    const spelled = known.find((existing) => labelKey(existing) === labelKey(label)) ?? label
    if (set('labels', [...labels, spelled])) {
      setDraftLabel('')
      setLabelError(null)
    }
  }

  const onLabelKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault()
      addLabel(draftLabel)
    } else if (event.key === 'Backspace' && draftLabel === '' && labels.length > 0) {
      set('labels', labels.slice(0, -1))
    }
  }

  const suggestions = known.filter(
    (label) => !labels.some((existing) => labelKey(existing) === labelKey(label)),
  )

  return (
    <section className="bl-bar" aria-label={text.label}>
      <div className="bl-bar-row">
        <div className="ui-field bl-bar-title">
          <label htmlFor={`${id}-title`} className="ui-field-label">
            {text.title}
          </label>
          <input
            ref={titleRef}
            id={`${id}-title`}
            className="ui-input"
            value={title}
            placeholder={text.titlePlaceholder}
            maxLength={BLOG_LIMITS.title}
            aria-invalid={titleError || undefined}
            aria-describedby={titleError ? `${id}-title-error` : undefined}
            onChange={(event) => {
              const next = event.target.value
              setTitle(next)
              if (next.trim() === '') {
                setTitleError(true)
                return
              }
              setTitleError(false)
              set('title', next.trim())
            }}
            onFocus={() => {
              setTyping(true)
            }}
            onBlur={() => {
              setTyping(false)
              if (title.trim() === '') {
                setTitle(written)
                setTitleError(false)
              }
            }}
          />
          {titleError ? (
            <p id={`${id}-title-error`} className="ui-field-error" role="alert">
              {text.titleMissing}
            </p>
          ) : null}
        </div>
        <div className="ui-field bl-bar-date">
          <label htmlFor={`${id}-date`} className="ui-field-label">
            {text.date}
          </label>
          <input
            id={`${id}-date`}
            type="date"
            className="ui-input"
            value={fields.date ?? ''}
            onChange={(event) => {
              if (isCalendarDate(event.target.value)) set('date', event.target.value)
            }}
          />
        </div>
        <div className="ui-field bl-bar-status">
          <span className="ui-field-label" id={`${id}-status`}>
            {text.status}
          </span>
          <SegmentedControl<Status>
            label={text.status}
            value={status}
            options={[
              { value: 'draft', label: text.draft },
              { value: 'published', label: text.published },
            ]}
            onValueChange={(next) => {
              set('draft', next === 'draft')
            }}
          />
        </div>
        <a
          className="bl-bar-view"
          href={postHref(path)}
          onClick={(event) => {
            if (event.button !== 0) return
            event.preventDefault()
            openPost(path, event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          }}
        >
          <Eye aria-hidden="true" />
          {text.view}
        </a>
      </div>
      <div className="ui-field bl-bar-labels">
        <label htmlFor={`${id}-labels`} className="ui-field-label">
          {text.labels}
        </label>
        <div className="bl-chips">
          <ul className="bl-chip-list" aria-label={text.labels}>
            {labels.map((label) => (
              <li key={label} className="bl-chip">
                <span>{label}</span>
                <button
                  type="button"
                  className="bl-chip-remove"
                  aria-label={text.removeLabel(label)}
                  title={text.removeLabel(label)}
                  onClick={() => {
                    set(
                      'labels',
                      labels.filter((existing) => existing !== label),
                    )
                  }}
                >
                  <X aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <input
            id={`${id}-labels`}
            className="ui-input bl-chip-input"
            value={draftLabel}
            list={`${id}-known`}
            placeholder={text.labelsPlaceholder}
            maxLength={BLOG_LIMITS.label}
            autoComplete="off"
            aria-describedby={`${id}-labels-hint`}
            onChange={(event) => {
              const next = event.target.value
              // A suggestion picked from the list arrives whole, not typed: it is added at once.
              const typed = (event.nativeEvent as Partial<InputEvent>).inputType
              const picked = typed === undefined || typed === 'insertReplacementText'
              if (picked && suggestions.some((label) => label === next)) {
                addLabel(next)
                return
              }
              setDraftLabel(next)
            }}
            onKeyDown={onLabelKey}
            onBlur={() => {
              if (draftLabel.trim() !== '') addLabel(draftLabel)
            }}
          />
          <datalist id={`${id}-known`}>
            {suggestions.map((label) => (
              <option key={label} value={label} />
            ))}
          </datalist>
        </div>
        {labelError === null ? (
          <p id={`${id}-labels-hint`} className="ui-field-hint">
            {text.labelsHint}
          </p>
        ) : (
          <p id={`${id}-labels-hint`} className="ui-field-error" role="alert">
            {labelError}
          </p>
        )}
      </div>
      {refused ? (
        <p className="ui-field-error" role="alert">
          {text.refused}
        </p>
      ) : null}
    </section>
  )
}
