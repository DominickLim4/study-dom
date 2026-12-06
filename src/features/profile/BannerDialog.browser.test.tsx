import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { BannerFocus, ProfileBannerState } from '@/session/profile'
import { TooltipProvider } from '@/ui'
import { PNG, SVG } from '@/vault/testing/deck-sample'
import { BannerDialog } from './BannerDialog'

// The banner dialog over a banner state the test drives: what it previews and what it writes.

let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
})

interface Writes {
  focus: BannerFocus[]
  banners: { fileName: string; focus: BannerFocus | undefined }[]
}

let stored: string | null = null

function bannerState(focus: ProfileBannerState['focus'], writes: Writes): ProfileBannerState {
  stored ??= URL.createObjectURL(new Blob([PNG as Uint8Array<ArrayBuffer>], { type: 'image/png' }))
  const url = stored
  return {
    image: { status: 'ready', url, type: 'image/png' },
    focus,
    setBanner: (_bytes, fileName, at) => {
      writes.banners.push({ fileName, focus: at })
      return Promise.resolve()
    },
    setFocus: (at) => {
      writes.focus.push(at)
      return Promise.resolve()
    },
    removeBanner: () => Promise.resolve(),
  }
}

function render(
  banner: ProfileBannerState,
  onOpenChange: (open: boolean) => void = () => undefined,
) {
  root ??= createRoot(document.body.appendChild(document.createElement('div')))
  root.render(
    <TooltipProvider>
      <BannerDialog
        open
        onOpenChange={onOpenChange}
        banner={banner}
        seed="ana"
        announce={() => undefined}
      />
    </TooltipProvider>,
  )
}

const slider = () => page.getByRole('slider', { name: 'Ponto de foco do banner' })

describe('banner dialog', () => {
  it('previews a chosen SVG through a data: URL, never an object URL of the app', async () => {
    const writes: Writes = { focus: [], banners: [] }
    render(bannerState({ status: 'ready', value: { x: 0.5, y: 0.5 } }, writes))
    const previews = () =>
      [...document.querySelectorAll<HTMLImageElement>('.pf-focus img, .pf-banner-preview img')].map(
        (image) => image.src,
      )
    // The stored PNG shows first (an object URL, as any image that is not an SVG).
    await expect.poll(previews).toEqual([stored, stored, stored])
    await userEvent.upload(
      page.getByTestId('profile-banner-input'),
      new File([SVG], 'capa.svg', { type: 'image/svg+xml' }),
    )
    // Then the chosen file replaces it in every preview.
    await expect
      .poll(() => previews().length === 3 && previews().every((source) => source !== stored))
      .toBe(true)
    const sources = previews()
    expect(sources).toHaveLength(3)
    for (const source of sources) expect(source.startsWith('data:image/svg+xml;base64,')).toBe(true)
  })

  it('takes the stored focus that arrives after it opened, and saving it unchanged writes nothing', async () => {
    const writes: Writes = { focus: [], banners: [] }
    const closed: boolean[] = []
    const onOpenChange = (open: boolean) => {
      closed.push(!open)
    }
    render(bannerState({ status: 'loading' }, writes), onOpenChange)
    await expect.element(slider()).toHaveAttribute('aria-valuenow', '50')
    // The stored focus is read after the dialog opened.
    render(bannerState({ status: 'ready', value: { x: 0.2, y: 0.8 } }, writes), onOpenChange)
    await expect.element(slider()).toHaveAttribute('aria-valuenow', '20')

    await page.getByRole('button', { name: 'Salvar banner' }).click()
    await expect.poll(() => closed).toEqual([true])
    expect(writes.focus).toEqual([])
    expect(writes.banners).toEqual([])
  })

  it('keeps a point the person moved while the stored focus was still being read', async () => {
    const writes: Writes = { focus: [], banners: [] }
    render(bannerState({ status: 'loading' }, writes))
    await expect.element(slider()).toHaveAttribute('aria-valuenow', '50')
    ;(slider().element() as HTMLElement).focus()
    await userEvent.keyboard('{ArrowRight}')
    const moved = slider().element().getAttribute('aria-valuenow')
    expect(moved).not.toBe('50')

    render(bannerState({ status: 'ready', value: { x: 0.2, y: 0.8 } }, writes))
    await expect.element(slider()).toHaveAttribute('aria-valuenow', moved ?? '')
    await page.getByRole('button', { name: 'Salvar banner' }).click()
    await expect.poll(() => writes.focus.length).toBe(1)
    expect(Math.round((writes.focus[0]?.x ?? 0) * 100)).toBe(Number(moved))
  })
})
