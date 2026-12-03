import tokens from '@/ui/tokens.css?raw'
import type { ThemeId } from '@/ui'
import layout from './blog.css?raw'

// The exported site's one stylesheet: the colours of the theme chosen at export, read from the
// app's own tokens (one source for both), the blog's layout as the app draws it, and system faces
// (the site loads no font and nothing from another site).

/** The custom properties of one theme's block in tokens.css. */
export function themeBlock(css: string, theme: ThemeId): string {
  const start = css.indexOf(`[data-theme='${theme}'] {`)
  if (start === -1) throw new Error(`no block for the theme ${theme}`)
  const open = css.indexOf('{', start)
  const close = css.indexOf('}', open)
  return css
    .slice(open + 1, close)
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .join('\n  ')
}

const BASE = `
:root {
  --bl-title-family: Georgia, 'Times New Roman', serif;
  --bl-text-family: system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif;
  --bl-mono: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

html {
  -webkit-text-size-adjust: 100%;
  text-size-adjust: 100%;
}

body.bl-site {
  margin: 0;
  padding: 32px 16px 48px;
  background: var(--frame);
  color: var(--text);
}

body.bl-site .bl {
  max-width: 1040px;
  margin: 0 auto;
}

::selection {
  background: var(--selection);
}

@media (max-width: 640px) {
  body.bl-site {
    padding: 0;
  }

  body.bl-site .bl-header,
  body.bl-site .bl-columns {
    border-radius: 0;
    border-left: 0;
    border-right: 0;
  }
}
`

export function siteStylesheet(theme: ThemeId): string {
  return `/* Tema: ${theme} */\n:root {\n  ${themeBlock(tokens, theme)}\n}\n${BASE}\n${layout}`
}
