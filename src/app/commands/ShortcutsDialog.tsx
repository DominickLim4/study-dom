import { useId, useMemo, useState } from 'react'
import { Dialog, DialogContent, Kbd } from '@/ui'
import { useCommands } from './registry'
import { formatShortcut } from './shortcuts'
import './shortcuts-dialog.css'

// The list of keyboard shortcuts, loaded the first time it opens: every command of the registry
// that declares one (as the palette runs it, with this platform's modifier), then the keys a screen
// answers while it is open. Searchable by what it does or by the key.

const text = {
  title: 'Atalhos de teclado',
  description: 'Os atalhos funcionam fora de campos de texto, salvo os que usam ⌘ ou Ctrl.',
  search: 'Procurar atalho',
  placeholder: 'O que fazer ou qual tecla…',
  empty: 'Nenhum atalho com isso.',
  count: (count: number) => (count === 1 ? '1 atalho' : `${String(count)} atalhos`),
  general: 'Geral',
  space: 'Espaço',
} as const

interface Entry {
  action: string
  keys: string
}

interface Group {
  name: string
  entries: Entry[]
}

/** Keys a screen answers while it is open; declared there as aria-keyshortcuts. */
function screenGroups(apple: boolean): Group[] {
  const mod = (shortcut: string) => formatShortcut(shortcut, apple)
  // The arrows are not letters the shortcut format knows: the modifiers, then the arrow.
  const arrow = (symbol: string) => mod('Alt+Shift+X').replace(/X$/, symbol)
  return [
    {
      name: 'Revisão',
      entries: [
        { action: 'Mostrar a resposta', keys: text.space },
        { action: 'Avaliar a lembrança, de Errei a Fácil', keys: '1 a 4' },
        { action: 'Abrir a nota de origem do cartão', keys: 'F' },
        { action: 'Abrir o problema', keys: 'Enter' },
        { action: 'Pular o problema', keys: 'P' },
      ],
    },
    {
      name: 'Flashcards',
      entries: [
        { action: 'Virar o cartão', keys: text.space },
        { action: 'Errei', keys: '1' },
        { action: 'Acertei', keys: '2' },
        { action: 'Pausar ou continuar o timer', keys: 'P' },
      ],
    },
    {
      name: 'Problemas e exercícios',
      entries: [{ action: 'Rodar os testes', keys: mod('Mod+Enter') }],
    },
    {
      name: 'Abas das notas',
      entries: [
        { action: 'Fechar a aba em foco', keys: 'Delete' },
        { action: 'Mover a aba para a esquerda', keys: arrow('←') },
        { action: 'Mover a aba para a direita', keys: arrow('→') },
      ],
    },
    {
      name: 'Tarefas',
      entries: [
        { action: 'Abrir a tarefa marcada pelo foco', keys: 'Enter' },
        { action: 'Abrir o menu da tarefa', keys: mod('Shift+F10') },
      ],
    },
  ]
}

/** Lower case, without accents, for matching what is typed. */
function plain(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
}

export interface ShortcutsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** ⌘ instead of Ctrl. */
  apple: boolean
  /** Where the keyboard goes back to on closing; null leaves it to the dialog. */
  returnFocus?: () => HTMLElement | null
}

export function ShortcutsDialog({ open, onOpenChange, apple, returnFocus }: ShortcutsDialogProps) {
  const commands = useCommands()
  const [query, setQuery] = useState('')
  const searchId = useId()
  const countId = useId()

  const groups = useMemo<Group[]>(() => {
    const byGroup = new Map<string, Entry[]>()
    for (const command of commands) {
      if (command.shortcut === undefined) continue
      const name = command.group ?? text.general
      const entries = byGroup.get(name) ?? []
      entries.push({ action: command.title, keys: formatShortcut(command.shortcut, apple) })
      byGroup.set(name, entries)
    }
    return [...[...byGroup].map(([name, entries]) => ({ name, entries })), ...screenGroups(apple)]
  }, [apple, commands])

  const wanted = plain(query.trim())
  const shown = groups
    .map((group) => ({
      ...group,
      entries:
        wanted === ''
          ? group.entries
          : group.entries.filter((entry) =>
              plain(`${group.name} ${entry.action} ${entry.keys}`).includes(wanted),
            ),
    }))
    .filter((group) => group.entries.length > 0)
  const count = shown.reduce((sum, group) => sum + group.entries.length, 0)

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setQuery('')
        onOpenChange(next)
      }}
    >
      <DialogContent
        title={text.title}
        description={text.description}
        className="app-shortcuts"
        onCloseAutoFocus={(event) => {
          const target = returnFocus?.() ?? null
          if (target === null) return
          event.preventDefault()
          target.focus()
        }}
      >
        <div className="app-shortcuts-search">
          <label htmlFor={searchId} className="ui-visually-hidden">
            {text.search}
          </label>
          <input
            id={searchId}
            className="ui-input"
            type="search"
            placeholder={text.placeholder}
            autoComplete="off"
            aria-describedby={countId}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
            }}
          />
          <p id={countId} className="app-shortcuts-count" role="status">
            {count === 0 ? text.empty : text.count(count)}
          </p>
        </div>
        <div className="app-shortcuts-groups">
          {shown.map((group) => (
            <section key={group.name} className="app-shortcuts-group" aria-label={group.name}>
              <h3 className="app-shortcuts-heading">{group.name}</h3>
              <ul className="app-shortcuts-list">
                {group.entries.map((entry) => (
                  <li key={`${entry.action}-${entry.keys}`} className="app-shortcuts-row">
                    <span>{entry.action}</span>
                    <Kbd>{entry.keys}</Kbd>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
