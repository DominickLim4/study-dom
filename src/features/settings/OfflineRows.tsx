import { Download, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { GroupStatus } from '@/service-worker/protocol'
import { Button, MenuItem, Meter, MoreMenu, Notice } from '@/ui'
import { formatBytes } from './format'
import { offlineSettingsStrings as text } from './offline-strings'
import { SettingRow } from './SettingRow'
import './offline.css'

export interface OfflineDownload {
  status: 'running' | 'done' | 'cancelled' | 'failed'
  loaded: number
  total: number
}

/** The app's offline use and updates, as the app shell hands them to the settings. */
export interface OfflineControls {
  support: 'off' | 'starting' | 'on' | 'failed'
  /** What is cached per part of the app; null until asked (or when the browser did not say). */
  groups: readonly GroupStatus[] | null
  download: OfflineDownload | null
  update: 'none' | 'available' | 'applying' | 'blocked' | 'reloading'
  newVersion: string | null
  refresh: () => void
  downloadAll: () => void
  cancelDownload: () => void
  clearCache: () => Promise<boolean>
  applyUpdate: () => void
}

export const NO_OFFLINE: OfflineControls = {
  support: 'off',
  groups: null,
  download: null,
  update: 'none',
  newVersion: null,
  refresh: () => undefined,
  downloadAll: () => undefined,
  cancelDownload: () => undefined,
  clearCache: () => Promise.resolve(false),
  applyUpdate: () => undefined,
}

function groupState(group: GroupStatus): string {
  if (group.cachedFiles >= group.files) return text.downloaded
  if (group.cachedFiles === 0) return text.notYet
  return text.partly(formatBytes(group.cachedBytes), formatBytes(group.bytes))
}

/** Configurações › Dados: what is kept for offline use, downloading the rest, clearing it. */
export function OfflineRow({ controls }: { controls: OfflineControls }) {
  const { support, groups, download, refresh } = controls
  const [cleared, setCleared] = useState<boolean | null>(null)
  useEffect(() => {
    if (support === 'on') refresh()
  }, [support, refresh])

  const missing =
    groups === null ? null : groups.reduce((sum, group) => sum + group.bytes - group.cachedBytes, 0)
  const running = download?.status === 'running'

  return (
    <SettingRow title={text.title} text={text.text}>
      <dl className="settings-facts">
        <div>
          <dt>{text.status}</dt>
          <dd>{text.states[support]}</dd>
        </div>
        {support === 'on' ? (
          <div className="settings-fact-block">
            <dt>{text.parts}</dt>
            <dd>
              {groups === null ? (
                text.measuring
              ) : (
                <ul className="settings-offline-parts">
                  {groups.map((group) => (
                    <li key={group.group}>
                      <span>{text.groups[group.group]}</span>
                      <span className="ui-num">
                        {formatBytes(group.bytes)} · {groupState(group)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </dd>
          </div>
        ) : null}
      </dl>
      {support === 'on' && missing !== null ? (
        <p className="settings-muted">
          {missing > 0 ? text.missing(formatBytes(missing)) : text.allThere}
        </p>
      ) : null}
      {support === 'on' && running ? (
        <div className="settings-offline-progress">
          <span className="ui-num">
            {text.progress(formatBytes(download.loaded), formatBytes(download.total))}
          </span>
          <Meter
            label={text.progressLabel}
            value={download.loaded}
            max={download.total}
            valueText={text.progress(formatBytes(download.loaded), formatBytes(download.total))}
          />
        </div>
      ) : null}
      {support === 'on' ? (
        <div className="settings-actions">
          {running ? (
            <Button variant="secondary" onClick={controls.cancelDownload}>
              {text.cancel}
            </Button>
          ) : missing !== null && missing > 0 ? (
            <Button
              variant="secondary"
              icon={<Download aria-hidden="true" />}
              onClick={() => {
                setCleared(null)
                controls.downloadAll()
              }}
            >
              {text.downloadAll(formatBytes(missing))}
            </Button>
          ) : null}
          <MoreMenu label={text.more}>
            <MenuItem
              icon={<Trash2 aria-hidden="true" />}
              disabled={running}
              onSelect={() => {
                void controls.clearCache().then(setCleared)
              }}
            >
              {text.clear}
            </MenuItem>
          </MoreMenu>
        </div>
      ) : null}
      {support === 'on' && !running && download !== null && download.status !== 'running' ? (
        <Notice
          tone={download.status === 'done' ? 'positive' : 'warning'}
          role={download.status === 'failed' ? 'alert' : 'status'}
        >
          {download.status === 'done'
            ? text.done
            : download.status === 'cancelled'
              ? text.cancelled
              : text.failed}
        </Notice>
      ) : null}
      {cleared === null ? null : (
        <Notice tone={cleared ? 'positive' : 'negative'} role={cleared ? 'status' : 'alert'}>
          {cleared ? text.cleared : text.clearFailed}
        </Notice>
      )}
      {support === 'on' ? <p className="settings-muted">{text.clearNote}</p> : null}
      <p className="settings-muted">{text.install}</p>
    </SettingRow>
  )
}

/** Configurações › Sobre: whether a newer version waits, with the action that applies it. */
export function UpdateStatus({ controls }: { controls: OfflineControls }) {
  const { update, newVersion, support } = controls
  if (support !== 'on') return <p className="settings-muted">{text.update.unsupported}</p>
  if (update === 'none') return <p className="settings-muted">{text.update.current}</p>
  const busy = update === 'applying' || update === 'reloading'
  return (
    <>
      <p>
        {update === 'available'
          ? text.update.available(newVersion)
          : update === 'blocked'
            ? text.update.blocked
            : text.update.applying}
      </p>
      <Button variant="primary" busy={busy} disabled={busy} onClick={controls.applyUpdate}>
        {text.update.action}
      </Button>
    </>
  )
}
