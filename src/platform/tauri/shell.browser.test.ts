import { afterEach, describe, expect, it } from 'vitest'
import { movesWindow, rgbOf } from './shell'

// The page's title bar on a Mac: a press on its empty parts moves the window; its controls keep
// their clicks.

afterEach(() => {
  document.body.replaceChildren()
})

function bar(): HTMLElement {
  const header = document.createElement('header')
  header.innerHTML = `
    <div class="start"><p class="where"><span class="name">study-dom</span></p>
      <button type="button"><svg><path class="icon" d="M0 0h1"></path></svg></button></div>
    <button class="search" type="button"><span class="hint">Buscar</span></button>
    <div class="end"><div role="status"><span class="said">Salvo.</span></div>
      <div role="menubar"><span class="item">Notas</span></div>
      <a href="#/x"><span class="link">x</span></a><span tabindex="0" class="focusable">f</span></div>`
  document.body.append(header)
  return header
}

describe('the title bar drawn by the page', () => {
  it('moves the window from its empty parts and its plain text', () => {
    const header = bar()
    for (const selector of ['.start', '.where', '.name', '.end', '.said']) {
      expect(movesWindow(header.querySelector(selector), header), selector).toBe(true)
    }
    expect(movesWindow(header, header)).toBe(true)
  })

  it('leaves its controls their own clicks, down to the icons inside them', () => {
    const header = bar()
    for (const selector of ['button', '.icon', '.hint', '.item', '.link', '.focusable']) {
      expect(movesWindow(header.querySelector(selector), header), selector).toBe(false)
    }
  })

  it('takes nothing outside it', () => {
    const header = bar()
    const outside = document.createElement('div')
    document.body.append(outside)
    expect(movesWindow(outside, header)).toBe(false)
    expect(movesWindow(null, header)).toBe(false)
  })
})

describe('colors for the window behind the page', () => {
  it('reads the theme colors as red, green and blue', () => {
    expect(rgbOf('#f6f6f4')).toEqual([0xf6, 0xf6, 0xf4])
    expect(rgbOf(' #121311 ')).toEqual([0x12, 0x13, 0x11])
    expect(rgbOf('rgb(10, 20, 30)')).toEqual([10, 20, 30])
    expect(rgbOf('#010203')).toEqual([1, 2, 3])
  })

  it('refuses what is not a color', () => {
    expect(rgbOf('')).toBeNull()
    expect(rgbOf('var(--frame)')).toBeNull()
    expect(rgbOf('not a color')).toBeNull()
  })
})
