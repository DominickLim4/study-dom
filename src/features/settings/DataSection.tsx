import { Download, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import {
  useOpenVault,
  useSession,
  useSessionSnapshot,
  useStorageEstimate,
  useVaultStats,
} from '@/session'
import { Button, MenuItem, Meter, MoreMenu, Notice } from '@/ui'
import { FolderCopy } from './FolderCopy'
import { formatBytes, formatCount, formatDate, formatDateTime } from './format'
import { ImportVault, type ImportVaultHandle } from './ImportVault'
import { OfflineRow, type OfflineControls } from './OfflineRows'
import { SettingRow } from './SettingRow'
import { VaultFolderRow } from './VaultFolderChooser'
import { exportFailureMessage, settingsStrings } from './strings'

const text = settingsStrings.data

export function DataSection({
  offline,
  healthHref,
}: {
  offline: OfflineControls
  /** The address of Saúde dos dados; without it the row is left out. */
  healthHref?: string
}) {
  // On the computer the vault is a folder the person picked: no browser storage to explain, no
  // copies into another folder and no offline download (the app's files are already there).
  const onComputer = useSession().vaultFolders() !== null
  const health =
    healthHref === undefined ? null : (
      <SettingRow title={text.healthTitle} text={text.healthText}>
        <div>
          <a className="ui-button" data-variant="secondary" href={healthHref}>
            <span className="ui-button-label">{text.healthOpen}</span>
          </a>
        </div>
      </SettingRow>
    )
  if (onComputer) {
    return (
      <>
        <SettingRow title={text.folderTitle} text={text.folderText}>
          <VaultFolderRow />
        </SettingRow>
        <SettingRow title={text.exportTitle} text={text.exportTextFolder}>
          <ExportVault />
        </SettingRow>
        {health}
        <SettingRow title={text.usageTitle} text={text.sizeText}>
          <Usage site={false} />
        </SettingRow>
        <SettingRow title={text.vaultTitle} text={text.vaultText}>
          <VaultFacts />
        </SettingRow>
      </>
    )
  }
  return (
    <>
      <SettingRow title={text.exportTitle} text={text.exportText}>
        <ExportVault />
      </SettingRow>
      <FolderCopy />
      {health}
      <SettingRow title={text.whereTitle} text={text.whereText}>
        <p>{text.whereBody}</p>
        <Notice tone="warning" role="none">
          {text.whereCaution}
        </Notice>
      </SettingRow>
      <SettingRow title={text.usageTitle} text={text.usageText}>
        <Usage site />
      </SettingRow>
      <SettingRow title={text.vaultTitle} text={text.vaultText}>
        <VaultFacts />
      </SettingRow>
      <OfflineRow controls={offline} />
    </>
  )
}

/** The vault's size and, in the browser (`site`), the site's storage and its persistence. */
function Usage({ site }: { site: boolean }) {
  const stats = useVaultStats()
  // A change to the vault changes the site's usage too.
  const estimate = useStorageEstimate(stats)
  const { persistence } = useSessionSnapshot()
  const session = useSession()

  return (
    <>
      <dl className="settings-facts">
        <div>
          <dt>{text.vaultSize}</dt>
          <dd className="ui-num">
            {stats.status === 'loading' ? text.measuring : null}
            {stats.status === 'error' ? text.measureFailed : null}
            {stats.status === 'ready'
              ? `${formatCount(stats.value.files, 'arquivo', 'arquivos')}, ${formatBytes(stats.value.bytes)}`
              : null}
          </dd>
        </div>
        {site ? (
          <>
            <div className="settings-fact-block">
              <dt>{text.siteUsage}</dt>
              <dd>
                {estimate.status === 'loading' ? text.measuring : null}
                {estimate.status === 'error' ||
                (estimate.status === 'ready' && estimate.value === null)
                  ? text.usageUnknown
                  : null}
                {estimate.status === 'ready' && estimate.value !== null ? (
                  <>
                    <span className="ui-num">
                      {text.usageOf(
                        formatBytes(estimate.value.usage),
                        formatBytes(estimate.value.quota),
                      )}
                    </span>
                    <Meter
                      label={text.siteUsage}
                      value={estimate.value.usage}
                      max={estimate.value.quota}
                      valueText={text.usageOf(
                        formatBytes(estimate.value.usage),
                        formatBytes(estimate.value.quota),
                      )}
                    />
                  </>
                ) : null}
              </dd>
            </div>
            <div>
              <dt>{text.persistence}</dt>
              <dd>
                <span>{text.persistenceStates[persistence]}</span>
                {persistence === 'not-granted' ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      session.requestPersistence()
                    }}
                  >
                    {text.askPersistence}
                  </Button>
                ) : null}
              </dd>
            </div>
          </>
        ) : null}
      </dl>
      {stats.status === 'ready' && stats.value.exceedsImportLimits ? (
        <Notice tone="warning" role="none">
          {text.overLimits}
        </Notice>
      ) : null}
    </>
  )
}

function ExportVault() {
  const session = useSession()
  const { task, lastExportAt } = useSessionSnapshot()
  const [outcome, setOutcome] = useState<{ ok: boolean; message: string } | null>(null)
  const importer = useRef<ImportVaultHandle>(null)

  async function run() {
    setOutcome(null)
    const result = await session.exportArchive()
    setOutcome(
      result.ok
        ? { ok: true, message: text.exported(result.fileName) }
        : { ok: false, message: exportFailureMessage(result.failure) },
    )
  }

  return (
    <>
      <dl className="settings-facts">
        <div>
          <dt>{text.lastExport}</dt>
          <dd className="ui-num">
            {lastExportAt === null ? text.never : formatDateTime(lastExportAt)}
          </dd>
        </div>
      </dl>
      {/* Restoring a copy is rare and replaces everything: it waits in the "⋯" menu. */}
      <div className="settings-actions">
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
        <MoreMenu label={text.more}>
          <MenuItem
            icon={<Upload aria-hidden="true" />}
            disabled={task !== null}
            onSelect={() => {
              importer.current?.open()
            }}
          >
            {settingsStrings.import.action}
          </MenuItem>
        </MoreMenu>
      </div>
      <ImportVault ref={importer} hideButton />
      {outcome === null ? null : (
        <Notice tone={outcome.ok ? 'positive' : 'negative'} role={outcome.ok ? 'status' : 'alert'}>
          {outcome.message}
        </Notice>
      )}
    </>
  )
}

function VaultFacts() {
  const { info } = useOpenVault()
  return (
    <dl className="settings-facts">
      <div>
        <dt>{text.createdAt}</dt>
        <dd>{formatDate(new Date(info.createdAt))}</dd>
      </div>
      <div>
        <dt>{text.vaultId}</dt>
        <dd className="settings-fact-wrap ui-num">{info.vaultId}</dd>
      </div>
      <div>
        <dt>{text.schema}</dt>
        <dd className="ui-num">{info.schemaVersion}</dd>
      </div>
    </dl>
  )
}
