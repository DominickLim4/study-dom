import type { ActionFailure } from '@/session'
import type { VaultFsErrorCode } from '@/platform/types'
import { ARCHIVE_LIMITS, type ArchiveProblem } from '@/vault'
import { formatBytes } from './format'

const importLimits = `${new Intl.NumberFormat('pt-BR').format(ARCHIVE_LIMITS.maxFiles)} arquivos ou ${formatBytes(ARCHIVE_LIMITS.maxTotalBytes)} descompactados`

const archiveProblems: Record<ArchiveProblem, string> = {
  'not-a-zip': 'Este arquivo não é um .zip válido.',
  'no-vault':
    'Este .zip não é um vault do study-dom: falta o arquivo .studydom/vault.json, ou ele está danificado.',
  'newer-schema':
    'Este vault foi exportado por uma versão mais nova do study-dom. Recarregue a página para receber a versão mais recente e tente de novo.',
  'unsafe-path': 'O .zip tem caminhos de arquivo inseguros ou inválidos e foi recusado.',
  'too-large': `O .zip passa do limite de importação (${importLimits}).`,
}

const importStorage: Partial<Record<VaultFsErrorCode, string>> = {
  changed:
    'O vault foi alterado (em outra aba, por exemplo) durante a importação. Nada foi substituído; tente de novo.',
  quota: 'Não há espaço suficiente neste navegador para importar este vault. Nada foi substituído.',
  unavailable:
    'O armazenamento do navegador ficou indisponível durante a importação. Nada foi substituído.',
  io: 'O navegador falhou ao gravar os arquivos. Nada foi substituído.',
}

const busy = 'Já há uma importação ou exportação em andamento. Espere ela terminar.'

export function importFailureMessage(failure: ActionFailure): string {
  switch (failure.kind) {
    case 'archive':
      return archiveProblems[failure.problem]
    case 'storage':
      return (
        importStorage[failure.code] ??
        `A importação falhou (${failure.code}). Nada foi substituído.`
      )
    case 'busy':
      return busy
    case 'not-ready':
      return 'Não há vault aberto para substituir.'
    case 'unexpected':
      return `A importação falhou: ${failure.detail}. Nada foi substituído.`
  }
}

export function exportFailureMessage(failure: ActionFailure): string {
  switch (failure.kind) {
    case 'busy':
      return busy
    case 'storage':
      return failure.code === 'unavailable'
        ? 'O vault deixou de estar disponível (foi substituído em outra aba?). Recarregue e tente de novo.'
        : `A exportação falhou (${failure.code}). O vault não foi alterado.`
    case 'not-ready':
      return 'Não há vault aberto para exportar.'
    case 'archive':
    case 'unexpected':
      return 'A exportação falhou. O vault não foi alterado.'
  }
}

export const settingsStrings = {
  title: 'Configurações',
  sectionsLabel: 'Seções das configurações',
  sections: {
    aparencia: 'Aparência',
    acessibilidade: 'Acessibilidade',
    revisao: 'Revisão',
    musica: 'Música',
    dados: 'Dados',
    sobre: 'Sobre',
  },
  leads: {
    aparencia: 'Como o study-dom aparece neste dispositivo.',
    acessibilidade: 'Ajustes para estudar do seu jeito. Valem neste dispositivo.',
    revisao:
      'Quantos cartões novos entram por dia e quanto lembrar. Vale para todos os dispositivos.',
    musica:
      'Um player do Spotify ou do YouTube dentro do app. Desligado até você ligar, em cada aparelho.',
    dados: 'Onde o vault fica, quanto ocupa e como guardar uma cópia.',
    sobre: 'Versão e compromissos do app.',
  },

  accessibility: {
    attentionTitle: 'Apoio à atenção (TDAH)',
    attentionText:
      'Um modo para manter o foco numa coisa de cada vez: menos distrações, o tempo à vista e o próximo passo claro. É para quem quiser, e liga e desliga na hora.',
    readingTitle: 'Leitura e visão',
    readingText:
      'Texto, espaço, movimento e contraste do jeito que fica melhor para ler. Vale com ou sem o modo de atenção, só neste aparelho.',
  },

  appearance: {
    themeTitle: 'Tema',
    themeText:
      'As cores do app inteiro, do texto ao código e aos desenhos. Salvo neste dispositivo.',
    themeLabel: 'Tema',
    system: 'Sistema',
    systemDescription: 'Segue o claro ou o escuro do sistema operacional.',
    lightGroup: 'Claros',
    darkGroup: 'Escuros',
    sampleGreeting: 'Boa noite.',
    sampleLine: 'Doze revisões hoje',
    sampleButton: 'Revisar',
    pairTitle: 'Claro e escuro do sistema',
    pairText: 'Os temas que o Sistema usa, e entre os quais “Alternar tema” troca.',
    pairLight: 'Quando o sistema estiver claro',
    pairDark: 'Quando o sistema estiver escuro',
    systemNow: (dark: boolean, name: string) =>
      `O sistema operacional está ${dark ? 'escuro' : 'claro'} agora, então o app usa ${name}.`,
    navigation: {
      rowTitle: 'Navegação',
      rowText:
        'Como chegar às áreas do app. Salvo neste dispositivo; no telefone, o menu é sempre o mesmo.',
      label: 'Navegação',
      sidebar: 'Barra lateral',
      sidebarDescription: 'As áreas em grupos à esquerda, com “Minhas notas” embaixo.',
      menubar: 'Barra de menus',
      menubarDescription:
        'As áreas numa barra no alto; cada uma abre um menu com o que tem dentro. A barra lateral aparece só em Notas.',
    },
    faces: {
      rowTitle: 'Fontes das notas',
      rowText:
        'Dos títulos e do texto das notas que não escolheram as suas, e da saudação do Início. Salvo neste dispositivo.',
      titles: 'Títulos',
      body: 'Texto',
      sampleTitle: 'Grafos',
      sampleText: 'Vértices e arestas.',
    },
  },

  music: {
    playerTitle: 'Player de música',
    playerText: 'Ligado ou desligado só neste aparelho.',
    libraryTitle: 'Minhas músicas',
    libraryText: 'Guardado no vault: segue para os outros aparelhos.',
    accountsTitle: 'Contas',
    accountsText:
      'Spotify ou YouTube vinculados para escolher das suas playlists. O vínculo fica só neste aparelho, nunca no vault.',
  },

  review: {
    title: 'Ritmo da revisão',
    text: 'Guardado no vault, junto com as notas.',
    loading: 'Lendo os ajustes…',
    newPerDay: 'Cartões novos por dia',
    newPerDayHint: 'Contados em todos os dispositivos. 0 pausa os cartões novos.',
    retention: 'Retenção desejada',
    retentionHint: 'Mais alta, revisões mais frequentes. O padrão é 90%.',
    outOfRange: (min: number, max: number) =>
      `Use um número inteiro de ${String(min)} a ${String(max)}.`,
    saveFailed: 'Não foi possível salvar no vault. O valor anterior continua valendo.',
  },

  data: {
    whereTitle: 'Onde ficam',
    whereText: 'Num armazenamento de arquivos do próprio navegador, só neste computador.',
    whereBody:
      'Nenhum dado sai deste navegador. Outro navegador, outro computador ou outro endereço deste app têm um vault separado; para levar o vault, exporte aqui e importe lá.',
    whereCaution: 'Limpar os dados deste site no navegador apaga o vault.',
    usageTitle: 'Uso',
    usageText: 'O que o navegador informa para este site.',
    vaultSize: 'Este vault',
    siteUsage: 'Armazenamento do site',
    usageOf: (used: string, quota: string) => `${used} de ${quota}`,
    usageUnknown: 'O navegador não informa o uso.',
    measuring: 'Medindo…',
    measureFailed: 'Não foi possível medir.',
    persistence: 'Persistência',
    persistenceStates: {
      unknown: '—',
      asking: 'Aguardando resposta do navegador',
      granted: 'Concedida: o navegador não apaga o vault para liberar espaço.',
      'not-granted':
        'Não concedida: se faltar espaço no disco, o navegador pode apagar os dados deste site.',
    },
    askPersistence: 'Pedir de novo',
    overLimits: `Este vault passa do limite de importação (${importLimits}). A exportação funciona, mas o .zip não poderá ser importado de volta nesta versão.`,
    exportTitle: 'Cópia de segurança',
    exportText: 'Um .zip com todos os arquivos do vault.',
    exportAction: 'Exportar vault',
    lastExport: 'Última exportação',
    never: 'Nunca',
    exported: (fileName: string) => `Exportado: ${fileName}`,
    importTitle: 'Importar',
    importText: 'Substitui o vault inteiro por um .zip exportado.',
    vaultTitle: 'Este vault',
    vaultText: 'Gravado no próprio vault, em .studydom/vault.json.',
    createdAt: 'Criado em',
    vaultId: 'Identificador',
    schema: 'Formato',
  },

  import: {
    action: 'Importar vault…',
    reading: 'Lendo o arquivo…',
    fileLabel: 'Arquivo .zip do vault',
    confirmTitle: 'Substituir o vault?',
    confirmBody:
      'O vault atual será apagado e substituído pelo conteúdo deste arquivo. Se quiser guardar o atual, cancele e exporte antes.',
    confirmAction: 'Substituir vault',
    importing: 'Importando…',
    file: 'Arquivo',
    contents: 'Conteúdo',
    createdAt: 'Vault criado em',
    busyNote: 'Arquivos grandes levam alguns segundos; não feche esta aba.',
    done: (files: string) => `Vault importado: ${files}.`,
    readFailed: 'Não foi possível ler este arquivo.',
  },

  about: {
    versionTitle: 'Versão',
    versionText: 'A versão deste app.',
    privacyTitle: 'Privacidade',
    privacyText: 'O que o app faz com os seus dados.',
    privacy: [
      'Sem contas, sem servidor e sem telemetria: o app não envia nada sobre o seu uso.',
      'Fontes e ícones vêm junto com o app; nenhuma página externa é carregada, a não ser o player de música, se você o ligar em Música.',
    ],
  },
} as const
