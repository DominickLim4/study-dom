import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

/**
 * axe-core, told to read ARIA references (aria-labelledby, aria-controls, ...) from the attributes
 * only. By default it also reads the matching element-reflection properties (ariaLabelledByElements
 * and the like), and on the Firefox build Playwright 1.65 ships, reading one of those after a
 * garbage collection crashes the page's content process ("frame.evaluate: Page crashed" inside
 * AxeBuilder.analyze). Measured: the sidebar's files section, whose aria-labelledby React set when
 * it was created; under load (--repeat-each=12 --workers=6) the stock axe crashed 10 of 12 runs of
 * the contrast test in reading-vision.spec.ts, this one none. The app only ever sets the
 * attributes, so the attributes say everything the properties would. Every AxeBuilder in the e2e
 * suite takes this as its axeSource.
 */
export const axeSource = `${readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')}
axe.configure({ standards: { ariaAttrs: Object.fromEntries(${JSON.stringify([
  'aria-actions',
  'aria-activedescendant',
  'aria-controls',
  'aria-describedby',
  'aria-details',
  'aria-errormessage',
  'aria-flowto',
  'aria-labelledby',
  'aria-owns',
])}.map((name) => [name, { prop: '' }])) } });`
