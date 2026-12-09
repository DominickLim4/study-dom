/**
 * sitemap.xml: every published page, with the base path in front. Pending feature pages are left
 * out (they are noindex and never ship), and so is the 404 page.
 */
import type { APIRoute } from 'astro'
import { absolute } from '@/config'
import { features } from '@/data/features.mjs'

export const GET: APIRoute = () => {
  const paths = [
    '',
    'funcionalidades/',
    ...features.filter((f) => f.status === 'complete').map((f) => `funcionalidades/${f.slug}/`),
    'precos/',
    'baixar/',
  ]
  const urls = paths.map((p) => `  <url><loc>${absolute(p)}</loc></url>`).join('\n')
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } })
}
