import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FACES, FACE_IDS, faceFor, facesFor, isFaceId, type FaceInfo } from './faces'

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8')
const facesCss = read('./faces.css')
const fontsCss = read('./fonts.css')
const tokensCss = read('./tokens.css')
const registry = read('./faces.ts')
const packageJson = JSON.parse(read('../../package.json')) as {
  dependencies: Record<string, string>
}

/** The family stack of a face, as faces.css (or tokens.css, for --font-serif) writes it. */
function stackOf(id: string): string {
  const value = new RegExp(`--face-${id}:\\s*([^;]+);`, 'u').exec(facesCss)?.[1]?.trim() ?? ''
  if (value === 'var(--font-serif)') {
    return /--font-serif:\s*([^;]+);/u.exec(tokensCss)?.[1]?.trim() ?? ''
  }
  return value
}

const lazy = FACES.filter((face: FaceInfo) => face.id !== 'jost')

describe('the faces', () => {
  it('names each face once, by a font id the vault accepts', () => {
    expect(new Set(FACE_IDS).size).toBe(FACES.length)
    for (const id of FACE_IDS) expect(id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u)
    expect(isFaceId('caveat')).toBe(true)
    expect(isFaceId('comic-sans')).toBe(false)
  })

  it('offers each role only the faces made for it', () => {
    expect(facesFor('interface').map((face) => face.id)).toEqual([
      'jost',
      'bricolage',
      'nunito',
      'quicksand',
      'fredoka',
    ])
    expect(facesFor('text').map((face) => face.id)).not.toContain('caveat')
    expect(facesFor('text').map((face) => face.id)).not.toContain('dm-serif')
    expect(facesFor('title')).toHaveLength(FACES.length)
    expect(faceFor('title', 'caveat')).toBe('caveat')
    expect(faceFor('text', 'caveat')).toBeNull()
    expect(faceFor('interface', 'cormorant')).toBeNull()
    expect(faceFor('title', 'papyrus')).toBeNull()
    expect(faceFor('title', 42)).toBeNull()
  })

  it('has the three moods the creator groups by, each with faces', () => {
    for (const mood of ['cute', 'elegant', 'hand'] as const) {
      expect(
        FACES.some((face: FaceInfo) => face.mood === mood),
        mood,
      ).toBe(true)
    }
    expect(FACES.filter((face: FaceInfo) => face.mood === 'cute').map((face) => face.id)).toEqual([
      'nunito',
      'quicksand',
      'fredoka',
      'comfortaa',
    ])
    expect(FACES.filter((face: FaceInfo) => face.mood === 'hand').map((face) => face.id)).toEqual([
      'caveat',
    ])
  })

  it('keeps figures tabular: a face without its own draws its digits from Jost', () => {
    for (const face of FACES as readonly FaceInfo[]) {
      const stack = stackOf(face.id)
      expect(stack, face.id).not.toBe('')
      if (face.figures === 'study') expect(stack.startsWith("'Study Figures'"), face.id).toBe(true)
    }
  })

  it('gives every face loaded on demand a fallback with its metrics, next in its stack', () => {
    for (const face of lazy) {
      const fallback = `${face.name} Fallback`
      expect(stackOf(face.id), face.id).toContain(`'${fallback}'`)
      const start = fontsCss.indexOf(`font-family: '${fallback}';`)
      const rule = start < 0 ? '' : fontsCss.slice(start, fontsCss.indexOf('}', start))
      expect(rule, face.id).toMatch(/src: local\(/u)
      expect(rule, face.id).toMatch(/size-adjust: \d+(\.\d+)?%/u)
      expect(rule, face.id).toMatch(/ascent-override: \d+(\.\d+)?%/u)
      expect(rule, face.id).toMatch(/descent-override: \d+(\.\d+)?%/u)
      // Never a downloaded file: a fallback must cost nothing.
      expect(rule, face.id).not.toMatch(/url\(/u)
    }
  })

  it('tunes every face for each role it has', () => {
    for (const face of FACES as readonly FaceInfo[]) {
      if (face.roles.includes('title')) {
        expect(facesCss, face.id).toMatch(new RegExp(`\\[data-title-face='${face.id}'\\]`, 'u'))
      }
      if (face.roles.includes('text')) {
        expect(facesCss, face.id).toMatch(new RegExp(`\\[data-text-face='${face.id}'\\]`, 'u'))
      }
      if (face.roles.includes('interface') && face.id !== 'jost') {
        expect(facesCss, face.id).toMatch(
          new RegExp(`:root\\[data-ui-face='${face.id}'\\]\\s*\\{[^}]*--font-sans`, 'u'),
        )
      }
    }
  })

  it('loads every face but Jost on demand, from a bundled package with an open licence', () => {
    // Nothing of the faces is imported statically by fonts.css but Jost and the code face.
    const staticImports = [...fontsCss.matchAll(/@import '([^']+)'/gu)].map((match) => match[1])
    expect(staticImports.every((path) => /\/(jost|jetbrains-mono)\//u.test(path ?? ''))).toBe(true)
    const loaded = [...registry.matchAll(/import\('(@fontsource[^']+)'\)/gu)].map(
      (match) => match[1] ?? '',
    )
    const packages = new Set(loaded.map((path) => path.split('/').slice(0, 2).join('/')))
    expect(packages.size).toBe(lazy.length)
    for (const name of packages) {
      expect(packageJson.dependencies[name], name).toBeDefined()
      const meta = JSON.parse(read(`../../node_modules/${name}/package.json`)) as {
        license: string
      }
      expect(meta.license, name).toBe('OFL-1.1')
    }
  })
})
