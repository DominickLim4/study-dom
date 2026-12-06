import { describe, expect, it } from 'vitest'
import {
  BACKUP_KEEP,
  backupFileName,
  backupsToRemove,
  isBackupDue,
  isBackupFileName,
} from './folder-backup'

describe('the name of a folder copy', () => {
  it('is study-dom-YYYY-MM-DD.zip on the local calendar day', () => {
    expect(backupFileName(new Date(2026, 11, 6, 23, 59))).toBe('study-dom-2026-12-06.zip')
    expect(backupFileName(new Date(2027, 0, 9, 0, 5))).toBe('study-dom-2027-01-09.zip')
  })

  it('is recognised only when it matches the pattern exactly', () => {
    expect(isBackupFileName('study-dom-2026-12-06.zip')).toBe(true)
    for (const other of [
      'study-dom-export-2026-12-06.zip',
      'Study-Dom-2026-12-06.zip',
      'study-dom-2026-12-06.ZIP',
      'study-dom-2026-12-06.zip.tmp',
      'study-dom-2026-12-06 (1).zip',
      ' study-dom-2026-12-06.zip',
      'study-dom-2026-12-06.zip ',
      'xstudy-dom-2026-12-06.zip',
      'study-dom-2026-12-6.zip',
      'study-dom-26-12-06.zip',
      'study-dom-2026-13-01.zip',
      'study-dom-2026-02-30.zip',
      'study-dom-2026-00-10.zip',
      'study-dom-２０２６-12-06.zip',
      'notas.txt',
      '',
    ]) {
      expect(isBackupFileName(other), other).toBe(false)
    }
  })
})

describe('which copies to remove', () => {
  const day = (n: number) => `study-dom-2026-11-${String(n).padStart(2, '0')}.zip`

  it(`keeps the ${String(BACKUP_KEEP)} most recent copies and removes the older ones`, () => {
    const names = Array.from({ length: 13 }, (_, i) => day(i + 1))
    expect(backupsToRemove(names, day(13))).toEqual([day(3), day(2), day(1)])
  })

  it('never names a file that does not match the pattern, however old it looks', () => {
    const names = [
      ...Array.from({ length: 12 }, (_, i) => day(i + 10)),
      'study-dom-export-2020-01-01.zip',
      'study-dom-2020-01-01.zip.tmp',
      'Study-Dom-2020-01-01.zip',
      'notas.txt',
      'study-dom-2020-02-31.zip',
    ]
    expect(backupsToRemove(names, day(21))).toEqual([day(11), day(10)])
  })

  it('removes nothing while there are no more than the copies to keep', () => {
    const names = Array.from({ length: BACKUP_KEEP }, (_, i) => day(i + 1))
    expect(backupsToRemove(names, day(10))).toEqual([])
  })

  it('never removes the copy just written, even when files dated later crowd it out', () => {
    const future = Array.from(
      { length: 12 },
      (_, i) => `study-dom-2099-01-${String(i + 1).padStart(2, '0')}.zip`,
    )
    // The one just written counts as one of the ten kept.
    expect(backupsToRemove([...future, day(6)], day(6))).toEqual([
      'study-dom-2099-01-03.zip',
      'study-dom-2099-01-02.zip',
      'study-dom-2099-01-01.zip',
    ])
  })

  it('ignores repeated names', () => {
    expect(backupsToRemove([day(1), day(1)], day(1))).toEqual([])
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
