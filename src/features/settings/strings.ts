import type { ActionFailure } from '@/session'
import type { DesktopSystem, PickedVaultFolder, VaultFsErrorCode } from '@/platform/types'
import { ARCHIVE_LIMITS, type ArchiveProblem } from '@/vault'
import { formatBytes } from './format'

const importLimits = `${new Intl.NumberFormat('pt-BR').format(ARCHIVE_LIMITS.maxFiles)} arquivos ou ${formatBytes(ARCHIVE_LIMITS.maxTotalBytes)} descompactados`

const archiveProblems: Record<ArchiveProblem, string> = {
  'not-a-zip': 'Este arquivo não é uma cópia de segurança do study-dom.',
  'no-vault':
    'Este arquivo não é uma cópia de segurança do study-dom, ou está danificado (falta o .studydom/vault.json).',
  'newer-schema':
    'Esta cópia foi feita por uma versão mais nova do study-dom. Recarregue a página para receber a versão mais recente e tente de novo.',
  'unsafe-path': 'Esta cópia tem nomes de arquivo inseguros ou inválidos e foi recusada.',
  'too-large': `Esta cópia passa do limite que o app consegue restaurar (${importLimits}).`,
}

const importStorage: Partial<Record<VaultFsErrorCode, string>> = {
  changed:
    'Seus dados mudaram (em outra aba, por exemplo) enquanto a cópia era restaurada. Nada foi substituído; tente de novo.',
  quota:
    'Não há espaço suficiente neste navegador para restaurar esta cópia. Nada foi substituído.',
  unavailable:
    'O armazenamento do navegador ficou indisponível durante a restauração. Nada foi substituído.',
  io: 'O navegador falhou ao gravar os arquivos. Nada foi substituído.',
}

const busy = 'Já há uma cópia sendo feita ou restaurada. Espere ela terminar.'

const folderProblems: Record<'not-empty' | 'unsaved' | 'unsupported', string> = {
  'not-empty':
    'Esta pasta já tem outros arquivos. Escolha uma pasta vazia, ou a pasta onde seus estudos já estão.',
  unsaved:
    'Há texto que ainda não foi salvo. Espere salvar, ou desfaça a última mudança, e tente de novo.',
  unsupported: 'Neste aparelho seus estudos não ficam numa pasta.',
}

const folderStorage: Partial<Record<VaultFsErrorCode, string>> = {
  quota: 'Não há espaço livre no disco dessa pasta. Nada foi alterado.',
  unavailable:
    'A pasta deixou de estar disponível (foi movida, ou o disco saiu). Nada foi alterado.',
  io: 'O computador falhou ao gravar na pasta. Nenhuma outra pasta foi alterada.',
}

/** Why a vault folder could not be used (picked, switched to, or restored into). */
export function folderFailureMessage(failure: ActionFailure): string {
  switch (failure.kind) {
    case 'folder':
      return folderProblems[failure.problem]
    case 'archive':
      return archiveProblems[failure.problem]
    case 'storage':
      return folderStorage[failure.code] ?? `Não foi possível usar esta pasta (${failure.code}).`
    case 'busy':
      return 'O app ainda está terminando outra tarefa. Espere ela acabar e tente de novo.'
    case 'not-ready':
      return 'Seus dados ainda não foram abertos. Tente de novo em seguida.'
    case 'unexpected':
      return `Não foi possível usar esta pasta: ${failure.detail}.`
  }
}

export function importFailureMessage(failure: ActionFailure): string {
  switch (failure.kind) {
    case 'archive':
      return archiveProblems[failure.problem]
    case 'storage':
      return (
        importStorage[failure.code] ??
        `A restauração falhou (${failure.code}). Nada foi substituído.`
      )
    case 'busy':
      return busy
    case 'not-ready':
      return 'Seus dados ainda não foram abertos; não há o que substituir.'
    case 'unexpected':
      return `A restauração falhou: ${failure.detail}. Nada foi substituído.`
    case 'folder':
      return folderProblems[failure.problem]
  }
}

export function exportFailureMessage(failure: ActionFailure): string {
  switch (failure.kind) {
    case 'busy':
      return busy
    case 'storage':
      return failure.code === 'unavailable'
        ? 'Seus dados deixaram de estar disponíveis (foram substituídos em outra aba?). Recarregue e tente de novo.'
        : `A cópia falhou (${failure.code}). Seus dados não foram alterados.`
    case 'not-ready':
      return 'Seus dados ainda não foram abertos; não há o que copiar.'
    case 'archive':
    case 'folder':
    case 'unexpected':
      return 'A cópia falhou. Seus dados não foram alterados.'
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
    revisao: 'Quantos cartões novos entram por dia, quanto lembrar e como as aulas começam.',
    musica:
      'Um player do Spotify ou do YouTube dentro do app. Desligado até você ligar, em cada aparelho.',
    dados: 'Uma cópia de segurança do que você guardou, onde seus dados ficam e quanto ocupam.',
    sobre: 'Versão e compromissos do app.',
  },

  accessibility: {
    attentionTitle: 'Apoio à atenção (TDAH)',
    attentionText:
      'Um modo para manter o foco numa coisa de cada vez: menos distrações, o tempo à vista e o próximo passo claro. É para quem quiser, e liga e desliga na hora.',
    readingTitle: 'Leitura e visão',
    readingText:
      'Texto, espaço, movimento e contraste do jeito que fica melhor para ler. Vale com ou sem o modo de atenção, só neste aparelho.',
    guidesTitle: 'Guias',
    guidesText:
      'Balões que mostram, na primeira visita a cada parte do app, para que ela serve e como usar. Valem neste aparelho.',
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
    groups: { classic: 'Prontos', cozy: 'Aconchegantes', mine: 'Seus temas' },
    customDescription: (scheme: 'light' | 'dark') =>
      scheme === 'light' ? 'Claro, criado por você.' : 'Escuro, criado por você.',
    /** The sample's greeting, by the time of day as Início's (features/home/greeting.ts). */
    sampleGreeting: (now: Date) => {
      const hour = now.getHours()
      if (hour >= 5 && hour < 12) return 'Bom dia.'
      if (hour >= 12 && hour < 18) return 'Boa tarde.'
      return 'Boa noite.'
    },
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
    areas: {
      rowTitle: 'Áreas do app',
      rowText:
        'A ordem das áreas, os grupos e quais aparecem na barra. Cada área fica no grupo logo acima dela. Fica guardado com seus dados e vale em todos os aparelhos.',
    },
    creator: {
      rowTitle: 'Seus temas',
      rowText:
        'Crie um tema com suas cores e fontes. Ele fica guardado com seus dados e vai junto para os outros aparelhos; o tema em uso continua sendo escolhido em cada aparelho.',
    },
    faces: {
      rowTitle: 'Fontes das notas',
      rowText:
        'Dos títulos e do texto das notas que não escolheram as suas, e da saudação do Início. Salvo neste dispositivo.',
      titles: 'Títulos',
      body: 'Texto',
      sampleTitle: 'Grafos',
      sampleText: 'Vértices e arestas.',
      override: (theme: string, title: string | null, body: string | null) =>
        `Enquanto o tema ${theme} estiver em uso, ${
          title !== null && body !== null
            ? `os títulos usam ${title} e o texto usa ${body}`
            : title !== null
              ? `os títulos usam ${title}`
              : `o texto usa ${body ?? ''}`
        }, como o tema pede.`,
    },
  },

  music: {
    playerTitle: 'Player de música',
    playerText: 'Ligado ou desligado só neste aparelho.',
    libraryTitle: 'Minhas músicas',
    libraryText: 'Guardado com seus dados: vai junto para os outros aparelhos.',
    accountsTitle: 'Contas',
    accountsText:
      'Spotify ou YouTube vinculados para escolher das suas playlists. O vínculo fica só neste aparelho, nunca junto com seus dados.',
  },

  lessons: {
    title: 'Aulas',
    text: 'Vale neste dispositivo.',
    pretest: 'Perguntar antes da aula',
    pretestText:
      'Ao abrir uma aula ainda não concluída, até três perguntas dela aparecem antes do texto.',
  },

  review: {
    title: 'Ritmo da revisão',
    text: 'Guardado com seus dados, junto com as notas.',
    loading: 'Lendo os ajustes…',
    newPerDay: 'Cartões novos por dia',
    newPerDayHint: 'Contados em todos os dispositivos. 0 pausa os cartões novos.',
    retention: 'Retenção desejada',
    retentionHint: 'Mais alta, revisões mais frequentes. O padrão é 90%.',
    outOfRange: (min: number, max: number) =>
      `Use um número inteiro de ${String(min)} a ${String(max)}.`,
    saveFailed: 'Não foi possível salvar. O valor anterior continua valendo.',
    settingsUnreadable:
      'O arquivo de configurações (.studydom/settings.json) está danificado. Para não perder o que há nele, nada foi gravado. Corrija ou restaure o arquivo e tente de novo.',
  },

  data: {
    healthTitle: 'Saúde dos dados',
    healthText:
      'Links quebrados, notas soltas, cartões com defeito e o que mais houver para arrumar.',
    healthOpen: 'Ver a saúde dos dados',
    whereTitle: 'Onde ficam',
    whereText: 'Dentro deste navegador, só neste computador.',
    whereBody:
      'Nada sai deste navegador. Outro navegador ou outro computador começa vazio; para levar seus dados, faça uma cópia de segurança aqui e restaure lá.',
    whereCaution: 'Limpar os dados deste site no navegador apaga tudo o que você guardou aqui.',
    usageTitle: 'Uso',
    usageText: 'O que o navegador informa para este site.',
    vaultSize: 'Seus dados',
    siteUsage: 'Armazenamento do site',
    usageOf: (used: string, quota: string) => `${used} de ${quota}`,
    usageUnknown: 'O navegador não informa o uso.',
    measuring: 'Medindo…',
    measureFailed: 'Não foi possível medir.',
    persistence: 'Persistência',
    persistenceStates: {
      unknown: '—',
      asking: 'Aguardando resposta do navegador',
      granted: 'Concedida: o navegador não apaga seus dados para liberar espaço.',
      'not-granted':
        'Não concedida: se faltar espaço no disco, o navegador pode apagar os dados deste site.',
    },
    askPersistence: 'Pedir de novo',
    overLimits: `Seus dados passam do limite que o app consegue restaurar (${importLimits}). A cópia de segurança funciona, mas não poderá ser restaurada nesta versão.`,
    exportTitle: 'Cópia de segurança',
    exportText:
      'Um arquivo com tudo o que você guardou aqui. Guarde-o fora do navegador para não perder nada.',
    exportTextFolder:
      'Um arquivo com tudo o que está na pasta, para guardar em outro lugar ou abrir no study-dom do navegador.',
    exportAction: 'Fazer cópia de segurança',
    more: 'Mais opções de cópia de segurança',
    lastExport: 'Última cópia',
    never: 'Nunca',
    exported: (fileName: string) => `Cópia salva: ${fileName}`,
    folderTitle: 'Pasta do cofre',
    folderText: 'Uma pasta comum deste computador. Cada nota é um arquivo de texto dentro dela.',
    folderLabel: 'Pasta em uso',
    folderReading: 'Consultando…',
    folderUnknown: 'O app não conseguiu dizer qual é.',
    folderSwitch: 'Trocar pasta…',
    folderNote:
      'A pasta atual fica exatamente como está. Ao trocar, o app reinicia para abrir a outra.',
    sizeText: 'O tamanho dos seus estudos, somando os arquivos da pasta.',
    vaultTitle: 'Detalhes técnicos',
    vaultText: 'Para conferir de qual cópia se trata. Gravado em .studydom/vault.json.',
    createdAt: 'Criado em',
    vaultId: 'Identificador',
    schema: 'Formato',
  },

  import: {
    action: 'Restaurar uma cópia…',
    reading: 'Lendo o arquivo…',
    fileLabel: 'Arquivo da cópia de segurança',
    confirmTitle: 'Substituir seus dados?',
    confirmBody:
      'Tudo o que está aqui agora será apagado e trocado pelo conteúdo desta cópia. Se quiser guardar o que está aqui, cancele e faça uma cópia de segurança antes.',
    confirmAction: 'Substituir meus dados',
    importing: 'Restaurando…',
    file: 'Arquivo',
    contents: 'Conteúdo',
    createdAt: 'Começado em',
    busyNote: 'Arquivos grandes levam alguns segundos; não feche esta aba.',
    done: (files: string) => `Cópia restaurada: ${files}.`,
    readFailed: 'Não foi possível ler este arquivo.',
    folder: {
      confirmTitle: 'Restaurar numa pasta vazia?',
      confirmBody:
        'A cópia vai para uma pasta vazia que você escolhe a seguir, e o app passa a usar essa pasta. Nenhuma outra pasta é alterada.',
      confirmAction: 'Escolher pasta vazia…',
      notEmpty: (name: string) =>
        `A pasta “${name}” não está vazia. Escolha uma pasta vazia para a cópia, ou crie uma nova no próprio diálogo.`,
      busyNote: 'Arquivos grandes levam alguns segundos; não feche o app.',
    },
  },

  vaultFolder: {
    choose: 'Escolher pasta do cofre',
    choosing: 'Esperando a pasta…',
    pickFailed: 'A janela de escolher pasta não abriu. Tente de novo.',
    other: (name: string) =>
      `A pasta “${name}” já tem outros arquivos. Escolha uma pasta vazia, ou a pasta onde seus estudos já estão.`,
    drive: (name: string) =>
      `“${name}” é uma unidade inteira, como a de um pendrive. Escolha uma pasta dentro dela, ou crie uma nova no próprio diálogo.`,
    system: (name: string, system: DesktopSystem) =>
      `“${name}” é uma pasta do sistema, ou a sua pasta pessoal inteira, e o cofre não pode ficar nela. Escolha uma pasta em Documentos, ${desktopNames[system]} ou no Google Drive, ou crie uma nova lá pelo próprio diálogo.`,
    unusable: (name: string, system: DesktopSystem) =>
      `O app não consegue usar a pasta “${name}”: ela é um atalho para outra pasta, ou o ${systemNames[system]} não deixa abri-la. Escolha a pasta de verdade, ou outra pasta.`,
    emptyTitle: 'Começar do zero nesta pasta?',
    emptyBody: (name: string) =>
      `A pasta “${name}” está vazia: o app começa com tudo vazio nela. Seus estudos de agora continuam na pasta atual, e você volta a eles escolhendo aquela pasta de novo.`,
    emptyAction: 'Começar nesta pasta',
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

const systemNames: Record<DesktopSystem, string> = { windows: 'Windows', macos: 'macOS' }

/** The desktop folder as each system names it in Portuguese, with its article. */
const desktopNames: Record<DesktopSystem, string> = {
  windows: 'na Área de Trabalho',
  macos: 'na Mesa',
}

/** Why a picked folder cannot hold the vault, in the person's words; null when it can. */
export function folderRefusal(folder: PickedVaultFolder, system: DesktopSystem): string | null {
  switch (folder.contents) {
    case 'empty':
    case 'vault':
      return null
    case 'other':
      return settingsStrings.vaultFolder.other(folder.name)
    case 'drive':
      return settingsStrings.vaultFolder.drive(folder.name)
    case 'system':
      return settingsStrings.vaultFolder.system(folder.name, system)
    case 'unusable':
      return settingsStrings.vaultFolder.unusable(folder.name, system)
  }
}
