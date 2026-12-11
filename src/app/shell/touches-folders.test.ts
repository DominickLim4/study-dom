import { describe, expect, it } from 'vitest'
import { touchesFolders } from './touches-folders'

describe('what a change touches of a module’s menu', () => {
  it('is its folders, in any case, or everything when the change does not say where', () => {
    expect(touchesFolders(['blog/Post.md'], ['blog'])).toBe(true)
    expect(touchesFolders(['Blog/Antigos/Post.md'], ['blog'])).toBe(true)
    expect(touchesFolders(['notes/blog.md', 'blogs/a.md', 'blog.md'], ['blog'])).toBe(false)
    expect(touchesFolders([], ['blog'])).toBe(true)
    expect(touchesFolders(['notes/a.md', ''], ['blog'])).toBe(true)
    expect(touchesFolders(['blog/Post.md'], [])).toBe(false)
  })
})
