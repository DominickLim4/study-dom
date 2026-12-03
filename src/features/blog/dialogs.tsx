import { Download } from 'lucide-react'
import { useId, useState, type SyntheticEvent } from 'react'
import { isVaultFsError } from '@/platform/types'
import { useOpenVault, useSession } from '@/session'
import { Button, Dialog, DialogContent, Spinner, THEMES, type ThemeId } from '@/ui'
import {
  BLOG_LIMITS,
  BLOG_SETTINGS_PATH,
  BlogSettingsError,
  draftPosts,
  publishedPosts,
  readBlog,
  writeBlogSettings,
  type BlogSettings,
} from '@/vault/lazy'
import { useBlogData } from './data'
import type { DocNode } from './html'
import { buildSite, siteFileName, siteZip } from './site'
import { siteStylesheet } from './site-style'
import { blogStrings } from './strings'
import './blog-app.css'

// The blog's two dialogs, opened by the app from anywhere (the blog screen, the palette):
// "Configurar blog" writes blog/blog.md; "Exportar como site" builds the site and hands it over as
// a .zip download.

export interface BlogSettingsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  announce: (message: string, tone?: 'positive' | 'negative') => void
}

export function BlogSettingsDialog({ open, onOpenChange, announce }: BlogSettingsDialogProps) {
  const text = blogStrings.settings
  const data = useBlogData()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={text.title} description={text.description} className="bl-dialog">
        {data.status === 'ready' ? (
          <SettingsForm
            initial={data.value.blog.settings}
            onDone={() => {
              onOpenChange(false)
            }}
            announce={announce}
          />
        ) : (
          <p className="bl-state" role="status">
            <Spinner size={14} label={null} />
            {blogStrings.loading}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}

function SettingsForm({
  initial,
  onDone,
  announce,
}: {
  initial: BlogSettings
  onDone: () => void
  announce: BlogSettingsDialogProps['announce']
}) {
  const text = blogStrings.settings
  const id = useId()
  const vault = useOpenVault()
  const session = useSession()
  const [values, setValues] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [nameMissing, setNameMissing] = useState(false)

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (values.title.trim() === '') {
      setNameMissing(true)
      return
    }
    setBusy(true)
    setError(null)
    // blog.md may be open in the editor: what it holds unsaved is written first.
    void session
      .flushPending(BLOG_SETTINGS_PATH)
      .then(() => writeBlogSettings(vault.fs, values))
      .then(
        () => {
          announce(text.saved, 'positive')
          onDone()
        },
        (failure: unknown) => {
          setBusy(false)
          if (failure instanceof BlogSettingsError) setError(text.refused)
          else if (isVaultFsError(failure, 'changed') || isVaultFsError(failure, 'exists')) {
            setError(text.changed)
          } else setError(text.failed)
        },
      )
  }

  const field = (key: keyof BlogSettings) => ({
    id: `${id}-${key}`,
    value: values[key],
    onChange: (event: { target: { value: string } }) => {
      setValues((current) => ({ ...current, [key]: event.target.value }))
      if (key === 'title') setNameMissing(false)
    },
  })

  return (
    <form className="bl-form" onSubmit={submit} noValidate>
      <div className="ui-field">
        <label htmlFor={`${id}-title`} className="ui-field-label">
          {text.name}
        </label>
        <input
          {...field('title')}
          className="ui-input"
          placeholder={text.namePlaceholder}
          maxLength={BLOG_LIMITS.title}
          aria-invalid={nameMissing || undefined}
          aria-describedby={nameMissing ? `${id}-title-error` : undefined}
        />
        {nameMissing ? (
          <p id={`${id}-title-error`} className="ui-field-error" role="alert">
            {text.nameMissing}
          </p>
        ) : null}
      </div>
      <div className="ui-field">
        <label htmlFor={`${id}-description`} className="ui-field-label">
          {text.tagline}
        </label>
        <input
          {...field('description')}
          className="ui-input"
          placeholder={text.taglinePlaceholder}
          maxLength={BLOG_LIMITS.description}
        />
      </div>
      <div className="ui-field">
        <label htmlFor={`${id}-author`} className="ui-field-label">
          {text.author}
        </label>
        <input
          {...field('author')}
          className="ui-input"
          maxLength={BLOG_LIMITS.author}
          aria-describedby={`${id}-author-hint`}
        />
        <p id={`${id}-author-hint`} className="ui-field-hint">
          {text.authorHint}
        </p>
      </div>
      <div className="ui-field">
        <label htmlFor={`${id}-about`} className="ui-field-label">
          {text.about}
        </label>
        <textarea
          {...field('about')}
          className="ui-input bl-textarea"
          rows={5}
          aria-describedby={`${id}-about-hint`}
        />
        <p id={`${id}-about-hint`} className="ui-field-hint">
          {text.aboutHint}
        </p>
      </div>
      {error === null ? null : (
        <p className="ui-field-error" role="alert">
          {error}
        </p>
      )}
      <footer className="bl-form-footer">
        <Button type="button" onClick={onDone}>
          {text.cancel}
        </Button>
        <Button type="submit" variant="primary" busy={busy}>
          {text.save}
        </Button>
      </footer>
    </form>
  )
}

export interface ExportSiteDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The theme to offer first: the app's own. */
  theme: ThemeId
  parse: (markdown: string) => DocNode
  download: (bytes: Uint8Array, fileName: string) => void
  announce: (message: string, tone?: 'positive' | 'negative') => void
}

export function ExportSiteDialog(props: ExportSiteDialogProps) {
  const text = blogStrings.export
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent title={text.title} description={text.description} className="bl-dialog">
        <ExportForm {...props} />
      </DialogContent>
    </Dialog>
  )
}

function ExportForm({ onOpenChange, theme, parse, download, announce }: ExportSiteDialogProps) {
  const text = blogStrings.export
  const id = useId()
  const vault = useOpenVault()
  const session = useSession()
  const data = useBlogData()
  const [chosen, setChosen] = useState<ThemeId>(theme)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (data.status !== 'ready') {
    return (
      <p className="bl-state" role="status">
        <Spinner size={14} label={null} />
        {blogStrings.loading}
      </p>
    )
  }
  const { blog, files } = data.value
  const published = publishedPosts(blog.posts).length
  const drafts = draftPosts(blog.posts).length

  const run = () => {
    setBusy(true)
    setError(null)
    const now = new Date()
    // What is typed in an open post goes in as saved.
    void session
      .flushPending()
      .then(() => readBlog(vault.fs))
      .then((fresh) =>
        buildSite({
          blog: fresh,
          files,
          parse,
          readBytes: async (path) => (await vault.fs.readBytes(path)).bytes,
          stylesheet: siteStylesheet(chosen),
          now,
        }),
      )
      .then(
        (site) => {
          download(siteZip(site), siteFileName(site.title, now))
          announce(text.done(site.report.posts), 'positive')
          if (site.report.skippedImages > 0) {
            announce(text.skipped(site.report.skippedImages), 'negative')
          }
          setBusy(false)
          onOpenChange(false)
        },
        () => {
          setBusy(false)
          setError(text.failed)
        },
      )
  }

  return (
    <div className="bl-form">
      <fieldset className="bl-themes">
        <legend className="ui-field-label">{text.theme}</legend>
        <div className="bl-theme-list">
          {THEMES.map((option) => (
            <label key={option.id} className="bl-theme" data-theme={option.id}>
              <input
                type="radio"
                name={`${id}-theme`}
                value={option.id}
                checked={chosen === option.id}
                onChange={() => {
                  setChosen(option.id)
                }}
              />
              <span className="bl-theme-swatch" aria-hidden="true">
                <span />
              </span>
              <span className="bl-theme-name">{option.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <section className="bl-export-contents" aria-labelledby={`${id}-contents`}>
        <h3 id={`${id}-contents`} className="ui-field-label">
          {text.contents}
        </h3>
        <ul>
          <li>{text.posts(published)}</li>
          <li>{text.drafts(drafts)}</li>
          <li>{text.nothingElse}</li>
          <li>{text.noScripts}</li>
        </ul>
      </section>
      {published === 0 ? <p className="bl-quiet">{text.nothing}</p> : null}
      {error === null ? null : (
        <p className="ui-field-error" role="alert">
          {error}
        </p>
      )}
      <footer className="bl-form-footer">
        <Button
          type="button"
          onClick={() => {
            onOpenChange(false)
          }}
        >
          {text.cancel}
        </Button>
        <Button
          type="button"
          variant="primary"
          icon={<Download />}
          busy={busy}
          disabled={published === 0}
          onClick={run}
        >
          {text.download}
        </Button>
      </footer>
    </div>
  )
}
