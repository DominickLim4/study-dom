import { useCallback, useEffect, useMemo, useState } from 'react'
import { placeHref, useModuleHost, usePane, type MarkdownNode, type ScreenProps } from '@/kernel'
import { Button, Spinner } from '@/ui'
import { BlogScreen } from './BlogScreen'
import { newPost, openDialog } from './dialog-requests'
import { blogLabels as text } from './labels'
import { homePlace, postPlace, type BlogLocation } from './places'
import type { BlogServices } from './services'

// The blog's screen as the shell loads it (on demand, from ./module): its home or one post. It
// gives the screen what it needs of the app through the module's ports: places and the pane (this
// one or the one beside), the notes' Markdown reader (which the posts are drawn with; until it is
// here, the pane says the blog is loading, as it did while the screen's code arrived), and the
// provider's requests (a new post, the dialogs).

type Parse = (markdown: string) => MarkdownNode

/** The notes' Markdown reader; "Tentar de novo" asks again after a failure. */
function useMarkdown() {
  const { markdown } = useModuleHost()
  const [parse, setParse] = useState<Parse | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    markdown().then(
      (reader) => {
        if (current) setParse(() => reader)
      },
      () => {
        if (current) setFailed(true)
      },
    )
    return () => {
      current = false
    }
  }, [markdown, attempt])
  const retry = useCallback(() => {
    setFailed(false)
    setAttempt((value) => value + 1)
  }, [])
  return { parse, failed: parse === null && failed, retry }
}

/** The blog: its home (a filter, a page) or one of its posts. */
export function BlogRoute({ location, headingRef }: ScreenProps<BlogLocation>) {
  const pane = usePane()
  const { OfflineHint } = useModuleHost()
  const { parse, failed, retry } = useMarkdown()
  const services = useMemo<BlogServices | null>(() => {
    if (parse === null) return null
    return {
      homeHref: (home) => placeHref(homePlace(home)),
      postHref: (path) => placeHref(postPlace(path)),
      noteHref: (path) => placeHref({ name: 'note', path }),
      openHome: (home, beside = false) => {
        pane.go(homePlace(home), { beside })
      },
      openPost: (path, beside = false) => {
        pane.go(postPlace(path), { beside })
      },
      editPost: (path, beside = false) => {
        pane.go({ name: 'note', path }, { beside })
      },
      newPost,
      configure: () => {
        openDialog('settings')
      },
      exportSite: () => {
        openDialog('export')
      },
      parse,
    }
  }, [pane, parse])

  if (services === null) {
    return (
      <div className="notes-loading" aria-busy={!failed}>
        <div className="notes-loading-body">
          <h1 ref={headingRef} tabIndex={-1}>
            {text.name}
          </h1>
          {failed ? (
            <div className="notes-loading-status" role="alert">
              <p>{text.loadFailed}</p>
              <OfflineHint onOnline={retry} />
              <Button size="sm" onClick={retry}>
                {text.retry}
              </Button>
            </div>
          ) : (
            <p className="notes-loading-status" role="status">
              <Spinner size={14} label={null} />
              {text.loading}
            </p>
          )}
        </div>
      </div>
    )
  }
  return <BlogScreen view={location} headingRef={headingRef} services={services} />
}
