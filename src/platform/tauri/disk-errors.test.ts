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
    expect(diskErrorFromMessage(message).code).toBe(code)
  })

  it('reads an Error the same way as its message', () => {
    expect(diskErrorFromMessage(new Error('x (os error 2)')).code).toBe('not-found')
  })
})
