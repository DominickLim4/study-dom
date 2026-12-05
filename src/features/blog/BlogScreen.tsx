import { Download, PenLine, Plus, Settings2 } from 'lucide-react'
import { useMemo, type CSSProperties, type MouseEvent, type ReactNode, type Ref } from 'react'
import type { VaultPath } from '@/platform/types'
import { Button, EmptyState, MenuItem, MoreMenu, Spinner } from '@/ui'
import { createLinkResolver, deckMediaType, pathKey } from '@/vault'
import {
  archiveOf,
  draftPosts,
  filterPosts,
  labelCounts,
  neighbours,
  pageOf,
  publishedPosts,
  type Blog,
  type BlogPost,
} from '@/vault/lazy'
import { useBlogData } from './data'
import { bodyTree, type BodyLinks } from './html'
import { PostBody } from './PostBody'
import { HOME, type BlogHomeView, type BlogServices, type BlogView } from './services'
import { blogStrings as text, dayHeading, monthName, shortDate } from './strings'
import './blog.css'
import './blog-app.css'

export interface BlogScreenProps {
  view: BlogView
  headingRef?: Ref<HTMLHeadingElement>
  services: BlogServices
}

function plainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
}

/** A real link that stays in the pane on a plain click and opens beside with the modifier. */
function Go({
  href,
  go,
  className,
  rel,
  children,
}: {
  href: string
  go: (beside: boolean) => void
  className?: string
  rel?: string
  children: ReactNode
}) {
  return (
    <a
      href={href}
      className={className}
      rel={rel}
      onClick={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        go(!plainClick(event))
      }}
    >
      {children}
    </a>
  )
}

interface Shown {
  blog: Blog
  published: BlogPost[]
  links: BodyLinks
  services: BlogServices
}

function Post({
  shown,
  post,
  heading,
  headingRef,
}: {
  shown: Shown
  post: BlogPost
  heading: 'h1' | 'h3'
  headingRef?: Ref<HTMLHeadingElement> | undefined
}) {
  const { services, blog, links } = shown
  const nodes = useMemo(
    () => bodyTree(services.parse(post.body), post.path, links),
    [services, post.body, post.path, links],
  )
  const title =
    heading === 'h1' ? (
      <h1 ref={headingRef} tabIndex={-1} className="bl-post-title">
        {post.title}
      </h1>
    ) : (
      <h3 className="bl-post-title">
        <Go
          href={services.postHref(post.path)}
          go={(beside) => {
            services.openPost(post.path, beside)
          }}
        >
          {post.title}
        </Go>
      </h3>
    )
  return (
    <article className="bl-post" data-draft={post.draft || undefined}>
      {post.draft ? <p className="bl-draft-pill">{text.draftMark}</p> : null}
      {title}
      <PostBody nodes={nodes} />
      <footer className="bl-post-footer">
        <p className="bl-post-byline">
          {text.postedBy(blog.settings.author, post.time)}
          <span aria-hidden="true"> · </span>
          <Go
            href={services.noteHref(post.path)}
            className="bl-edit"
            go={(beside) => {
              services.editPost(post.path, beside)
            }}
          >
            {text.editPost}
          </Go>
        </p>
        {post.labels.length === 0 ? null : (
          <p className="bl-post-labels">
            {text.labels}{' '}
            {post.labels.map((label, index) => (
              <span key={label}>
                {index === 0 ? null : ', '}
                <Go
                  href={services.homeHref({ ...HOME, label })}
                  rel="tag"
                  go={(beside) => {
                    services.openHome({ ...HOME, label }, beside)
                  }}
                >
                  {label}
                </Go>
              </span>
            ))}
          </p>
        )}
      </footer>
    </article>
  )
}

function Days({ shown, posts }: { shown: Shown; posts: readonly BlogPost[] }) {
  const days: { date: string; posts: BlogPost[] }[] = []
  for (const post of posts) {
    const last = days.at(-1)
    if (last?.date === post.date) last.posts.push(post)
    else days.push({ date: post.date, posts: [post] })
  }
  return days.map((day) => (
    <section key={day.date} className="bl-day">
      <h2 className="bl-day-heading">
        <time dateTime={day.date}>{dayHeading(day.date)}</time>
      </h2>
      {day.posts.map((post) => (
        <Post key={post.path} shown={shown} post={post} heading="h3" />
      ))}
    </section>
  ))
}

const SIDEBAR_RISE = { '--i': 2 } as CSSProperties

function Sidebar({ shown, openMonth }: { shown: Shown; openMonth: string | null }) {
  const { blog, published, services } = shown
  const drafts = draftPosts(blog.posts)
  const archive = archiveOf(published)
  const labels = labelCounts(published)
  const { settings } = blog
  const newest = archive[0]?.year
  const about = useMemo(
    () =>
      settings.about === ''
        ? []
        : bodyTree(services.parse(settings.about), 'blog/blog.md', {
            image: () => null,
            note: () => null,
          }),
    [services, settings.about],
  )
  return (
    <aside
      className="bl-sidebar"
      aria-label={text.sidebar.label}
      data-tour="blog-sidebar"
      data-rise=""
      style={SIDEBAR_RISE}
    >
      <section className="bl-box bl-drafts-box">
        <h2 className="bl-box-title">
          {text.sidebar.drafts} <span className="bl-count">({drafts.length})</span>
        </h2>
        <p className="bl-drafts-hint">{text.sidebar.draftsHint}</p>
        {drafts.length === 0 ? (
          <p className="bl-quiet">{text.sidebar.noDrafts}</p>
        ) : (
          <ul className="bl-drafts">
            {drafts.map((post) => (
              <li key={post.path}>
                <Go
                  href={services.postHref(post.path)}
                  go={(beside) => {
                    services.openPost(post.path, beside)
                  }}
                >
                  {post.title}
                </Go>{' '}
                <span className="bl-count">{shortDate(post.date)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="bl-box">
        <h2 className="bl-box-title">{text.sidebar.about}</h2>
        {settings.author === '' ? null : (
          <p className="bl-about-author">{text.sidebar.author(settings.author)}</p>
        )}
        {about.length === 0 ? (
          settings.author === '' ? (
            <p className="bl-quiet">{text.sidebar.aboutEmpty}</p>
          ) : null
        ) : (
          <div className="bl-about">
            <PostBody nodes={about} />
          </div>
        )}
      </section>
      <section className="bl-box">
        <h2 className="bl-box-title">{text.sidebar.archive}</h2>
        {archive.length === 0 ? (
          <p className="bl-quiet">{text.sidebar.archiveEmpty}</p>
        ) : (
          <ul className="bl-archive">
            {archive.map((year) => (
              <li key={year.year}>
                <details
                  open={openMonth === null ? year.year === newest : openMonth.startsWith(year.year)}
                >
                  <summary>
                    {year.year} <span className="bl-count">({year.count})</span>
                  </summary>
                  <ul className="bl-archive-months">
                    {year.months.map((month, index) => (
                      <li key={month.month}>
                        <details
                          open={
                            openMonth === null
                              ? year.year === newest && index === 0
                              : openMonth === month.month
                          }
                        >
                          <summary>
                            <Go
                              href={services.homeHref({ ...HOME, month: month.month })}
                              go={(beside) => {
                                services.openHome({ ...HOME, month: month.month }, beside)
                              }}
                            >
                              {monthName(month.month)}
                            </Go>{' '}
                            <span className="bl-count">({month.count})</span>
                          </summary>
                          <ul className="bl-archive-posts">
                            {month.posts.map((item) => (
                              <li key={item.path}>
                                <Go
                                  href={services.postHref(item.path)}
                                  go={(beside) => {
                                    services.openPost(item.path, beside)
                                  }}
                                >
                                  {item.title}
                                </Go>
                              </li>
                            ))}
                          </ul>
                        </details>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="bl-box">
        <h2 className="bl-box-title">{text.sidebar.labels}</h2>
        {labels.length === 0 ? (
          <p className="bl-quiet">{text.sidebar.labelsEmpty}</p>
        ) : (
          <ul className="bl-labels">
            {labels.map((label) => (
              <li key={label.label}>
                <Go
                  href={services.homeHref({ ...HOME, label: label.label })}
                  rel="tag"
                  go={(beside) => {
                    services.openHome({ ...HOME, label: label.label }, beside)
                  }}
                >
                  {label.label}
                </Go>{' '}
                <span className="bl-count">({label.count})</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  )
}

function Pager({
  shown,
  newer,
  older,
  home,
  newerText = text.newer,
  olderText = text.older,
}: {
  shown: Shown
  newer: (() => [string, (beside: boolean) => void]) | null
  older: (() => [string, (beside: boolean) => void]) | null
  home: boolean
  newerText?: string
  olderText?: string
}) {
  const { services } = shown
  if (newer === null && older === null && !home) return null
  const link = (
    make: (() => [string, (beside: boolean) => void]) | null,
    cls: string,
    label: string,
  ) => {
    if (make === null) return null
    const [href, go] = make()
    return (
      <Go href={href} go={go} className={cls}>
        {label}
      </Go>
    )
  }
  return (
    <nav className="bl-pager" aria-label={text.pager}>
      {link(newer, 'bl-newer', newerText)}
      {home ? (
        <Go
          href={services.homeHref(HOME)}
          className="bl-home"
          go={(beside) => {
            services.openHome(HOME, beside)
          }}
        >
          {text.home}
        </Go>
      ) : null}
      {link(older, 'bl-older', olderText)}
    </nav>
  )
}

function Home({
  shown,
  view,
  headingRef,
}: {
  shown: Shown
  view: BlogHomeView
  headingRef?: Ref<HTMLHeadingElement> | undefined
}) {
  const { published, services } = shown
  const filtered = filterPosts(published, view)
  const page = pageOf(filtered, view.page)
  const filtering = view.label !== null || view.month !== null
  const at = (pageNumber: number): [string, (beside: boolean) => void] => {
    const next = { ...view, page: pageNumber }
    return [
      services.homeHref(next),
      (beside) => {
        services.openHome(next, beside)
      },
    ]
  }
  let main: ReactNode
  if (published.length === 0) {
    main = (
      <EmptyState
        action={
          <Button variant="primary" icon={<PenLine />} onClick={services.newPost}>
            {text.firstPost}
          </Button>
        }
      >
        <span className="bl-empty-text">
          <strong>{text.noPosts}</strong> {text.noPostsHint}
        </span>
      </EmptyState>
    )
  } else {
    main = (
      <>
        {filtering ? (
          <p className="bl-filter" role="status">
            {view.label !== null
              ? text.filterLabel(view.label)
              : text.filterMonth(view.month ?? '')}{' '}
            <Go
              href={services.homeHref(HOME)}
              go={(beside) => {
                services.openHome(HOME, beside)
              }}
            >
              {text.clearFilter}
            </Go>
          </p>
        ) : null}
        {filtered.length === 0 ? <p className="bl-empty">{text.noMatch}</p> : null}
        <Days shown={shown} posts={page.posts} />
        <Pager
          shown={shown}
          newer={page.page > 1 ? () => at(page.page - 1) : null}
          older={page.page < page.pages ? () => at(page.page + 1) : null}
          home={page.page > 1 || filtering}
        />
        {page.pages > 1 ? <p className="bl-page-of">{text.pageOf(page.page, page.pages)}</p> : null}
      </>
    )
  }
  return (
    <Layout shown={shown} nameAs="h1" headingRef={headingRef} openMonth={view.month}>
      {main}
    </Layout>
  )
}

function PostPage({
  shown,
  path,
  headingRef,
}: {
  shown: Shown
  path: VaultPath
  headingRef?: Ref<HTMLHeadingElement> | undefined
}) {
  const { blog, published, services } = shown
  const post = blog.posts.find((candidate) => pathKey(candidate.path) === pathKey(path))
  if (post === undefined) {
    return (
      <Layout shown={shown} nameAs="h1" headingRef={headingRef} openMonth={null}>
        <p className="bl-empty" role="status">
          {text.postNotFound}{' '}
          <Go
            href={services.homeHref(HOME)}
            go={(beside) => {
              services.openHome(HOME, beside)
            }}
          >
            {text.backToBlog}
          </Go>
        </p>
      </Layout>
    )
  }
  const { newer, older } = post.draft
    ? { newer: null, older: null }
    : neighbours(published, post.path)
  const to = (target: BlogPost | null) =>
    target === null
      ? null
      : (): [string, (beside: boolean) => void] => [
          services.postHref(target.path),
          (beside) => {
            services.openPost(target.path, beside)
          },
        ]
  return (
    <Layout shown={shown} nameAs="p" openMonth={post.draft ? null : post.date.slice(0, 7)}>
      {post.draft ? (
        <p className="bl-draft-notice" role="note">
          {text.draftNotice}
        </p>
      ) : null}
      <section className="bl-day">
        <h2 className="bl-day-heading">
          <time dateTime={post.date}>{dayHeading(post.date)}</time>
        </h2>
        <Post shown={shown} post={post} heading="h1" headingRef={headingRef} />
      </section>
      <Pager
        shown={shown}
        newer={to(newer)}
        older={to(older)}
        home
        newerText={text.newerPost}
        olderText={text.olderPost}
      />
    </Layout>
  )
}

function Layout({
  shown,
  nameAs,
  headingRef,
  openMonth,
  children,
}: {
  shown: Shown
  nameAs: 'h1' | 'p'
  headingRef?: Ref<HTMLHeadingElement> | undefined
  openMonth: string | null
  children: ReactNode
}) {
  const { blog, services } = shown
  const name = (
    <Go
      href={services.homeHref(HOME)}
      go={(beside) => {
        services.openHome(HOME, beside)
      }}
    >
      {blog.settings.title}
    </Go>
  )
  return (
    <div className="bl">
      <header className="bl-header">
        {nameAs === 'h1' ? (
          <h1 ref={headingRef} tabIndex={-1} className="bl-name">
            {name}
          </h1>
        ) : (
          <p className="bl-name">{name}</p>
        )}
        {blog.settings.description === '' ? null : (
          <p className="bl-description">{blog.settings.description}</p>
        )}
      </header>
      <div className="bl-columns">
        {/* The app's sheet is the page's <main> already: the column is a region of it. */}
        {/* The days rise in one after another, as do the pages turned to (motion.css). */}
        <section
          className="bl-main"
          aria-label={text.postsRegion}
          data-tour="blog-posts"
          data-stagger=""
        >
          {children}
        </section>
        <Sidebar shown={shown} openMonth={openMonth} />
      </div>
    </div>
  )
}

/** The blog: its home (all posts, or a label's or a month's) or one post, with its sidebar. */
export function BlogScreen({ view, headingRef, services }: BlogScreenProps) {
  const data = useBlogData()
  const value = data.status === 'ready' ? data.value : null
  const links = useMemo<BodyLinks | null>(() => {
    if (value === null) return null
    const resolver = createLinkResolver(value.files)
    const posts = new Set(value.blog.posts.map((post) => pathKey(post.path)))
    return {
      image: (target, from) => {
        const found = resolver.resolve(target, from)
        return found === null || deckMediaType(found.path) === null ? null : found.path
      },
      note: (target, from) => {
        const found = resolver.resolve(target, from)
        if (found === null) return null
        if (posts.has(pathKey(found.path))) return services.postHref(found.path)
        return /\.md$/iu.test(found.path) ? services.noteHref(found.path) : null
      },
    }
  }, [value, services])

  const head = (
    <header className="bl-app-head">
      <p className="bl-app-title">{text.screenTitle}</p>
      <div className="bl-app-actions">
        <Button
          variant="primary"
          icon={<Plus />}
          collapsible
          data-tour="blog-new"
          onClick={services.newPost}
        >
          {text.newPost}
        </Button>
        <MoreMenu label={text.more} data-tour="blog-more">
          <MenuItem icon={<Settings2 aria-hidden="true" />} onSelect={services.configure}>
            {text.configure}
          </MenuItem>
          <MenuItem icon={<Download aria-hidden="true" />} onSelect={services.exportSite}>
            {text.exportSite}
          </MenuItem>
        </MoreMenu>
      </div>
    </header>
  )

  if (value === null || links === null) {
    return (
      <div className="bl-screen">
        {head}
        {data.status === 'error' ? (
          <div className="bl-state" role="alert">
            <h1 ref={headingRef} tabIndex={-1} className="bl-state-title">
              {text.screenTitle}
            </h1>
            <p>{text.loadError}</p>
          </div>
        ) : (
          <div className="bl-state" aria-busy="true">
            <h1 ref={headingRef} tabIndex={-1} className="bl-state-title">
              {text.screenTitle}
            </h1>
            <p role="status">
              <Spinner size={14} label={null} />
              {text.loading}
            </p>
          </div>
        )}
      </div>
    )
  }

  const shown: Shown = {
    blog: value.blog,
    published: publishedPosts(value.blog.posts),
    links,
    services,
  }
  return (
    <div className="bl-screen">
      {head}
      {view.kind === 'post' ? (
        <PostPage key={view.path} shown={shown} path={view.path} headingRef={headingRef} />
      ) : (
        <Home shown={shown} view={view} headingRef={headingRef} />
      )}
    </div>
  )
}
