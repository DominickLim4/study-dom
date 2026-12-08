import type { FileGroup } from '@/service-worker/protocol'

export const offlineSettingsStrings = {
  title: 'Uso offline',
  text: 'O app fica guardado neste navegador e abre sem internet. Seus dados não dependem disso.',
  states: {
    off: 'Indisponível nesta versão de desenvolvimento.',
    starting: 'Preparando…',
    on: 'Ativo: o app abre sem rede, com o que já foi baixado.',
    failed:
      'Indisponível neste navegador ou nesta janela (por exemplo, numa janela privada). O app funciona normalmente com rede.',
  },
  status: 'Situação',
  parts: 'Partes do app',
  groups: {
    shell: 'Base do app (sempre baixada)',
    notes: 'Editor de notas',
    fonts: 'Fontes das notas (Fraunces, Newsreader, Bricolage)',
    code: 'Editor de código e JavaScript',
    python: 'Python',
    drawings: 'Desenhos (Excalidraw e fontes)',
    other: 'Problemas, cursos, revisão e roadmaps',
  } satisfies Record<FileGroup, string>,
  downloaded: 'baixado',
  partly: (have: string, total: string) => `${have} de ${total}`,
  notYet: 'não baixado',
  measuring: 'Consultando…',
  unknown: 'O navegador não informou o que está guardado.',
  missing: (size: string) => `Falta baixar ${size}.`,
  allThere: 'Tudo baixado: todas as partes funcionam sem rede.',
  downloadAll: (size: string) => `Baixar tudo para uso offline (${size})`,
  progressLabel: 'Download para uso offline',
  progress: (loaded: string, total: string) => `${loaded} de ${total}`,
  cancel: 'Cancelar',
  cancelled: 'Download interrompido. O que já veio fica guardado; continue quando quiser.',
  failed:
    'O download parou (sem conexão?). O que já veio fica guardado; tente de novo com a rede de volta.',
  done: 'Tudo baixado.',
  clear: 'Apagar o app guardado para uso offline',
  more: 'Mais opções do uso offline',
  clearNote: 'Apagar o app guardado não toca nos seus dados.',
  cleared: 'App guardado para uso offline apagado. Seus dados não foram alterados.',
  clearFailed: 'Não foi possível apagar o app guardado para uso offline.',
  install:
    'Instalar: no Chrome ou no Edge, pelo ícone de instalar na barra de endereço; no Safari, em Arquivo › Adicionar ao Dock (Mac) ou Compartilhar › Adicionar à Tela de Início (iPhone).',
  update: {
    current: 'Esta é a versão mais recente que o app encontrou.',
    available: (version: string | null) =>
      version === null ? 'Há uma versão nova pronta.' : `A versão ${version} está pronta.`,
    applying: 'Salvando e atualizando…',
    blocked: 'A atualização esperou: há texto não salvo.',
    action: 'Atualizar',
    unsupported: 'Sem verificação de versão nova neste navegador.',
  },
  /** The app installed on the computer, which updates from the published releases. */
  appUpdate: {
    look: 'Procurar atualização',
    checking: 'Procurando versão nova…',
    checkFailed: 'Não foi possível procurar versão nova (sem conexão?). Nada mudou.',
    installFailed: (version: string) =>
      `A versão ${version} não pôde ser instalada (download interrompido ou arquivo recusado). Nada mudou neste computador.`,
    installedUnsaved: (version: string) =>
      `A versão ${version} já está instalada, mas há texto não salvo: o app continua aberto e a versão nova abre na próxima vez que ele abrir.`,
    retry: 'Tentar de novo',
  },
} as const
