// Development page: every primitive of src/ui in all six themes, side by side. Not part of the app build.
import {
  Download,
  Moon,
  PanelLeft,
  Plus,
  Search,
  Settings,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogTrigger,
  EmptyState,
  IconButton,
  Kbd,
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
  Meter,
  Notice,
  Panel,
  SegmentedControl,
  Spinner,
  THEMES,
  Tooltip,
  TooltipProvider,
  themeInfo,
  type ThemeId,
} from '@/ui'
import './primitives.css'

const swatches = [
  'frame',
  'sheet',
  'surface',
  'raised',
  'active',
  'border',
  'control',
  'text',
  'muted',
  'accent',
  'positive',
  'negative',
  'warning',
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
] as const

function Column({ theme }: { theme: ThemeId }) {
  const [choice, setChoice] = useState<'system' | 'light' | 'dark'>('system')
  const info = themeInfo(theme)
  return (
    <section className="dev-column" data-theme={theme} aria-label={`Tema ${info.name}`}>
      <h2 className="dev-column-title">
        {info.name} <span className="dev-small">{info.description}</span>
      </h2>

      <div className="dev-sheet">
        <h3>Tipografia</h3>
        <p className="dev-greeting">Boa noite. O vault está vazio.</p>
        <p className="dev-title">Título de tela, 24/600</p>
        <p className="dev-reading">Título de leitura, ação e revisão</p>
        <p>Corpo 15/400, com algarismos tabulares: 1.234,56 · 9.876,54</p>
        <p className="dev-small">Pequeno 13/400 em cinza secundário</p>
        <p className="dev-small">
          Itens de barra de status: <span className="ui-mono">25:00</span> ·{' '}
          <span className="ui-mono">notes/estruturas</span>
        </p>
        <pre>
          <code>{'function dfs(node) {\n  return node.children.map(dfs)\n}'}</code>
        </pre>

        <h3>Botões</h3>
        <div className="dev-row">
          <Button variant="primary" icon={<Download aria-hidden="true" />}>
            Exportar vault
          </Button>
          <Button icon={<Upload aria-hidden="true" />}>Importar vault…</Button>
          <Button variant="ghost">Cancelar</Button>
          <Button variant="danger" icon={<Trash2 aria-hidden="true" />}>
            Substituir vault
          </Button>
        </div>
        <div className="dev-row">
          <Button variant="primary" busy>
            Exportando
          </Button>
          <Button disabled>Indisponível</Button>
          <Button size="sm">Pedir de novo</Button>
          <IconButton label="Configurações" icon={<Settings />} shortcut="⌘," />
          <IconButton label="Buscar" icon={<Search />} disabled />
        </div>
        <p className="dev-small">Rótulo que se recolhe ao ícone num painel estreito:</p>
        <div className="dev-row">
          <Button collapsible icon={<Plus aria-hidden="true" />}>
            Nova nota
          </Button>
          <div className="dev-narrow">
            <Button collapsible icon={<Plus aria-hidden="true" />}>
              Nova nota
            </Button>
            <Button collapsible variant="ghost" icon={<PanelLeft aria-hidden="true" />}>
              Mostrar barra lateral
            </Button>
          </div>
        </div>

        <h3>Campos</h3>
        <div className="ui-field">
          <label className="ui-field-label" htmlFor={`${theme}-name`}>
            Nome da nota
          </label>
          <input id={`${theme}-name`} className="ui-input" placeholder="Sem título" />
          <p className="ui-field-hint">Vira o nome do arquivo.</p>
        </div>
        <div className="ui-field">
          <label className="ui-field-label" htmlFor={`${theme}-per-day`}>
            Cartões novos por dia
          </label>
          <input
            id={`${theme}-per-day`}
            className="ui-input"
            defaultValue="-3"
            aria-invalid="true"
            aria-describedby={`${theme}-per-day-error`}
          />
          <p className="ui-field-error" id={`${theme}-per-day-error`}>
            Use um número de 0 a 999.
          </p>
        </div>

        <h3>Escolha e medida</h3>
        <SegmentedControl
          label="Tema"
          value={choice}
          onValueChange={setChoice}
          options={[
            { value: 'system', label: 'Sistema' },
            { value: 'light', label: 'Claro', icon: <Sun aria-hidden="true" /> },
            { value: 'dark', label: 'Escuro', icon: <Moon aria-hidden="true" /> },
          ]}
        />
        <div className="dev-stack">
          <Meter label="Uso" value={0} max={100} valueText="0 de 100" />
          <Meter label="Uso" value={37} max={100} valueText="37 de 100" />
        </div>
        <div className="dev-row">
          <Kbd>⌘K</Kbd>
          <Kbd>Ctrl+K</Kbd>
          <Spinner />
        </div>

        <h3>Mensagens</h3>
        <div className="dev-stack">
          <Notice>Medindo o armazenamento.</Notice>
          <Notice tone="positive">Vault importado: 12 arquivos.</Notice>
          <Notice tone="warning" role="none">
            Limpar os dados deste site no navegador apaga o vault.
          </Notice>
          <Notice tone="negative" role="none" title="A importação falhou">
            Este arquivo não é um .zip válido.
          </Notice>
        </div>

        <h3>Painel e estado vazio</h3>
        <Panel
          title="Cópia de segurança"
          actions={<IconButton label="Adicionar" icon={<Plus />} />}
        >
          <EmptyState action={<Button size="sm">Exportar vault</Button>}>
            Nenhuma exportação ainda.
          </EmptyState>
        </Panel>

        <h3>Cores</h3>
        <ul className="dev-swatches">
          {swatches.map((name) => (
            <li key={name}>
              <span className="dev-swatch" style={{ background: `var(--${name})` }} />
              {name}
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

const DENSITIES = ['confortavel', 'compacta', 'lista'] as const

function Overlays() {
  const [confirm, setConfirm] = useState(false)
  const [density, setDensity] = useState<(typeof DENSITIES)[number]>('confortavel')
  return (
    <div className="dev-row">
      <Dialog>
        <DialogTrigger asChild>
          <Button>Abrir diálogo</Button>
        </DialogTrigger>
        <DialogContent
          title="Um diálogo"
          description="Prende o foco enquanto está aberto e devolve ao fechar."
          footer={<Button variant="primary">Entendi</Button>}
        />
      </Dialog>
      <Button
        variant="danger"
        onClick={() => {
          setConfirm(true)
        }}
      >
        Abrir confirmação
      </Button>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Substituir o vault?"
        description={<p>O vault atual será apagado e substituído pelo conteúdo do arquivo.</p>}
        confirmLabel="Substituir vault"
        onConfirm={() => {
          setConfirm(false)
        }}
      />
      <Menu>
        <MenuTrigger asChild>
          <Button>Abrir menu</Button>
        </MenuTrigger>
        <MenuContent>
          <MenuItem icon={<Download aria-hidden="true" />} shortcut="⌘E">
            Exportar
          </MenuItem>
          <MenuItem icon={<Upload aria-hidden="true" />}>Importar…</MenuItem>
          <MenuItem disabled>Indisponível</MenuItem>
          <MenuSeparator />
          <MenuItem tone="danger" icon={<Trash2 aria-hidden="true" />}>
            Apagar
          </MenuItem>
        </MenuContent>
      </Menu>
      <Menu>
        <MenuTrigger asChild>
          <Button>Menu com escolha</Button>
        </MenuTrigger>
        <MenuContent>
          <MenuItem icon={<Download aria-hidden="true" />}>Uma ação antes</MenuItem>
          <MenuSeparator />
          <MenuRadioGroup value={density} values={DENSITIES} onValueChange={setDensity}>
            <MenuLabel>Densidade</MenuLabel>
            <MenuRadioItem value="confortavel" hint="Linhas altas, com a data de cada item.">
              Confortável
            </MenuRadioItem>
            <MenuRadioItem value="compacta" hint="Mais itens na tela, só o nome.">
              Compacta
            </MenuRadioItem>
            <MenuRadioItem value="lista">Lista simples, sem segunda linha</MenuRadioItem>
          </MenuRadioGroup>
        </MenuContent>
      </Menu>
      <Tooltip content="Uma dica">
        <Button variant="ghost">Passe o mouse</Button>
      </Tooltip>
    </div>
  )
}

function Page() {
  const [root, setRoot] = useState<ThemeId>(
    () =>
      THEMES.find((t) => t.id === new URL(location.href).searchParams.get('theme'))?.id ?? 'light',
  )
  const only = new URL(location.href).searchParams.get('only')
  useEffect(() => {
    document.documentElement.dataset['theme'] = root
    document.documentElement.dataset['scheme'] = themeInfo(root).scheme
  }, [root])
  return (
    <TooltipProvider>
      <main className="dev-page">
        <header className="dev-header">
          <h1>Primitivos</h1>
          <SegmentedControl
            label="Tema das camadas flutuantes"
            value={root}
            onValueChange={setRoot}
            options={THEMES.map((t) => ({ value: t.id, label: t.name }))}
          />
          <Overlays />
        </header>
        <div className="dev-columns">
          {THEMES.filter((t) => only === null || only.split(',').includes(t.id)).map((t) => (
            <Column key={t.id} theme={t.id} />
          ))}
        </div>
      </main>
    </TooltipProvider>
  )
}

const container = document.getElementById('root')
if (container === null) throw new Error('Missing #root')
createRoot(container).render(
  <StrictMode>
    <Page />
  </StrictMode>,
)
