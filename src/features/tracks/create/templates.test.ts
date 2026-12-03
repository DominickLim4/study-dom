import { describe, expect, it } from 'vitest'
import {
  MAX_ROADMAP_NODES,
  OUTLINE_LIMITS,
  checkRoadmap,
  parseRoadmapOutline,
  planRoadmap,
  readRoadmap,
  sameRoadmap,
} from '@/vault'
import { sizeOf, spineOf } from './model'
import { ROADMAP_TEMPLATES, readTemplate } from './templates'

describe('roadmap templates', () => {
  it('ships between four and six, with distinct ids', () => {
    expect(ROADMAP_TEMPLATES.length).toBeGreaterThanOrEqual(4)
    expect(ROADMAP_TEMPLATES.length).toBeLessThanOrEqual(6)
    expect(new Set(ROADMAP_TEMPLATES.map((template) => template.id)).size).toBe(
      ROADMAP_TEMPLATES.length,
    )
  })

  for (const template of ROADMAP_TEMPLATES) {
    describe(template.id, () => {
      const outline = parseRoadmapOutline(template.outline)

      it('reads without a problem, with a title and a description', () => {
        expect(outline.problems).toEqual([])
        expect(outline.title).not.toBe('')
        expect(outline.roadmap.description).not.toBe('')
      })

      it('is a full spine within the limits, with topics under every block', () => {
        const { blocks, topics } = sizeOf(outline.roadmap)
        expect(blocks).toBeGreaterThanOrEqual(OUTLINE_LIMITS.minBlocks)
        expect(blocks).toBeLessThanOrEqual(OUTLINE_LIMITS.maxBlocks)
        expect(outline.roadmap.nodes.length).toBeLessThanOrEqual(MAX_ROADMAP_NODES)
        expect(topics).toBeGreaterThan(blocks)
        for (const block of spineOf(outline.roadmap)) expect(block.topics).toBeGreaterThan(0)
        // Subtopics somewhere: a topic under a topic.
        const keys = new Map(outline.roadmap.nodes.map((node) => [node.key, node]))
        expect(
          outline.roadmap.nodes.some(
            (node) => node.parent !== undefined && keys.get(node.parent)?.kind === 'topic',
          ),
        ).toBe(true)
      })

      it('has a few resources, all http(s)', () => {
        const resources = outline.roadmap.nodes.flatMap((node) => node.resources)
        expect(resources.length).toBeGreaterThanOrEqual(2)
        for (const resource of resources) {
          expect(resource.url).toMatch(/^https:\/\/[^\s]+$/u)
          expect(resource.title).not.toBe(resource.url)
        }
      })

      it('can be written, and the file reads back as the same roadmap', () => {
        expect(checkRoadmap(outline.roadmap)).toEqual([])
        const plan = planRoadmap({ title: outline.title, roadmap: outline.roadmap })
        const body = plan.text.slice(plan.text.indexOf('\n---\n') + '\n---\n'.length)
        const back = readRoadmap(body)
        expect(back.problems).toEqual([])
        expect(back.editable).toBe(true)
        expect(sameRoadmap(back.roadmap, outline.roadmap)).toBe(true)
      })
    })
  }

  it('reads a template once and knows no other id', () => {
    const first = readTemplate('python')
    expect(first?.title).toBe('Python do zero')
    expect(readTemplate('python')).toBe(first)
    expect(readTemplate('cobol')).toBeNull()
  })
})
