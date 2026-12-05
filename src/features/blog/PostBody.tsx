import { createElement, useEffect, useState, type ReactNode } from 'react'
import type { VaultPath } from '@/platform/types'
import { useOpenVault } from '@/session'
import { imageUrl, revokeImageUrl } from '@/session/image-urls'
import { deckMediaType, hasDeckMediaSignature } from '@/vault'
import type { HNode } from './html'

// A post's body in the app: the tree of allowed elements drawn by React (text stays text), with
// its images read from the vault, checked, and shown through URLs of their own (see imageUrl).

/** An image of the vault for an <img>: its bytes checked against its type first. */
function VaultImage({ path, alt }: { path: VaultPath; alt: string }) {
  const vault = useOpenVault()
  const [shown, setShown] = useState<{ path: VaultPath; url: string | null } | null>(null)
  useEffect(() => {
    let current = true
    let url: string | null = null
    const type = deckMediaType(path)
    vault.fs.readBytes(path).then(
      ({ bytes }) => {
        if (!current) return
        if (type === null || !hasDeckMediaSignature(path, bytes)) {
          setShown({ path, url: null })
          return
        }
        url = imageUrl(bytes, type)
        setShown({ path, url })
      },
      () => {
        if (current) setShown({ path, url: null })
      },
    )
    return () => {
      current = false
      if (url !== null) revokeImageUrl(url)
    }
  }, [vault, path])
  if (shown?.path !== path) return <span className="bl-image-wait" role="img" aria-label={alt} />
  if (shown.url === null) return alt === '' ? null : <span>{alt}</span>
  return <img src={shown.url} alt={alt} />
}

const ATTRS: Readonly<Record<string, string>> = {
  class: 'className',
  start: 'start',
  title: 'title',
}

function draw(node: HNode, key: number): ReactNode {
  if (typeof node === 'string') return node
  if (node.tag === 'img') {
    return <VaultImage key={key} path={node.attrs['src'] ?? ''} alt={node.attrs['alt'] ?? ''} />
  }
  const props: Record<string, unknown> = { key }
  for (const [name, value] of Object.entries(node.attrs)) {
    const prop = ATTRS[name]
    if (prop !== undefined) props[prop] = name === 'start' ? Number(value) : value
  }
  if (node.tag === 'a') {
    const href = node.attrs['href'] ?? ''
    props['href'] = href
    if (/^(?:https?:|mailto:)/iu.test(href)) {
      props['target'] = '_blank'
      props['rel'] = 'noopener noreferrer'
    }
  }
  if (node.tag === 'br' || node.tag === 'hr') return createElement(node.tag, props)
  return createElement(node.tag, props, ...node.children.map(draw))
}

export function PostBody({ nodes }: { nodes: readonly HNode[] }) {
  return <div className="bl-post-body">{nodes.map(draw)}</div>
}
