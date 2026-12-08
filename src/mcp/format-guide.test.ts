import { describe, expect, it } from 'vitest'
import { COURSE_LIMITS } from '@/vault/course-format'
import { activitiesSection } from '@/vault/prompts'
import { readRoadmap } from '@/vault/roadmap-format'
import { OUTLINE_LIMITS } from '@/vault/roadmap-outline'
import { exampleRoadmap, formatGuide } from './format-guide'
import { createRoadmapInput } from './inputs'
import { createRoadmap } from './roadmaps'
import { memoryVault, sourceOf } from './testing/memory-vault'
import { withVault } from './vault'

describe('format_guide', () => {
  it('states the limits the validators use', () => {
    const { text } = formatGuide({ topic: 'all' })
    expect(text).toContain(
      `de ${String(OUTLINE_LIMITS.minBlocks)} a ${String(OUTLINE_LIMITS.maxBlocks)} blocos`,
    )
    expect(text).toContain(`até ${String(COURSE_LIMITS.maxModules)}`)
    expect(text).toContain(activitiesSection())
  })

  it('gives one part on request', () => {
    expect(formatGuide({ topic: 'roadmap' }).text).not.toContain('# Curso')
    expect(formatGuide({ topic: 'course' }).text).not.toContain('# Roadmap')
    expect(formatGuide({}).text).toContain('# Curso')
  })

  it('shows an example create_roadmap accepts and writes as the app reads it', async () => {
    const example = exampleRoadmap()
    const input = createRoadmapInput.parse(example)
    expect(formatGuide({ topic: 'roadmap' }).text).toContain(JSON.stringify(example, null, 2))

    const fs = await memoryVault()
    const result = await withVault(sourceOf(fs), (vault) => createRoadmap(vault, input))
    const read = readRoadmap((await fs.readText(result.path ?? '')).text)
    expect(read.format).toBe('roadmap')
    expect(read.roadmap.nodes.filter((node) => node.kind === 'main')).toHaveLength(
      example.blocks.length,
    )
  })
})
