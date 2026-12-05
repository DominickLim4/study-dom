// Colour maths for themes: sRGB hex, WCAG contrast, and OKLCH (Björn Ottosson's OKLab in polar
// form), where lightness is perceptual, so a palette can be derived by moving lightness alone and
// keep its hue. Pure functions; nothing here touches the page.

export interface Rgb {
  /** Each channel 0 to 1, gamma-encoded sRGB. */
  r: number
  g: number
  b: number
}

export interface Oklch {
  /** Perceptual lightness, 0 (black) to 1 (white). */
  l: number
  /** Chroma, 0 for greys; sRGB reaches about 0.37. */
  c: number
  /** Hue angle in degrees, 0 to 360. */
  h: number
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/iu

/** '#rgb' or '#rrggbb' to channels; null for anything else. */
export function parseHex(value: string): Rgb | null {
  const match = HEX.exec(value)?.[1]
  if (match === undefined) return null
  const hex = match.length === 3 ? match.replace(/./gu, (digit) => digit + digit) : match
  return {
    r: parseInt(hex.slice(0, 2), 16) / 255,
    g: parseInt(hex.slice(2, 4), 16) / 255,
    b: parseInt(hex.slice(4, 6), 16) / 255,
  }
}

function channelHex(value: number): string {
  return Math.round(Math.min(1, Math.max(0, value)) * 255)
    .toString(16)
    .padStart(2, '0')
}

export function rgbToHex({ r, g, b }: Rgb): string {
  return `#${channelHex(r)}${channelHex(g)}${channelHex(b)}`
}

function requireHex(hex: string): Rgb {
  const rgb = parseHex(hex)
  if (rgb === null) throw new Error(`not a #rrggbb colour: ${hex}`)
  return rgb
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toGamma = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)

/** WCAG relative luminance of a '#rrggbb' colour. */
export function luminance(hex: string): number {
  const { r, g, b } = requireHex(hex)
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

/** WCAG contrast ratio of two '#rrggbb' colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const x = luminance(a)
  const y = luminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** Linear sRGB of an OKLCH colour; channels may fall outside 0..1 (out of gamut). */
function oklchToLinear({ l, c, h }: Oklch): [number, number, number] {
  const angle = (h * Math.PI) / 180
  const a = c * Math.cos(angle)
  const b = c * Math.sin(angle)
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b
  const s_ = l - 0.0894841775 * a - 1.291485548 * b
  const L = l_ ** 3
  const M = m_ ** 3
  const S = s_ ** 3
  return [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ]
}

export function hexToOklch(hex: string): Oklch {
  const { r, g, b } = requireHex(hex)
  const [R, G, B] = [toLinear(r), toLinear(g), toLinear(b)]
  const l_ = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B)
  const m_ = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B)
  const s_ = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_
  const bb = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_
  const c = Math.hypot(a, bb)
  const h = c < 1e-7 ? 0 : ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360
  return { l: L, c, h }
}

const EPSILON = 1e-4

/** Whether an OKLCH colour is shown as it is in sRGB. */
export function inGamut(color: Oklch): boolean {
  return oklchToLinear(color).every((channel) => channel >= -EPSILON && channel <= 1 + EPSILON)
}

/**
 * The '#rrggbb' nearest an OKLCH colour: lightness and hue stay, chroma is lowered (by bisection)
 * until the colour fits in sRGB.
 */
export function oklchToHex(color: Oklch): string {
  const l = Math.min(1, Math.max(0, color.l))
  let fitted: Oklch = { l, c: Math.max(0, color.c), h: color.h }
  if (!inGamut(fitted)) {
    let low = 0
    let high = fitted.c
    for (let step = 0; step < 24; step++) {
      const mid = (low + high) / 2
      if (inGamut({ ...fitted, c: mid })) low = mid
      else high = mid
    }
    fitted = { ...fitted, c: low }
  }
  const [r, g, b] = oklchToLinear(fitted).map((channel) =>
    toGamma(Math.min(1, Math.max(0, channel))),
  ) as [number, number, number]
  return rgbToHex({ r, g, b })
}

/** Hex for 'rgb(r g b / alpha)', the form tokens.css writes translucent colours in. */
export function rgbWithAlpha(hex: string, alpha: number): string {
  const { r, g, b } = requireHex(hex)
  const byte = (channel: number) => String(Math.round(channel * 255))
  return `rgb(${byte(r)} ${byte(g)} ${byte(b)} / ${String(alpha)})`
}
