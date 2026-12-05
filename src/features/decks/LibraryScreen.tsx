import { ChevronRight, FolderPlus, Plus, Search } from 'lucide-react'
import { useId, useState, type MouseEvent, type Ref } from 'react'
import type { VaultPath } from '@/platform/types'
import { useDeckLibrary } from '@/session/decks'
import { Button, EmptyState, MenuItem, MoreMenu, Spinner } from '@/ui'
import { pathKey, type DeckCategory, type DeckLibrary } from '@/vault'
import {
  categoriesBelow,
  categoryTrail,
  findCategory,
  isRoot,
  packsBelow,
  searchPacks,
} from './data'
import { takeCollectionEntrance } from './motion'
import { PackTile, hueStyle } from './pack-art'
import type { DecksServices } from './services'
import { decksStrings as text } from './strings'
import './decks.css'

export interface LibraryScreenProps {
  /** 'flashcards' or a category below it. */
  category: VaultPath
  headingRef?: Ref<HTMLHeadingElement>
  services: DecksServices
}

function withModifier(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey
}

/** The steps of a trail of categories, from Flashcards down: the root is named "Flashcards". */
export function stepsOf(path: VaultPath): { path: VaultPath; name: string }[] {
  const parts = path.split('/')
  return parts.map((name, index) => ({
    path: parts.slice(0, index + 1).join('/'),
    name: index === 0 ? text.title : name,
  }))
}

/** Flashcards › Programação › Python, each step a link but the current page. */
export function Breadcrumbs({
  steps,
  services,
  last,
  linked = false,
}: {
  steps: readonly { path: VaultPath; name: string }[]
  services: DecksServices
  /** The current page's name, after the trail; without it the last step is the current page. */
  last?: string
  /** Every step is a link (a pack's page, whose title is its heading). */
  linked?: boolean
}) {
  return (
    <nav className="dk-crumbs" aria-label={text.breadcrumbs}>
      <ol>
        {steps.map((step, index) => {
          const current = !linked && last === undefined && index === steps.length - 1
          return (
            <li key={step.path}>
              {index === 0 ? null : <ChevronRight className="dk-crumbs-sep" aria-hidden="true" />}
              {current ? (
                <span aria-current="page">{step.name}</span>
              ) : (
                <a
                  href={services.categoryHref(step.path)}
                  onClick={(event) => {
                    event.preventDefault()
                    services.openCategory(step.path, withModifier(event))
                  }}
                >
                  {step.name}
                </a>
              )}
            </li>
          )
        })}
        {last === undefined ? null : (
          <li>
            <ChevronRight className="dk-crumbs-sep" aria-hidden="true" />
            <span aria-current="page">{last}</span>
          </li>
        )}
      </ol>
    </nav>
  )
}

/** A category as a box of packs: its name, how many packs and cards, and what is due today. */
function CategoryTile({
  category,
  library,
  services,
}: {
  category: DeckCategory
  library: DeckLibrary
  services: DecksServices
}) {
  const { decks, cards, due } = category.totals
  // The box shows the hues of up to three packs inside it.
  const inside = library.decks
    .filter((deck) => pathKey(deck.dir).startsWith(`${pathKey(category.path)}/`))
    .slice(0, 3)
  return (
    <li className="dk-category">
      <a
        className="dk-category-link"
        href={services.categoryHref(category.path)}
        aria-label={[
          category.name,
          text.categoryTotals(decks, cards),
          due > 0 ? text.dueToday(due) : null,
        ]
          .filter(Boolean)
          .join(', ')}
        onClick={(event) => {
          event.preventDefault()
          services.openCategory(category.path, withModifier(event))
        }}
      >
        <span className="dk-category-stack" aria-hidden="true">
          {[0, 1, 2].map((slot) => {
            const deck = inside[slot]
            return (
              <span
                key={slot}
                className="dk-category-card"
                data-empty={deck === undefined || undefined}
                style={deck === undefined ? undefined : hueStyle(deck)}
              />
            )
          })}
        </span>
        <span className="dk-category-text">
          <span className="dk-category-name">{category.name}</span>
          <span className="dk-category-totals">
            {text.categoryTotals(decks, cards)}
            {due > 0 ? <span className="dk-due">{`, ${text.dueToday(due)}`}</span> : null}
          </span>
        </span>
      </a>
    </li>
  )
}

/**
 * The collection: the packs of a category drawn as sealed boosters, the categories inside it as
 * boxes, a breadcrumb trail up to Flashcards, and a search over every pack's title.
 */
export function LibraryScreen({ category, headingRef, services }: LibraryScreenProps) {
  const { library, refresh } = useDeckLibrary()
  const [query, setQuery] = useState('')
  const searchId = useId()
  // The entrance plays once a page, and only for the category first shown.
  const [entrance] = useState(() => ({ play: takeCollectionEntrance(), at: pathKey(category) }))
  const enter = entrance.play && entrance.at === pathKey(category)

  const value = library.status === 'ready' ? library.value : null
  const node = value === null ? null : findCategory(value.root, category)
  const trail = value === null ? [] : categoryTrail(value.root, category)
  const here = node ?? value?.root ?? null
  const title = here === null || isRoot(here.path) ? text.title : here.name

  const head = (
    <header className="dk-head">
      <div className="dk-head-title">
        {trail.length > 1 ? (
          <Breadcrumbs
            steps={trail.map((step) => ({
              path: step.path,
              name: isRoot(step.path) ? text.title : step.name,
            }))}
            services={services}
          />
        ) : null}
        <h1 ref={headingRef} tabIndex={-1} className="dk-title">
          {title}
        </h1>
      </div>
      <div className="dk-head-actions">
        <div className="dk-search" data-tour="decks-search">
          <Search className="dk-search-icon" aria-hidden="true" />
          <label htmlFor={searchId} className="ui-visually-hidden">
            {text.search}
          </label>
          <input
            id={searchId}
            type="search"
            className="ui-input"
            value={query}
            placeholder={text.searchPlaceholder}
            autoComplete="off"
            onChange={(event) => {
              setQuery(event.target.value)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query !== '') {
                event.preventDefault()
                setQuery('')
              }
            }}
          />
        </div>
        <Button
          variant="primary"
          icon={<Plus />}
          collapsible
          data-tour="decks-new"
          onClick={() => {
            services.newDeck(here?.path ?? category)
          }}
        >
          {text.newDeck}
        </Button>
        <MoreMenu label={text.more} data-tour="decks-more">
          <MenuItem
            icon={<FolderPlus aria-hidden="true" />}
            onSelect={() => {
              services.newCategory(here?.path ?? category)
            }}
          >
            {text.newCategory}
          </MenuItem>
        </MoreMenu>
      </div>
    </header>
  )

  if (value === null || here === null) {
    return (
      <div className="dk dk-library">
        {head}
        {library.status === 'error' ? (
          <div className="dk-state" role="alert">
            <p>{text.loadError}</p>
            <Button size="sm" onClick={refresh}>
              {text.retry}
            </Button>
          </div>
        ) : (
          <p className="dk-state" role="status">
            <Spinner size={14} label={null} />
            {text.loading}
          </p>
        )}
      </div>
    )
  }

  const open = (dir: VaultPath, beside: boolean) => {
    services.openDeck(dir, beside)
  }
  const tiles = (decks: ReturnType<typeof packsBelow>, animate: boolean, from: VaultPath) => (
    <ul className="dk-grid" role="list">
      {decks.map((deck, index) => (
        <PackTile
          key={deck.dir}
          deck={deck}
          place={categoriesBelow(deck, from)}
          href={services.deckHref(deck.dir)}
          index={index}
          enter={animate}
          onOpen={(beside) => {
            open(deck.dir, beside)
          }}
        />
      ))}
    </ul>
  )

  if (query.trim() !== '') {
    const found = searchPacks(value.decks, query)
    return (
      <div className="dk dk-library">
        {head}
        <section className="dk-section" aria-labelledby={`${searchId}-results`}>
          <h2 id={`${searchId}-results`} className="dk-section-title">
            {text.results}
          </h2>
          <p className="ui-visually-hidden" role="status">
            {found.length === 0
              ? text.noMatch(query.trim())
              : text.categoryTotals(
                  found.length,
                  found.reduce((sum, deck) => sum + deck.cards, 0),
                )}
          </p>
          {found.length === 0 ? (
            <p className="dk-quiet">{text.noMatch(query.trim())}</p>
          ) : (
            tiles(found, false, 'flashcards')
          )}
        </section>
      </div>
    )
  }

  const packs = packsBelow(value, here)
  const nothingAtAll = value.decks.length === 0 && value.root.children.length === 0
  return (
    <div className="dk dk-library">
      {head}
      {nothingAtAll ? (
        <EmptyState
          data-tour="decks-library"
          action={
            <Button
              variant="primary"
              icon={<Plus />}
              onClick={() => {
                services.newDeck(here.path)
              }}
            >
              {text.firstDeck}
            </Button>
          }
        >
          {text.emptyVault}
        </EmptyState>
      ) : null}
      {here.children.length === 0 ? null : (
        <section
          className="dk-section"
          data-tour="decks-library"
          aria-labelledby={`${searchId}-categories`}
        >
          <h2 id={`${searchId}-categories`} className="dk-section-title">
            {text.categories}
          </h2>
          <ul className="dk-categories" role="list">
            {here.children.map((child) => (
              <CategoryTile key={child.path} category={child} library={value} services={services} />
            ))}
          </ul>
        </section>
      )}
      {nothingAtAll ? null : (
        <section
          className="dk-section"
          data-tour="decks-library"
          aria-labelledby={`${searchId}-packs`}
        >
          <h2 id={`${searchId}-packs`} className="dk-section-title">
            {text.packs}
          </h2>
          {packs.length === 0 ? (
            <EmptyState
              action={
                <Button
                  icon={<Plus />}
                  onClick={() => {
                    services.newDeck(here.path)
                  }}
                >
                  {text.newDeck}
                </Button>
              }
            >
              {text.emptyCategory}
            </EmptyState>
          ) : (
            tiles(packs, enter, here.path)
          )}
        </section>
      )}
    </div>
  )
}
