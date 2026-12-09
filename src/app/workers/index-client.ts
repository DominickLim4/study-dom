import { VaultFsError } from '@/platform/types'
import type {
  Backlink,
  CatalogEntry,
  DeckDetail,
  DeckLibrary,
  HistoryPage,
  ProfileSummary,
  IndexEvent,
  IndexStatus,
  IndexedCourse,
  ReviewQueue,
  IndexedTrack,
  StudyActivity,
  IndexedProblem,
  IndexedReading,
  QuestionBank,
  HealthReport,
  MarkChangeEvent,
  MarkEvent,
  IndexedTask,
  NoteListItem,
  NoteMeta,
  PatternReport,
  SearchHit,
  TreeEntry,
  VaultIndexHandle,
} from '@/vault'
import { trackIndexChanges } from '@/vault'
import {
  fromWireError,
  replySchema,
  resultSchemas,
  toStatus,
  type IndexMethod,
  type IndexRequest,
  type MethodArgs,
  type MethodResult,
} from './index-protocol'

/** What the client needs of a Worker; tests pass an in-process stand-in. */
export interface WorkerLike {
  postMessage(message: unknown): void
  terminate(): void
  addEventListener(
    type: 'message' | 'error' | 'messageerror',
    listener: (event: Event) => void,
  ): void
}

export interface IndexClientOptions {
  /** The id in the vault's vault.json; the worker refuses to index another vault. */
  vaultId: string
  /** The OPFS namespace the page's platform uses (tests use their own). */
  namespace?: string
  createWorker?: () => WorkerLike
  /** How often the worker is asked to show it is alive. */
  pingIntervalMs?: number
  /** Silence after which the worker counts as hung: it is stopped and the index fails. */
  unresponsiveAfterMs?: number
}

/** The worker crashed, failed to load, sent something unreadable or stopped answering. */
export class IndexWorkerError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'IndexWorkerError'
  }
}

function defaultWorker(): WorkerLike {
  return new Worker(new URL('./index.worker.ts', import.meta.url), {
    type: 'module',
    name: 'study-dom-index',
  })
}

interface Pending {
  method: IndexMethod
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}

class IndexClient implements VaultIndexHandle {
  private readonly worker: WorkerLike
  private readonly pending = new Map<number, Pending>()
  /**
   * Calls waiting for an answer, by method and arguments: the same call made meanwhile shares the
   * answer instead of making the worker compute and copy it again. Forgotten once answered, and
   * whenever the index reports a change, so a call made after a change is always asked anew.
   * One exception, the end of the index's opening (its first ready): until then every query but
   * `tree` waits for the opening scan to end and answers from the picture that ready announces, so
   * those calls are kept and the readers who ask again at ready share them. A later scan (after
   * the whole vault changed, or a rebuild) answers from the old picture meanwhile: no exception.
   */
  private readonly inFlight = new Map<string, { answer: Promise<unknown>; beforeOpen: boolean }>()
  private readonly changes = trackIndexChanges()
  /** The index announced its first ready: it has opened. */
  private opened = false
  private readonly listeners = new Set<(event: IndexEvent) => void>()
  private readonly pingTimer: ReturnType<typeof setInterval>
  private readonly unresponsiveAfterMs: number
  private current: IndexStatus = { phase: 'idle', indexed: 0, total: 0 }
  private nextId = 1
  private lastHeard = Date.now()
  private failure: Error | null = null
  private closed: Error | null = null

  constructor(options: IndexClientOptions) {
    this.unresponsiveAfterMs = options.unresponsiveAfterMs ?? 20_000
    this.worker = (options.createWorker ?? defaultWorker)()
    this.worker.addEventListener('message', (event) => {
      this.receive((event as MessageEvent).data)
    })
    this.worker.addEventListener('error', (event) => {
      // An ErrorEvent for an uncaught error; a plain Event when the script failed to load.
      const message = (event as { message?: unknown }).message
      const detail = typeof message === 'string' && message !== '' ? `: ${message}` : ''
      this.crash(`the index worker failed${detail}`)
    })
    this.worker.addEventListener('messageerror', () => {
      this.crash('a message from the index worker could not be read')
    })
    const init: IndexRequest = { kind: 'init', vaultId: options.vaultId }
    if (options.namespace !== undefined) init.namespace = options.namespace
    this.worker.postMessage(init)
    this.pingTimer = setInterval(() => {
      this.ping()
    }, options.pingIntervalMs ?? 5000)
  }

  // ---- VaultIndex -------------------------------------------------------------------------

  status(): Promise<IndexStatus> {
    return Promise.resolve({ ...this.current })
  }

  tree(): Promise<TreeEntry[]> {
    return this.call('tree')
  }

  note(path: string): Promise<NoteMeta | null> {
    return this.call('note', path)
  }

  notes(): Promise<NoteMeta[]> {
    return this.call('notes')
  }

  noteList(): Promise<NoteListItem[]> {
    return this.call('noteList')
  }

  byId(id: string): Promise<NoteMeta[]> {
    return this.call('byId', id)
  }

  backlinks(path: string): Promise<Backlink[]> {
    return this.call('backlinks', path)
  }

  resolveLink(target: string, from: string): Promise<string | null> {
    return this.call('resolveLink', target, from)
  }

  search(query: string, limit?: number): Promise<SearchHit[]> {
    return limit === undefined ? this.call('search', query) : this.call('search', query, limit)
  }

  rebuild(): Promise<void> {
    return this.call('rebuild')
  }

  catalog(): Promise<CatalogEntry[]> {
    return this.call('catalog')
  }

  tasks(): Promise<IndexedTask[]> {
    return this.call('tasks')
  }

  problems(): Promise<IndexedProblem[]> {
    return this.call('problems')
  }

  patterns(now: string, timeZone?: string): Promise<PatternReport> {
    return timeZone === undefined
      ? this.call('patterns', now)
      : this.call('patterns', now, timeZone)
  }

  readings(): Promise<IndexedReading[]> {
    return this.call('readings')
  }

  questions(): Promise<QuestionBank> {
    return this.call('questions')
  }

  health(): Promise<HealthReport> {
    return this.call('health')
  }

  marks(lesson: string): Promise<(MarkEvent | MarkChangeEvent)[]> {
    return this.call('marks', lesson)
  }

  courses(): Promise<IndexedCourse[]> {
    return this.call('courses')
  }

  tracks(): Promise<IndexedTrack[]> {
    return this.call('tracks')
  }

  activity(now: string, timeZone?: string): Promise<StudyActivity> {
    return timeZone === undefined
      ? this.call('activity', now)
      : this.call('activity', now, timeZone)
  }

  decks(now: string, timeZone?: string): Promise<DeckLibrary> {
    return timeZone === undefined ? this.call('decks', now) : this.call('decks', now, timeZone)
  }

  deck(dir: string, now: string, timeZone?: string): Promise<DeckDetail | null> {
    return timeZone === undefined
      ? this.call('deck', dir, now)
      : this.call('deck', dir, now, timeZone)
  }

  profile(now: string, timeZone?: string): Promise<ProfileSummary> {
    return timeZone === undefined ? this.call('profile', now) : this.call('profile', now, timeZone)
  }

  profileHistory(cursor: string | null, limit: number, timeZone?: string): Promise<HistoryPage> {
    return timeZone === undefined
      ? this.call('profileHistory', cursor, limit)
      : this.call('profileHistory', cursor, limit, timeZone)
  }

  reviewQueue(now: string, timeZone?: string): Promise<ReviewQueue> {
    return timeZone === undefined
      ? this.call('reviewQueue', now)
      : this.call('reviewQueue', now, timeZone)
  }

  subscribe(listener: (event: IndexEvent) => void): () => void {
    const subscription = (event: IndexEvent) => {
      listener(event)
    }
    if (this.closed === null) this.listeners.add(subscription)
    return () => {
      this.listeners.delete(subscription)
    }
  }

  dispose(): void {
    if (this.closed !== null) return
    this.closed = new VaultFsError('unavailable', undefined, { detail: 'the index was closed' })
    clearInterval(this.pingTimer)
    this.worker.terminate()
    this.rejectAll(this.closed)
    this.listeners.clear()
  }

  // ---- plumbing ---------------------------------------------------------------------------

  private call<M extends IndexMethod>(method: M, ...args: MethodArgs<M>): Promise<MethodResult<M>> {
    if (this.closed !== null) return Promise.reject(this.closed)
    if (this.failure !== null) return Promise.reject(this.failure)
    // A rebuild is an action, not a question: each one is asked for.
    if (method === 'rebuild') return this.send(method, args)
    const key = JSON.stringify([method, args])
    const joined = this.inFlight.get(key)
    if (joined !== undefined) return joined.answer as Promise<MethodResult<M>>
    const answer = this.send(method, args)
    // `tree` answers from the listing while the opening scan reads the notes.
    this.inFlight.set(key, { answer, beforeOpen: !this.opened && method !== 'tree' })
    const forget = () => {
      if (this.inFlight.get(key)?.answer === answer) this.inFlight.delete(key)
    }
    answer.then(forget, forget)
    return answer
  }

  private send<M extends IndexMethod>(method: M, args: MethodArgs<M>): Promise<MethodResult<M>> {
    const id = this.nextId++
    return new Promise<MethodResult<M>>((resolve, reject) => {
      this.pending.set(id, {
        method,
        resolve: (value) => {
          resolve(value as MethodResult<M>)
        },
        reject,
      })
      this.worker.postMessage({ kind: 'call', id, method, args } satisfies IndexRequest)
    })
  }

  private ping(): void {
    if (Date.now() - this.lastHeard > this.unresponsiveAfterMs) {
      this.crash('the index worker stopped answering')
      return
    }
    this.worker.postMessage({ kind: 'ping', id: this.nextId++ } satisfies IndexRequest)
  }

  private receive(data: unknown): void {
    if (this.closed !== null || this.failure !== null) return
    this.lastHeard = Date.now()
    const parsed = replySchema.safeParse(data)
    if (!parsed.success) {
      this.crash('the index worker sent a message this page does not understand')
      return
    }
    const reply = parsed.data
    switch (reply.kind) {
      case 'pong':
        return
      case 'event':
        this.current = toStatus(reply.status)
        if (this.changes({ changed: reply.changed, status: this.current })) this.forgetInFlight()
        if (this.current.phase === 'ready') this.opened = true
        this.emit({ changed: reply.changed, status: this.current })
        return
      case 'failure': {
        const pending = this.pending.get(reply.id)
        this.pending.delete(reply.id)
        pending?.reject(fromWireError(reply.error))
        return
      }
      case 'result': {
        const pending = this.pending.get(reply.id)
        if (pending === undefined) return
        this.pending.delete(reply.id)
        const checked = resultSchemas[pending.method].safeParse(reply.value)
        if (checked.success) pending.resolve(reply.value)
        else pending.reject(new IndexWorkerError(`malformed ${pending.method} result`))
      }
    }
  }

  private emit(event: IndexEvent): void {
    for (const listener of [...this.listeners]) {
      try {
        listener({ changed: [...event.changed], status: { ...event.status } })
      } catch (error) {
        ;(globalThis as { reportError?: (error: unknown) => void }).reportError?.(error)
      }
    }
  }

  /** The index reported a change: calls made from now on are asked anew (see inFlight). */
  private forgetInFlight(): void {
    const opening = !this.opened && this.current.phase === 'ready'
    for (const [key, call] of this.inFlight) {
      if (!(opening && call.beforeOpen)) this.inFlight.delete(key)
    }
  }

  private rejectAll(error: Error): void {
    this.inFlight.clear()
    const pending = [...this.pending.values()]
    this.pending.clear()
    for (const call of pending) call.reject(error)
  }

  private crash(message: string): void {
    if (this.closed !== null || this.failure !== null) return
    this.failure = new IndexWorkerError(message)
    clearInterval(this.pingTimer)
    this.worker.terminate()
    this.current = {
      phase: 'error',
      indexed: this.current.indexed,
      total: this.current.total,
      error: message,
      errorCode: 'worker',
    }
    this.rejectAll(this.failure)
    this.emit({ changed: [''], status: this.current })
  }
}

/**
 * A vault index running in a dedicated worker, for the vault with `vaultId` in this browser.
 * Lifecycle: create one per opened vault; when the vault is replaced (its watch reports ['']) or
 * the status turns to an error with code 'unavailable' or 'worker', dispose it and create a new
 * one for the vault now open. dispose() stops the worker and rejects every pending call.
 */
export function createIndexClient(options: IndexClientOptions): VaultIndexHandle {
  return new IndexClient(options)
}
