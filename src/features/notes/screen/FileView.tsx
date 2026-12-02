import { File } from 'lucide-react'
import { useEffect, useState, type Ref } from 'react'
import type { VaultPath } from '@/platform/types'
import { Notice } from '@/ui'
import { notesStrings } from '@/features/notes/strings'
import type { NotesRuntime } from '@/features/notes/workspace/runtime'
import { folderTrail } from './NoteView'

const text = notesStrings.file
const IMAGE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i
const units = ['bytes', 'KB', 'MB', 'GB'] as const

/** '812 bytes', '12,4 KB', '3,1 MB'. */
export function formatSize(bytes: number): string {
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1
  const number = value.toLocaleString('pt-BR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
  return `${number} ${units[unit] ?? 'GB'}`
}

type Loaded =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'failed' }
  | { status: 'ready'; size: number; url: string | null }

export interface FileViewProps {
  runtime: NotesRuntime
  path: VaultPath
  headingRef: Ref<HTMLHeadingElement>
}

/** A file of the vault that is not a note: images are shown; anything else is named and sized. */
export function FileView({ runtime, path, headingRef }: FileViewProps) {
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })
  const name = path.slice(path.lastIndexOf('/') + 1)
  const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : notesStrings.files.root
  const image = IMAGE.test(path)

  useEffect(() => {
    let alive = true
    let acquired = false
    const read = async () => {
      const stat = await runtime.fs.stat(path)
      if (stat === null) return { status: 'missing' } as const
      if (!image) return { status: 'ready', size: stat.size, url: null } as const
      acquired = true
      const url = await runtime.images.acquire(path)
      return { status: 'ready', size: stat.size, url } as const
    }
    read().then(
      (next) => {
        if (alive) setLoaded(next)
      },
      () => {
        if (alive) setLoaded({ status: 'failed' })
      },
    )
    return () => {
      alive = false
      if (acquired) runtime.images.release(path)
    }
  }, [image, path, runtime])

  return (
    <article className="note file-view">
      <header className="note-head">
        <div className="note-head-meta">
          <p className="note-folder" title={folder}>
            {folderTrail(folder)}
          </p>
          {loaded.status === 'ready' ? (
            <p className="note-status">{text.size(formatSize(loaded.size))}</p>
          ) : null}
        </div>
        <div className="note-title-row">
          <h1 ref={headingRef} tabIndex={-1} className="note-title">
            {name}
          </h1>
        </div>
      </header>
      {loaded.status === 'loading' ? (
        <div className="note-skeleton" aria-busy="true">
          <span />
          <span />
        </div>
      ) : loaded.status === 'missing' ? (
        <Notice tone="negative">{text.notFound}</Notice>
      ) : loaded.status === 'failed' ? (
        <Notice tone="negative">{text.loadFailed}</Notice>
      ) : loaded.url !== null ? (
        <figure className="file-view-image">
          <img src={loaded.url} alt={text.image(name)} />
        </figure>
      ) : (
        <div className="file-view-none">
          <File aria-hidden="true" />
          <p>{text.noPreview}</p>
        </div>
      )}
    </article>
  )
}
