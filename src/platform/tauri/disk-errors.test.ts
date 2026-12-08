import { describe, expect, it } from 'vitest'
import { diskErrorFromMessage } from './disk-errors'

describe('file system plugin errors', () => {
  it.each([
    [
      'failed to open file at path: C:/v/a.md with error: O sistema não pode encontrar o arquivo especificado. (os error 2)',
      'not-found',
    ],
    ['failed to read directory at path: C:/v/x with error: (os error 3)', 'not-found'],
    [
      'failed to create directory at path: C:/v/n with error: Não é possível criar um arquivo já existente. (os error 183)',
      'exists',
    ],
    [
      'failed to rename old path: a to new path: b with error: Acesso negado. (os error 5)',
      'denied',
    ],
    ['failed to rename old path: a to new path: b with error: (os error 32)', 'busy'],
    [
      'failed to write file with error: Não há espaço suficiente no disco. (os error 112)',
      'no-space',
    ],
    ['forbidden path: C:/Windows/win.ini', 'denied'],
    ['something else entirely', 'other'],
  ])('reads "%s" as %s', (message, code) => {
    expect(diskErrorFromMessage(message, 'windows').code).toBe(code)
  })

  it('reads an Error the same way as its message', () => {
    expect(diskErrorFromMessage(new Error('x (os error 2)'), 'windows').code).toBe('not-found')
  })
})

describe('file system plugin errors on a Mac', () => {
  it.each([
    [
      'failed to open file at path: /Users/ana/Estudos/a.md with error: No such file or directory (os error 2)',
      'not-found',
    ],
    ['failed to read directory with error: Not a directory (os error 20)', 'not-found'],
    ['File exists (os error 17)', 'exists'],
    ['failed to remove with error: Directory not empty (os error 66)', 'exists'],
    ['failed to open file with error: Permission denied (os error 13)', 'denied'],
    ['failed to rename with error: Operation not permitted (os error 1)', 'denied'],
    ['Resource busy (os error 16)', 'busy'],
    ['failed to write file with error: No space left on device (os error 28)', 'no-space'],
    ['Disc quota exceeded (os error 69)', 'no-space'],
    // A pen drive (FAT32, exFAT) lacks some of what APFS does.
    ['failed to rename with error: Operation not supported (os error 45)', 'unsupported'],
    ['Operation not supported on socket (os error 102)', 'unsupported'],
    ['forbidden path: /etc/hosts', 'denied'],
    // The numbers Windows gives other meanings to: 5 is an input/output error here, 32 a broken
    // pipe, 3 no such process.
    ['Input/output error (os error 5)', 'other'],
    ['Broken pipe (os error 32)', 'other'],
    ['(os error 3)', 'other'],
  ])('reads "%s" as %s', (message, code) => {
    expect(diskErrorFromMessage(message, 'macos').code).toBe(code)
  })
})
