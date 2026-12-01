import { expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from './codec'
import { bodyOf, changedHunks, formatHunks, loadCorpus } from './testing/roundtrip'

// Documents, per corpus file, every line that s(p(x)) writes differently from x. The snapshot is
// the normalization table; a change in it means the codec's output style changed.
it('documents what the serializer rewrites in each corpus file', () => {
  const report = Object.entries(loadCorpus())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, file]) => {
      const body = bodyOf(file)
      const expected = body === '' ? '' : body.replace(/\n*$/, '\n')
      const hunks = changedHunks(expected, serializeMarkdown(parseMarkdown(body)))
      return `## ${name}\n${hunks.length === 0 ? '(identical)' : formatHunks(hunks)}`
    })
    .join('\n\n')
  expect(report).toMatchSnapshot()
})
