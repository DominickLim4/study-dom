import {
  ArrowLeft,
  Check,
  FilePen,
  FolderInput,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  Repeat,
  Trash2,
} from 'lucide-react'
import { useId, useState, type Ref } from 'react'
import type { VaultPath } from '@/platform/types'
import { useDeck } from '@/session/decks'
import {
  Button,
  ConfirmDialog,
  EmptyState,
  IconButton,
  InlineMarkdown,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  Meter,
  Notice,
  SegmentedControl,
  Spinner,
} from '@/ui'
import { dirname, type DeckDetail, type DeckStudyOrder, type IndexedDeckCard } from '@/vault'
import { CardEditor } from './CardEditor'
import { categoryText, plainText } from './data'
import { DeckInfoDialog, MoveDeckDialog } from './dialogs'
import { Breadcrumbs, stepsOf } from './LibraryScreen'
import { PackImage } from './media'
import { PackArt, hueStyle } from './pack-art'
import type { DecksServices } from './services'
import { StudySession, type StudyPlan } from './StudySession'
import { decksStrings as text, percent } from './strings'
import { TIMER_CHOICES, isTimerChoice, type TimerChoice } from './timer'
import './decks.css'

const p = text.pack

/** The session options chosen last on this page: the next session starts with them. */
const remembered: { order: DeckStudyOrder; timer: TimerChoice } = { order: 'file', timer: 0 }

const dateFormat = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long' })

export interface PackScreenProps {
  /** 'flashcards/<categories>/<pack>' */
  dir: VaultPath
  headingRef?: Ref<HTMLHeadingElement>
  services: DecksServices
}

function MiniCard({
  card,
  deck,
  onOpen,
}: {
  card: IndexedDeckCard
  deck: DeckDetail
  onOpen: () => void
}) {
  const words = plainText(card.front)
  const state = card.due
    ? 'due'
    : card.mastered
      ? 'mastered'
      : card.memory === null
        ? 'fresh'
        : null
  return (
    <li className="dk-mini" data-state={state ?? undefined}>
      <button
        type="button"
        className="dk-mini-button"
        aria-label={p.editCard(words === '' ? p.imageOnly : words)}
        onClick={onOpen}
      >
        {card.frontImage === undefined ? null : (
          <PackImage
            dir={deck.dir}
            media={card.frontImage}
            alt=""
            className="dk-mini-image"
            quiet
          />
        )}
        {card.front.trim() === '' ? null : (
          <span className="dk-mini-text">
            <InlineMarkdown text={card.front} />
          </span>
        )}
        <span className="dk-mini-foot">
          {card.backImage !== undefined && card.frontImage === undefined ? (
            <span className="dk-mini-tag">{text.editor.image}</span>
          ) : null}
          {state === null ? null : (
            <span className="dk-mini-mark" data-state={state}>
              {state === 'mastered' ? <Check aria-hidden="true" /> : null}
              {state === 'due' ? p.due : state === 'mastered' ? p.mastered : p.fresh}
            </span>
          )}
        </span>
      </button>
    </li>
  )
}

/**
 * A pack: the sealed pack itself beside its title, place, description and counts; "Estudar" and
 * "Revisar (N)"; how the next session goes (order, timer); every card as a small card that opens
 * its editor; the pack's other actions in "⋯". A session takes the whole screen while it runs.
 */
export function PackScreen({ dir, headingRef, services }: PackScreenProps) {
  const { deck, refresh } = useDeck(dir)
  const [plan, setPlan] = useState<StudyPlan | null>(null)
  const [order, setOrder] = useState<DeckStudyOrder>(remembered.order)
  const [timer, setTimer] = useState<TimerChoice>(remembered.timer)
  const [editing, setEditing] = useState<{ card: IndexedDeckCard | null } | null>(null)
  const [infoOpen, setInfoOpen] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)
  const [trashOpen, setTrashOpen] = useState(false)
  const [trashing, setTrashing] = useState(false)
  const id = useId()

  const value = deck.status === 'ready' ? deck.value : null
  const parent = dirname(dir)

  if (value === null) {
    return (
      <div className="dk dk-pack-screen">
        <Breadcrumbs steps={stepsOf(parent)} services={services} linked />
        <h1 ref={headingRef} tabIndex={-1} className="dk-title">
          {dir.slice(dir.lastIndexOf('/') + 1)}
        </h1>
        {deck.status === 'loading' ? (
          <p className="dk-state" role="status">
            <Spinner size={14} label={null} />
            {text.loading}
          </p>
        ) : (
          <div className="dk-state" role="alert">
            <p>{deck.status === 'error' ? text.loadError : p.missing}</p>
            {deck.status === 'error' ? (
              <Button size="sm" onClick={refresh}>
                {text.retry}
              </Button>
            ) : (
              <Button
                size="sm"
                icon={<ArrowLeft />}
                onClick={() => {
                  services.openCategory('flashcards')
                }}
              >
                {p.backToLibrary}
              </Button>
            )}
          </div>
        )}
      </div>
    )
  }

  if (plan !== null) {
    return (
      <StudySession
        key={`${plan.mode}-${String(plan.timer)}-${plan.order}`}
        deck={value}
        plan={plan}
        services={services}
        {...(headingRef === undefined ? {} : { headingRef })}
        onExit={() => {
          setPlan(null)
          refresh()
        }}
      />
    )
  }

  const begin = (mode: 'study' | 'review') => {
    remembered.order = order
    remembered.timer = timer
    setPlan({ mode, order, timer })
  }

  const lastStudied =
    value.lastStudiedAt === undefined
      ? p.neverStudied
      : p.lastStudied(dateFormat.format(new Date(value.lastStudiedAt)))

  return (
    <div className="dk dk-pack-screen" style={hueStyle(value)}>
      <header className="dk-pack-head">
        <div className="dk-pack-hero">
          <PackArt deck={value} size="hero" />
        </div>
        <div className="dk-pack-info">
          <Breadcrumbs steps={stepsOf(parent)} services={services} linked />
          <h1 ref={headingRef} tabIndex={-1} className="dk-title">
            {value.title}
          </h1>
          {value.description === undefined ? null : (
            <p className="dk-pack-description">{value.description}</p>
          )}
          <dl className="dk-stats" aria-label={p.stats}>
            <div>
              <dt>{p.statCards}</dt>
              <dd>{value.cards}</dd>
            </div>
            <div data-tone={value.due > 0 ? 'due' : undefined}>
              <dt>{p.statDue}</dt>
              <dd>{value.due}</dd>
            </div>
            <div>
              <dt>{p.statFresh}</dt>
              <dd>{value.fresh}</dd>
            </div>
            <div className="dk-stats-mastery">
              <dt>{text.mastery}</dt>
              <dd>
                {percent(value.mastery)}
                <Meter
                  label={text.masteryOf(value.title)}
                  value={value.mastered}
                  max={Math.max(value.cards, 1)}
                  valueText={text.masteryText(value.mastered, value.cards)}
                />
              </dd>
            </div>
          </dl>
          <p className="dk-quiet">{lastStudied}</p>
          {value.issues.length > 0 ? <Notice tone="warning">{text.issues}</Notice> : null}
        </div>
        <div className="dk-pack-actions">
          <Button
            icon={<Repeat />}
            disabled={value.due === 0}
            aria-describedby={value.due === 0 ? `${id}-review-none` : undefined}
            onClick={() => {
              begin('review')
            }}
          >
            {p.review(value.due)}
          </Button>
          <Button
            variant="primary"
            icon={<Play />}
            disabled={value.cards === 0}
            aria-describedby={value.cards === 0 ? `${id}-study-none` : undefined}
            onClick={() => {
              begin('study')
            }}
          >
            {p.study}
          </Button>
          <Menu>
            <MenuTrigger asChild>
              <IconButton label={p.more} icon={<MoreHorizontal />} ground="sheet" />
            </MenuTrigger>
            <MenuContent align="end">
              <MenuItem
                icon={<Pencil aria-hidden="true" />}
                onSelect={() => {
                  setInfoOpen(true)
                }}
              >
                {p.editInfo}
              </MenuItem>
              <MenuItem
                icon={<FolderInput aria-hidden="true" />}
                onSelect={() => {
                  setMoveOpen(true)
                }}
              >
                {p.move}
              </MenuItem>
              <MenuItem
                icon={<FilePen aria-hidden="true" />}
                onSelect={() => {
                  services.openFile(value.path)
                }}
              >
                {p.editFile}
              </MenuItem>
              <MenuSeparator />
              <MenuItem
                icon={<Trash2 aria-hidden="true" />}
                tone="danger"
                onSelect={() => {
                  setTrashOpen(true)
                }}
              >
                {p.trash}
              </MenuItem>
            </MenuContent>
          </Menu>
          {value.due === 0 ? (
            <p id={`${id}-review-none`} className="dk-quiet dk-pack-actions-note">
              {value.cards === 0 ? p.studyNone : p.reviewNone}
            </p>
          ) : null}
          {value.cards === 0 ? (
            <span id={`${id}-study-none`} hidden>
              {p.studyNone}
            </span>
          ) : null}
        </div>
      </header>

      {value.cards === 0 ? null : (
        <section className="dk-options" aria-label={p.sessionOptions}>
          <div className="dk-option">
            <span className="dk-option-label" aria-hidden="true">
              {p.order}
            </span>
            <SegmentedControl
              label={p.order}
              value={order}
              options={[
                { value: 'file', label: p.orderFile },
                { value: 'shuffle', label: p.orderShuffle },
              ]}
              onValueChange={setOrder}
            />
          </div>
          <div className="dk-option">
            <span className="dk-option-label" aria-hidden="true">
              {p.timer}
            </span>
            <SegmentedControl
              label={p.timer}
              value={String(timer)}
              options={TIMER_CHOICES.map((choice) => ({
                value: String(choice),
                label: choice === 0 ? p.timerOff : p.seconds(choice),
              }))}
              onValueChange={(next) => {
                const seconds = Number(next)
                if (isTimerChoice(seconds)) setTimer(seconds)
              }}
            />
          </div>
        </section>
      )}

      <section className="dk-section" aria-labelledby={`${id}-cards`}>
        <div className="dk-section-head">
          <h2 id={`${id}-cards`} className="dk-section-title">
            {p.cardsHeading}
          </h2>
          {value.cards === 0 ? null : (
            <Button
              size="sm"
              icon={<Plus />}
              onClick={() => {
                setEditing({ card: null })
              }}
            >
              {p.addCard}
            </Button>
          )}
        </div>
        {value.brokenCards.length === 0 ? null : (
          <Notice
            tone="warning"
            action={
              <Button
                size="sm"
                onClick={() => {
                  services.openFile(value.path)
                }}
              >
                {p.editFile}
              </Button>
            }
          >
            {p.broken(value.brokenCards.length)}
          </Notice>
        )}
        {value.cards === 0 ? (
          <EmptyState
            action={
              <Button
                variant="primary"
                icon={<Plus />}
                onClick={() => {
                  setEditing({ card: null })
                }}
              >
                {p.firstCard}
              </Button>
            }
          >
            {p.emptyCards}
          </EmptyState>
        ) : (
          <ul className="dk-minis" role="list">
            {value.cardList.map((card) => (
              <MiniCard
                key={card.id}
                card={card}
                deck={value}
                onOpen={() => {
                  setEditing({ card })
                }}
              />
            ))}
          </ul>
        )}
      </section>

      <CardEditor
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null)
        }}
        deck={value}
        card={editing?.card ?? null}
        services={services}
        onWritten={refresh}
      />
      <DeckInfoDialog open={infoOpen} onOpenChange={setInfoOpen} deck={value} onSaved={refresh} />
      <MoveDeckDialog
        open={moveOpen}
        onOpenChange={setMoveOpen}
        deck={value}
        onMoved={(to, names) => {
          services.announce(
            text.dialogs.moved(names.length === 0 ? text.title : categoryText(names)),
            'positive',
          )
          services.openDeck(to, false, { replace: true })
        }}
      />
      <ConfirmDialog
        open={trashOpen}
        onOpenChange={setTrashOpen}
        title={p.trashTitle}
        description={p.trashText}
        confirmLabel={p.trash}
        busy={trashing}
        onConfirm={() => {
          setTrashing(true)
          services.trashDeck(value.dir).then(
            (gone) => {
              setTrashing(false)
              setTrashOpen(false)
              if (gone) services.openCategory(parent)
            },
            () => {
              setTrashing(false)
              setTrashOpen(false)
            },
          )
        }}
      />
    </div>
  )
}
