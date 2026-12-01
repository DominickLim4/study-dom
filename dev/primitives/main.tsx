// Development page: every primitive of src/ui in both themes, side by side. Not part of the app build.
import { Download, Moon, Plus, Search, Settings, Sun, Trash2, Upload } from 'lucide-react'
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
  MenuSeparator,
  MenuTrigger,
  Meter,
  Notice,
  Panel,
  SegmentedControl,
  Spinner,
  Tooltip,
  TooltipProvider,
} from '@/ui'
import './primitives.css'

type Theme = 'light' | 'dark'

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
] as const

function Column({ theme }: { theme: Theme }) {
  const [choice, setChoice] = useState<'system' | 'light' | 'dark'>('system')
  return (
    <section className="dev-column" data-theme={theme} aria-label={`Tema ${theme}`}>
      <h2 className="dev-column-title">{theme === 'light' ? 'Claro' : 'Escuro'}</h2>

      <div className="dev-sheet">
        <h3>Tipografia</h3>
        <p className="dev-greeting">Boa noite. O vault está vazio.</p>
        <p className="dev-title">Título de tela, 24/600</p>
        <p>Corpo 14/400, com algarismos tabulares: 1.234,56 · 9.876,54</p>
        <p className="dev-small">Pequeno 12/400 em cinza secundário</p>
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

function Overlays() {
  const [confirm, setConfirm] = useState(false)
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
      <Tooltip content="Uma dica">
        <Button variant="ghost">Passe o mouse</Button>
      </Tooltip>
    </div>
  )
}

function Page() {
  const [root, setRoot] = useState<Theme>('light')
  useEffect(() => {
    document.documentElement.dataset['theme'] = root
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
            options={[
              { value: 'light', label: 'Camadas no claro' },
              { value: 'dark', label: 'Camadas no escuro' },
            ]}
          />
          <Overlays />
        </header>
        <div className="dev-columns">
          <Column theme="light" />
          <Column theme="dark" />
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
