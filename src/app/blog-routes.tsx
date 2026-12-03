import { useCallback, useEffect, useMemo, useState, type Ref } from 'react'
import type { BlogServices, BlogView } from '@/features/blog'
import { Button, Spinner } from '@/ui'
import { useBlogHost } from './blog-host'
import { OfflineHint } from './offline/OfflineContext'
import { usePaneActions } from './panes/pane-actions'
import { usePaneScope } from './panes/panes-host'
import { routeHref, type Route } from './router'
import { strings } from './strings'

// The blog in a pane: the feature loads on first use, and its navigation stays in the pane (or
// goes beside it with the modifier).

function useBlogLoaded() {
  const { ensure, loaded } = useBlogHost()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    ensure().catch(() => {
      if (current) setFailed(true)
    })
    return () => {
      current = false
    }
  }, [ensure, attempt])
  const retry = useCallback(() => {
    setFailed(false)
    setAttempt((value) => value + 1)
  }, [])
  return { loaded, failed, retry }
}

/** The blog's home (a filter, a page) or one of its posts. */
export function BlogRoute({
  view,
  headingRef,
}: {
  view: BlogView
  headingRef: Ref<HTMLHeadingElement>
}) {
  const { loaded, failed, retry } = useBlogLoaded()
  const { newPost, configure, exportSite } = useBlogHost()
  const pane = usePaneScope()
  const panes = usePaneActions()
  const services = useMemo<BlogServices | null>(() => {
    if (loaded === null) return null
    const go = (route: Route, beside = false) => {
      if (beside) void panes.openBeside(route)
      else pane.navigate(route)
    }
    return {
      homeHref: (home) => routeHref({ name: 'blog', ...home }),
      postHref: (path) => routeHref({ name: 'post', path }),
      noteHref: (path) => routeHref({ name: 'note', path }),
      openHome: (home, beside) => {
        go({ name: 'blog', ...home }, beside)
      },
      openPost: (path, beside) => {
        go({ name: 'post', path }, beside)
      },
      editPost: (path, beside) => {
        go({ name: 'note', path }, beside)
      },
      newPost,
      configure,
      exportSite,
      parse: loaded.parse,
    }
  }, [configure, exportSite, loaded, newPost, pane, panes])

  if (loaded === null || services === null) {
    return (
      <div className="notes-loading" aria-busy={!failed}>
        <div className="notes-loading-body">
          <h1 ref={headingRef} tabIndex={-1}>
            {strings.nav.blog}
          </h1>
          {failed ? (
            <div className="notes-loading-status" role="alert">
              <p>{strings.blog.loadFailed}</p>
              <OfflineHint onOnline={retry} />
              <Button size="sm" onClick={retry}>
                {strings.notes.retry}
              </Button>
            </div>
          ) : (
            <p className="notes-loading-status" role="status">
              <Spinner size={14} label={null} />
              {strings.blog.loading}
            </p>
          )}
        </div>
      </div>
    )
  }
  const { BlogScreen } = loaded.module
  return <BlogScreen view={view} headingRef={headingRef} services={services} />
}
