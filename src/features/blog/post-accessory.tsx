import { useEffect, useState, type ComponentType } from 'react'
import { placeHref, usePane, type NoteAccessoryProps } from '@/kernel'
import { takeTitleFocus } from './dialog-requests'
import { postPlace } from './places'
import type { PostBarProps } from './PostBar'

// What the blog puts above a post in the notes (the slot of note accessories, key 'post'): its
// bar, whose code arrives on the first post shown. Light: the module's definition holds it.

type Bar = ComponentType<PostBarProps>

let loaded: Bar | null = null
let loading: Promise<Bar> | null = null

/** The bar's code, kept once it arrived; a failed load is forgotten, so the next post tries again. */
function loadBar(): Promise<Bar> {
  loading ??= import('./PostBar').then(
    (module) => {
      loaded = module.PostBar
      return module.PostBar
    },
    (error: unknown) => {
      loading = null
      throw error
    },
  )
  return loading
}

/** A post's bar in the notes editor, above its text, once its code is here. */
export function PostAccessory(props: NoteAccessoryProps) {
  const pane = usePane()
  const [PostBar, setPostBar] = useState<Bar | null>(() => loaded)
  useEffect(() => {
    if (PostBar !== null) return undefined
    let current = true
    loadBar().then(
      (bar) => {
        if (current) setPostBar(() => bar)
      },
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [PostBar])
  if (PostBar === null || props.placement !== 'top') return null
  return (
    <PostBar
      {...props}
      postHref={(path) => placeHref(postPlace(path))}
      openPost={(path, beside) => {
        pane.go(postPlace(path), { beside })
      }}
      takeTitleFocus={takeTitleFocus}
    />
  )
}
