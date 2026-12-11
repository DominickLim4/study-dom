import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Button } from '@/ui'
import { ReorderList } from '@/ui/ReorderList'
import { Switch } from '@/ui/Switch'
import type { ArrangedBlock } from '@/vault'
import { defaultBlockOrder, isHomeBlock, moveBlock } from './blocks'
import { homeStrings } from './strings'

const text = homeStrings.arrange

export interface HomeArrangerProps {
  /** Every block of Início, in order, with whether it is hidden. */
  blocks: readonly ArrangedBlock[]
  /** The vault's settings could not be read: nothing can be saved now. */
  unreadable: boolean
  onArrange: (blocks: ArrangedBlock[]) => void
  onDone: () => void
  /** The modules' blocks: their names, and their places by default. */
  extraBlocks?: readonly { id: string; label: string; description?: string; order: number }[]
}

const NO_EXTRA_BLOCKS: NonNullable<HomeArrangerProps['extraBlocks']> = []

/**
 * "Organizar Início": each block with a switch (on: shown) in a list put in order by its handle (drag,
 * or ↑ ↓ on the focused handle, or the move buttons), then "Restaurar o padrão" and "Pronto". Every
 * change is saved at once. Loaded apart: the first page never carries the reorder list.
 */
export function HomeArranger({
  blocks,
  unreadable,
  onArrange,
  onDone,
  extraBlocks = NO_EXTRA_BLOCKS,
}: HomeArrangerProps) {
  const titleId = useId()
  const defaults = useMemo<ArrangedBlock[]>(
    () => defaultBlockOrder(extraBlocks).map((id) => ({ id, hidden: false })),
    [extraBlocks],
  )
  const nameOf = (block: ArrangedBlock): string =>
    isHomeBlock(block.id)
      ? homeStrings.blocks[block.id].name
      : (extraBlocks.find((extra) => extra.id === block.id)?.label ?? block.id)
  const heading = useRef<HTMLHeadingElement>(null)
  const done = useRef<HTMLButtonElement>(null)
  const [message, setMessage] = useState('')
  const isDefault =
    blocks.length === defaults.length &&
    blocks.every((block, at) => block.id === defaults[at]?.id && !block.hidden)

  // The keyboard comes here with the panel, so it is read from its title on.
  useEffect(() => {
    heading.current?.focus()
  }, [])

  return (
    <section
      className="home-arrange"
      aria-labelledby={titleId}
      data-panel-in=""
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.preventDefault()
        onDone()
      }}
    >
      <header className="home-arrange-head">
        <h2 id={titleId} ref={heading} tabIndex={-1} className="home-arrange-title">
          {text.title}
        </h2>
        <p className="home-arrange-intro">{text.intro}</p>
      </header>

      {unreadable ? (
        <p className="home-arrange-error" role="alert">
          {text.unreadable}
        </p>
      ) : (
        <ReorderList
          label={text.list}
          className="home-arrange-list"
          items={blocks}
          itemKey={(block) => block.id}
          itemName={nameOf}
          onMove={(from, to) => {
            onArrange(moveBlock(blocks, from, to))
          }}
          renderItem={(block, index) => (
            <Switch
              checked={!block.hidden}
              label={nameOf(block)}
              description={
                isHomeBlock(block.id)
                  ? homeStrings.blocks[block.id].description
                  : extraBlocks.find((extra) => extra.id === block.id)?.description
              }
              onCheckedChange={(shown) => {
                onArrange(
                  blocks.map((item, at) => (at === index ? { ...item, hidden: !shown } : item)),
                )
              }}
            />
          )}
        />
      )}

      <footer className="home-arrange-foot">
        <Button
          variant="ghost"
          disabled={unreadable || isDefault}
          onClick={() => {
            onArrange(defaults.map((block) => ({ ...block })))
            setMessage(text.restored)
            // The button goes quiet once all is back to the default: the keyboard moves on to
            // "Pronto" instead of falling to the page.
            done.current?.focus()
          }}
        >
          {text.restore}
        </Button>
        <Button ref={done} variant="primary" onClick={onDone}>
          {text.done}
        </Button>
      </footer>
      <p className="ui-visually-hidden" aria-live="polite">
        {message}
      </p>
    </section>
  )
}
