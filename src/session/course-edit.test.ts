import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultPath } from '@/platform/types'
import { createCourseEditor } from './course-edit'
import { createPendingWrites } from './pending'

const DIR = 'courses/Heaps'
const COURSE = `${DIR}/course.md`
const LESSON = `${DIR}/01-a.md`

async function setup() {
  const fs = createMemoryVaultFS()
  await fs.write(COURSE, '---\ntype: course\nid: C1\ntitle: Heaps\n---\n## Um\n\n- [[01-a|A]]\n')
  await fs.write(LESSON, '---\ntype: lesson\nid: L1\ncourse: C1\ntitle: A\n---\nTexto.\n')
  const pending = createPendingWrites()
  const flushed: VaultPath[] = []
  const editor = createCourseEditor(
    {
      vaultFs: () => fs,
      flushPending: (path) => {
        if (path !== undefined) flushed.push(path)
        return pending.flush(path)
      },
    },
    DIR,
  )
  return { fs, pending, flushed, editor }
}

describe('course editor of the session', () => {
  it('saves open editors of course.md and the lesson before writing', async () => {
    const { fs, pending, flushed, editor } = await setup()
    let saves = 0
    pending.register(LESSON, async () => {
      saves++
      await fs.write(LESSON, '---\ntype: lesson\nid: L1\ncourse: C1\ntitle: A\n---\nDigitado.\n')
      return true
    })
    const result = await editor.renameLesson({ target: '01-a', title: 'Aula A', path: LESSON })
    expect(result).toMatchObject({ kind: 'saved', lesson: LESSON })
    expect(saves).toBe(1)
    expect(flushed).toEqual([COURSE, LESSON])
    expect((await fs.readText(LESSON)).text).toBe(
      '---\ntype: lesson\nid: L1\ncourse: C1\ntitle: "Aula A"\n---\nDigitado.\n',
    )
  })

  it('writes nothing while an open editor cannot save', async () => {
    const { fs, pending, editor } = await setup()
    pending.register(COURSE, () => Promise.resolve(false))
    const before = (await fs.readText(COURSE)).text
    expect(await editor.addModule({ name: 'Dois', position: 1 })).toEqual({
      kind: 'refused',
      reason: 'unsaved',
    })
    expect(await editor.addLesson({ title: 'B', module: 0, position: 1 })).toEqual({
      kind: 'refused',
      reason: 'unsaved',
    })
    expect((await fs.readText(COURSE)).text).toBe(before)
    expect((await fs.list(DIR)).map((entry) => entry.path).sort()).toEqual([LESSON, COURSE])
  })

  it('reaches every operation of the course', async () => {
    const { editor } = await setup()
    expect(await editor.addModule({ name: 'Dois', position: 1 })).toMatchObject({ kind: 'saved' })
    expect(await editor.renameModule({ index: 1, name: 'Segundo' })).toMatchObject({
      kind: 'saved',
    })
    const added = await editor.addLesson({ title: 'B', module: 1, position: 0 })
    expect(added).toMatchObject({ kind: 'saved', target: '02-b' })
    expect(await editor.moveLesson({ target: '02-b', module: 0, position: 0 })).toMatchObject({
      kind: 'saved',
    })
    expect(await editor.moveModule({ from: 1, to: 0 })).toMatchObject({ kind: 'saved' })
    const removed = await editor.removeLesson({ target: '02-b', path: `${DIR}/02-b.md` })
    if (removed.kind !== 'saved') throw new Error(removed.kind)
    expect(await editor.undoRemoveLesson(removed.undo)).toMatchObject({ kind: 'saved' })
    expect(await editor.removeModule({ index: 0 })).toMatchObject({ kind: 'saved', into: -1 })
    expect(await editor.updateInfo({ title: 'Heaps 2' })).toMatchObject({ kind: 'saved' })
    expect(
      await editor.linkLesson({ path: `${DIR}/nada.md`, title: 'X', module: -1, position: 0 }),
    ).toMatchObject({ kind: 'missing' })
    expect(await editor.storeImage(new Uint8Array([1]), 'x.png')).toEqual({
      kind: 'refused',
      reason: 'content',
    })
  })
})
