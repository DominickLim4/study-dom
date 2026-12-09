import { useState, type ReactNode } from 'react'
import { Group, Panel, Separator, useGroupRef } from 'react-resizable-panels'
import { strings } from '@/app/strings'
import { resize, type GroupKey } from './layout'
import { usePanes } from './panes-host'

const EQUAL: readonly number[] = [50, 50]

/** Two places side by side or stacked, with a divider that drags, moves with arrow keys, and goes
 *  back to equal on double click. */
export default function Split({
  groupKey,
  orientation,
  first,
  second,
  remember,
}: {
  groupKey: GroupKey | 'beside'
  orientation: 'horizontal' | 'vertical'
  first: ReactNode
  second: ReactNode
  /**
   * Where the sizes live instead of the layout's (the notes beside a course keep theirs on the
   * device): the sizes to start with, and what to do when the person moves or resets the divider.
   */
  remember?: {
    initial: readonly number[]
    onChange: (sizes: readonly number[]) => void
    onReset: () => readonly number[]
  }
}) {
  const { store } = usePanes()
  const groupRef = useGroupRef()
  const a = `split-${groupKey}-a`
  const b = `split-${groupKey}-b`
  const [initial] = useState(
    () =>
      remember?.initial ??
      (groupKey === 'beside' ? undefined : store.getSnapshot().sizes[groupKey]) ??
      EQUAL,
  )
  return (
    <Group
      className="app-split"
      orientation={orientation}
      groupRef={groupRef}
      defaultLayout={{ [a]: initial[0] ?? 50, [b]: initial[1] ?? 50 }}
      onLayoutChanged={(layout, meta) => {
        if (!meta.isUserInteraction) return
        const sizes = [layout[a] ?? 50, layout[b] ?? 50]
        if (remember !== undefined) remember.onChange(sizes)
        else if (groupKey !== 'beside') store.update((current) => resize(current, groupKey, sizes))
      }}
    >
      <Panel id={a} className="app-split-panel" minSize="15%">
        {first}
      </Panel>
      <Separator
        className="app-split-separator"
        data-orientation={orientation}
        aria-label={strings.panes.resize}
        disableDoubleClick
        onDoubleClick={() => {
          if (remember !== undefined) {
            const [x = 50, y = 50] = remember.onReset()
            groupRef.current?.setLayout({ [a]: x, [b]: y })
            return
          }
          groupRef.current?.setLayout({ [a]: 50, [b]: 50 })
          if (groupKey !== 'beside') store.update((current) => resize(current, groupKey, null))
        }}
      />
      <Panel id={b} className="app-split-panel" minSize="15%">
        {second}
      </Panel>
    </Group>
  )
}
