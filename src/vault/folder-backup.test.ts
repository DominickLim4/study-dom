import { describe, expect, it } from 'vitest'
import {
  BACKUP_KEEP,
  backupFileName,
  backupsToRemove,
  isBackupDue,
  isBackupFileName,
} from './folder-backup'

// Two origins may write into one folder (two computers sharing a synced folder, or Chrome and
// Edge, each with a vault of its own): a copy's name says which vault it is a copy of.
const VAULT = '01JV8Z3K5Q7W9XA2B4C6D8E0FG'
const OTHER = '01JV8Z3K5Q7W9XA2B4C6D8E0HK'

describe('the name of a folder copy', () => {
  it('is study-dom-<last 8 characters of the vault id, lower case>-YYYY-MM-DD.zip on the local day', () => {
    expect(backupFileName(VAULT, new Date(2026, 11, 6, 23, 59))).toBe(
      'study-dom-c6d8e0fg-2026-12-06.zip',
    )
    expect(backupFileName(VAULT, new Date(2027, 0, 9, 0, 5))).toBe(
      'study-dom-c6d8e0fg-2027-01-09.zip',
    )
    expect(backupFileName(OTHER, new Date(2026, 11, 6))).toBe('study-dom-c6d8e0hk-2026-12-06.zip')
  })

  it('refuses a vault id that is not one', () => {
    for (const id of ['', 'abc', '../../x', `${VAULT}x`, VAULT.toLowerCase()]) {
      expect(() => backupFileName(id, new Date(2026, 11, 6)), id).toThrow(RangeError)
    }
  })

  it('is recognised only when it matches the pattern exactly, for this vault', () => {
    expect(isBackupFileName('study-dom-c6d8e0fg-2026-12-06.zip', VAULT)).toBe(true)
    for (const other of [
      // Another vault's copy, and the name copies had before they said whose they were.
      'study-dom-c6d8e0hk-2026-12-06.zip',
      'study-dom-2026-12-06.zip',
      'study-dom-C6D8E0FG-2026-12-06.zip',
      'study-dom-export-2026-12-06.zip',
      'Study-Dom-c6d8e0fg-2026-12-06.zip',
      'study-dom-c6d8e0fg-2026-12-06.ZIP',
      'study-dom-c6d8e0fg-2026-12-06.zip.tmp',
      'study-dom-c6d8e0fg-2026-12-06 (1).zip',
      ' study-dom-c6d8e0fg-2026-12-06.zip',
      'study-dom-c6d8e0fg-2026-12-06.zip ',
      'xstudy-dom-c6d8e0fg-2026-12-06.zip',
      'study-dom-c6d8e0fg-2026-12-6.zip',
      'study-dom-c6d8e0fg-26-12-06.zip',
      'study-dom-c6d8e0fg-2026-13-01.zip',
      'study-dom-c6d8e0fg-2026-02-30.zip',
      'study-dom-c6d8e0fg-2026-00-10.zip',
      'study-dom-c6d8e0fg-２０２６-12-06.zip',
      'notas.txt',
      '',
    ]) {
      expect(isBackupFileName(other, VAULT), other).toBe(false)
    }
  })
})

describe('which copies to remove', () => {
  const day = (n: number, tag = 'c6d8e0fg') =>
    `study-dom-${tag}-2026-11-${String(n).padStart(2, '0')}.zip`

  it(`keeps the ${String(BACKUP_KEEP)} most recent copies and removes the older ones`, () => {
    const names = Array.from({ length: 13 }, (_, i) => day(i + 1))
    expect(backupsToRemove(names, VAULT, day(13))).toEqual([day(3), day(2), day(1)])
  })

  it('never names a file that does not match the pattern, however old it looks', () => {
    const names = [
      ...Array.from({ length: 12 }, (_, i) => day(i + 10)),
      'study-dom-export-2020-01-01.zip',
      'study-dom-c6d8e0fg-2020-01-01.zip.tmp',
      'Study-Dom-c6d8e0fg-2020-01-01.zip',
      'notas.txt',
      'study-dom-c6d8e0fg-2020-02-31.zip',
    ]
    expect(backupsToRemove(names, VAULT, day(21))).toEqual([day(11), day(10)])
  })

  it("counts and removes only this vault's copies, never another vault's", () => {
    const mine = Array.from({ length: 11 }, (_, i) => day(i + 10))
    const theirs = Array.from({ length: 15 }, (_, i) => day(i + 1, 'c6d8e0hk'))
    expect(backupsToRemove([...theirs, ...mine], VAULT, day(20))).toEqual([day(10)])
    expect(backupsToRemove([...theirs, ...mine], OTHER, day(15, 'c6d8e0hk'))).toEqual([
      day(5, 'c6d8e0hk'),
      day(4, 'c6d8e0hk'),
      day(3, 'c6d8e0hk'),
      day(2, 'c6d8e0hk'),
      day(1, 'c6d8e0hk'),
    ])
  })

  it('never removes a copy named the old way, without the vault', () => {
    const old = Array.from(
      { length: 20 },
      (_, i) => `study-dom-2026-10-${String(i + 1).padStart(2, '0')}.zip`,
    )
    expect(backupsToRemove([...old, day(1)], VAULT, day(1))).toEqual([])
  })

  it('removes nothing while there are no more than the copies to keep', () => {
    const names = Array.from({ length: BACKUP_KEEP }, (_, i) => day(i + 1))
    expect(backupsToRemove(names, VAULT, day(10))).toEqual([])
  })

  it('never removes the copy just written, even when files dated later crowd it out', () => {
    const future = Array.from(
      { length: 12 },
      (_, i) => `study-dom-c6d8e0fg-2099-01-${String(i + 1).padStart(2, '0')}.zip`,
    )
    // The one just written counts as one of the ten kept.
    expect(backupsToRemove([...future, day(6)], VAULT, day(6))).toEqual([
      'study-dom-c6d8e0fg-2099-01-03.zip',
      'study-dom-c6d8e0fg-2099-01-02.zip',
      'study-dom-c6d8e0fg-2099-01-01.zip',
    ])
  })

  it('ignores repeated names', () => {
    expect(backupsToRemove([day(1), day(1)], VAULT, day(1))).toEqual([])
  })
})

describe('whether a copy is due', () => {
  const at = (d: number, h = 12) => new Date(2026, 11, d, h)

  it('is due when there was never a copy', () => {
    expect(isBackupDue(null, at(6), 'daily')).toBe(true)
    expect(isBackupDue(null, at(6), 'weekly')).toBe(true)
  })

  it('daily: once per calendar day', () => {
    expect(isBackupDue(at(6, 1), at(6, 23), 'daily')).toBe(false)
    expect(isBackupDue(at(5, 23), at(6, 0), 'daily')).toBe(true)
  })

  it('weekly: seven calendar days after the last copy', () => {
    expect(isBackupDue(at(1), at(7), 'weekly')).toBe(false)
    expect(isBackupDue(at(1, 23), at(8, 0), 'weekly')).toBe(true)
  })

  it('is due when the last copy is dated after now (the clock went back)', () => {
    expect(isBackupDue(at(9), at(6), 'daily')).toBe(true)
    expect(isBackupDue(at(9), at(6), 'weekly')).toBe(true)
  })
})
