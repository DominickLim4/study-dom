/**
 * robots.txt. Note: GitHub Pages serves a project site under /study-dom/, and crawlers only read
 * robots.txt at the origin's root, so this file is informative there; it becomes the real one if
 * the site is ever served from a root (SITE_BASE=/).
 */
import type { APIRoute } from 'astro'
import { absolute } from '@/config'

export const GET: APIRoute = () =>
  new Response(`User-agent: *\nAllow: /\n\nSitemap: ${absolute('sitemap.xml')}\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  })
