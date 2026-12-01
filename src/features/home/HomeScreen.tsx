import { Download } from 'lucide-react'
import { useEffect, useState, type Ref } from 'react'
import { useOpenVault, useSession, useSessionSnapshot, useVaultStats } from '@/session'
import { Button, Notice, Panel } from '@/ui'
import { greetingFact, salutation } from './greeting'
import { homeStrings as text } from './strings'
import './home.css'

const fullDate = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})
const shortDate = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})
const dateTime = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})
const count = new Intl.NumberFormat('pt-BR')

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** The clock the greeting reads, refreshed each minute so it follows the time of day. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date())
    }, 60_000)
    return () => {
      clearInterval(timer)
    }
  }, [])
  return now
}

export interface HomeScreenProps {
  headingRef?: Ref<HTMLHeadingElement>
}

/** Início: the greeting states today's fact from the vault; nothing here is invented. */
export function HomeScreen({ headingRef }: HomeScreenProps) {
  const vault = useOpenVault()
  const stats = useVaultStats()
  const { lastExportAt, persistence } = useSessionSnapshot()
  const now = useNow()

  const fact =
    stats.status === 'ready'
      ? greetingFact({ contentFiles: stats.value.contentFiles, lastExportAt }, now)
      : null

  return (
    <div className="home">
      <header className="home-greeting">
        <h1 ref={headingRef} tabIndex={-1}>
          {salutation(now)}
          {fact === null ? null : <> {fact}</>}
        </h1>
        <p className="home-date">{capitalize(fullDate.format(now))}</p>
      </header>

      <div className="home-grid">
        <Panel title={text.vaultTitle} className="home-panel">
          <dl className="home-facts">
            <div>
              <dt>{text.createdAt}</dt>
              <dd>{shortDate.format(new Date(vault.info.createdAt))}</dd>
            </div>
            <div>
              <dt>{text.location}</dt>
              <dd>{text.here}</dd>
            </div>
            <div>
              <dt>{text.contents}</dt>
              <dd className="ui-num">
                {stats.status === 'ready'
                  ? stats.value.contentFiles === 0
                    ? text.noFiles
                    : `${count.format(stats.value.contentFiles)} ${stats.value.contentFiles === 1 ? 'arquivo' : 'arquivos'}`
                  : '—'}
              </dd>
            </div>
            <div>
              <dt>{text.storage}</dt>
              <dd>{text.persistence[persistence]}</dd>
            </div>
          </dl>
        </Panel>

        <Panel title={text.backupTitle} className="home-panel">
          <dl className="home-facts">
            <div>
              <dt>{text.lastExport}</dt>
              <dd className="ui-num">
                {lastExportAt === null ? text.never : dateTime.format(lastExportAt)}
              </dd>
            </div>
          </dl>
          <p className="home-muted">{text.backupText}</p>
          <ExportAction />
        </Panel>
      </div>
    </div>
  )
}

function ExportAction() {
  const session = useSession()
  const { task } = useSessionSnapshot()
  const [outcome, setOutcome] = useState<{ ok: boolean; message: string } | null>(null)

  async function run() {
    setOutcome(null)
    const result = await session.exportArchive()
    setOutcome(
      result.ok
        ? { ok: true, message: text.exported(result.fileName) }
        : { ok: false, message: text.exportFailed },
    )
  }

  return (
    <div className="home-action">
      <Button
        variant="primary"
        icon={<Download aria-hidden="true" />}
        busy={task === 'exporting'}
        disabled={task !== null}
        onClick={() => {
          void run()
        }}
      >
        {text.exportAction}
      </Button>
      {outcome === null ? null : (
        <Notice tone={outcome.ok ? 'positive' : 'negative'} role={outcome.ok ? 'status' : 'alert'}>
          {outcome.message}
        </Notice>
      )}
    </div>
  )
}
