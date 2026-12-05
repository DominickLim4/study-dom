import { ChevronDown, Code2, ListTodo, Shapes, SquareStack } from 'lucide-react'
import { useState } from 'react'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/ui'
import type { ActivityKind } from '@/vault'
import { ActivityDialog } from './ActivityDialog'
import { emptyForm, type ActivityForm } from './activity-form'
import { writerStrings } from './strings'

const text = writerStrings

/** What the writer's toolbar gives a tool (the notes' WriterControls, as this feature sees it). */
export interface WriterToolControls {
  insertBlock: (language: string, source: string) => void
  focusText: () => void
  compact: boolean
  toolProps: { 'data-tool': string }
}

const KINDS: { kind: ActivityKind; icon: typeof ListTodo }[] = [
  { kind: 'quiz', icon: ListTodo },
  { kind: 'card', icon: SquareStack },
  { kind: 'exercise', icon: Code2 },
]

/**
 * "Atividade" in the writer's toolbar: a menu of the three kinds, each opening its form; the block
 * the form writes goes in at the caret.
 */
export function ActivityTool({
  controls,
  announce,
}: {
  controls: WriterToolControls
  announce: (message: string, tone?: 'positive' | 'negative') => void
}) {
  const [form, setForm] = useState<ActivityForm | null>(null)
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <button
            type="button"
            className="note-tool note-tool-menu crs-activity-tool"
            {...controls.toolProps}
            aria-label={text.activityMenu}
            title={text.activityMenu}
          >
            <Shapes aria-hidden="true" />
            {controls.compact ? null : <span className="note-tool-value">{text.activity}</span>}
            <ChevronDown className="note-tool-chevron" aria-hidden="true" />
          </button>
        </MenuTrigger>
        <MenuContent align="end">
          {KINDS.map(({ kind, icon: Icon }) => (
            <MenuItem
              key={kind}
              icon={<Icon aria-hidden="true" />}
              onSelect={() => {
                setForm(emptyForm(kind))
              }}
            >
              {text.kinds[kind]}
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
      <ActivityDialog
        initial={form}
        mode="insert"
        placeFocus
        onClose={() => {
          setForm(null)
          controls.focusText()
        }}
        onSubmit={(source, written) => {
          setForm(null)
          controls.insertBlock(written.kind, source)
          announce(text.inserted(text.kinds[written.kind]), 'positive')
        }}
      />
    </>
  )
}
