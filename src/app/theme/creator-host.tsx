import { useEffect, useState } from 'react'
import { Spinner } from '@/ui'
import { fadeThemeChange } from '@/ui/motion'
import { strings } from '@/app/strings'
import { useAnnounce } from '@/app/shell/Announcer'
import { entryOf, loadPalette } from './custom-entries'
import { useTheme, useThemeController } from './ThemeContext'
import { customThemeKey, isCustomThemeKey } from './theme'

// "Seus temas" in Configurações › Aparência: the list of created themes and the creator, loaded
// apart from the first page (with the palette's maths) when Aparência opens.

type CreatorModule = typeof import('@/features/settings/ThemeCreator')

let creatorPromise: Promise<CreatorModule> | null = null

function loadCreator(): Promise<CreatorModule> {
  creatorPromise ??= import('@/features/settings/ThemeCreator').catch((error: unknown) => {
    creatorPromise = null
    throw error
  })
  return creatorPromise
}

export function ThemeCreatorSlot() {
  const controller = useThemeController()
  const { theme } = useTheme()
  const announce = useAnnounce()
  const [module, setModule] = useState<CreatorModule | null | 'failed'>(null)
  useEffect(() => {
    let current = true
    loadCreator().then(
      (loaded) => {
        if (current) setModule(() => loaded)
      },
      () => {
        if (current) setModule('failed')
      },
    )
    return () => {
      current = false
    }
  }, [])

  if (module === null) return <Spinner size={16} />
  if (module === 'failed') return <p role="alert">{strings.shortcuts.loadFailed}</p>
  const { ThemeCreator } = module
  return (
    <ThemeCreator
      active={theme}
      announce={announce}
      onUse={(key, pointer) => {
        if (!isCustomThemeKey(key)) return
        if (pointer) fadeThemeChange(() => controller.choose(key))
        else void controller.choose(key)
      }}
      onSaved={(saved, use) => {
        // Known to the page before it is chosen, so choosing it never falls back; the vault's
        // list, read again after the write, then confirms it.
        void loadPalette().then((palette) => {
          const entry = entryOf(palette, saved)
          if (entry === null) return
          controller.setCustomThemes([entry], false)
          if (use) void controller.choose(customThemeKey(saved.id))
        })
      }}
    />
  )
}
