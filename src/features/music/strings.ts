import type { MusicProvider, MusicSource } from '@/vault'
import type { LinkRejection } from './links'

const providers: Record<MusicProvider, string> = { spotify: 'Spotify', youtube: 'YouTube' }

const kinds: Record<MusicSource['kind'], string> = {
  playlist: 'Playlist',
  album: 'Álbum',
  track: 'Faixa',
  artist: 'Artista',
  episode: 'Episódio',
  show: 'Podcast',
  video: 'Vídeo',
}

const rejections: Record<LinkRejection, string> = {
  empty: 'Cole o link de uma playlist, álbum, faixa ou vídeo.',
  'too-long': 'Esse texto é longo demais para ser um link.',
  'not-a-link': 'Isso não parece um link. Cole só o endereço copiado do Spotify ou do YouTube.',
  'unknown-service': 'Só links do Spotify, do YouTube e do YouTube Music funcionam aqui.',
  unsupported:
    'Esse link não aponta para algo que dê para tocar aqui (playlist, álbum, faixa, artista, episódio, podcast ou vídeo).',
  'short-link':
    'Links curtos (spotify.link) só o Spotify sabe abrir. Abra o link e copie o endereço completo de open.spotify.com.',
  'invalid-id': 'O link está incompleto ou foi alterado: o identificador não é válido.',
}

export const musicStrings = {
  providerName: (provider: MusicProvider) => providers[provider],
  kindName: (kind: MusicSource['kind']) => kinds[kind],
  sourceLabel: (source: MusicSource) => `${providers[source.provider]} · ${kinds[source.kind]}`,
  rejection: (reason: LinkRejection) => rejections[reason],

  module: {
    label: 'Música',
    nothing: 'Música',
    offline: 'Sem conexão',
    openDock: (name: string | null) =>
      name === null ? 'Abrir o player de música' : `Música: ${name}. Abrir o player`,
    closeDock: (name: string | null) =>
      name === null ? 'Esconder o player de música' : `Música: ${name}. Esconder o player`,
    offlineHint: 'Sem conexão: o player precisa da internet para tocar.',
    play: 'Tocar',
    pause: 'Pausar',
  },

  dock: {
    label: 'Player de música',
    library: 'Minhas músicas',
    showLibrary: 'Mostrar Minhas músicas',
    hideLibrary: 'Esconder Minhas músicas',
    minimize: 'Minimizar o player',
    close: 'Fechar o player',
    frameTitle: (name: string, provider: MusicProvider) =>
      `Player do ${providers[provider]}: ${name}`,
    youtubePaused: 'YouTube pausado: ele só toca com o player à vista.',
    youtubeStopped:
      'YouTube parado: ele só toca com o player à vista. Abra o player para continuar.',
    offline: 'Sem conexão. O player volta a carregar quando a internet voltar.',
    loaded: (name: string) => `Carregado no player: ${name}.`,
  },

  library: {
    empty: 'Nenhuma música salva ainda. Cole o link de uma playlist ou de um vídeo para começar.',
    loading: 'Lendo Minhas músicas…',
    readFailed: 'Não foi possível ler Minhas músicas do vault.',
    skipped: (count: number) =>
      count === 1
        ? '1 item do arquivo de configurações não pôde ser lido. Ele continua no arquivo, sem alteração.'
        : `${String(count)} itens do arquivo de configurações não puderam ser lidos. Eles continuam no arquivo, sem alteração.`,
    unreadable:
      'O arquivo .studydom/settings.json do vault está danificado. Nada será gravado nele até ser corrigido.',
    play: (name: string) => `Tocar ${name}`,
    playing: 'No player',
    actions: (name: string) => `Ações de ${name}`,
    rename: 'Renomear',
    moveUp: 'Mover para cima',
    moveDown: 'Mover para baixo',
    remove: 'Remover',
    renameLabel: (name: string) => `Novo nome de ${name}`,
    save: 'Salvar',
    cancel: 'Cancelar',
    removed: (name: string) => `${name} saiu de Minhas músicas.`,
    errors: {
      full: 'Minhas músicas já tem o máximo de itens. Remova algum antes de adicionar outro.',
      duplicate: 'Isso já está em Minhas músicas.',
      'not-found': 'Esse item não está mais na lista (foi mudado em outro aparelho?).',
      invalid: 'Dê um nome de 1 a 80 caracteres.',
      unreadable:
        'O arquivo de configurações do vault está danificado; nada foi gravado para não perder o que há nele.',
      storage: 'Não foi possível gravar no vault. Nada mudou.',
    },
  },

  add: {
    open: 'Adicionar por link…',
    title: 'Adicionar por link',
    link: 'Link',
    linkPlaceholder: 'https://open.spotify.com/playlist/…',
    recognized: (label: string) => `Reconhecido: ${label}`,
    name: 'Nome',
    namePlaceholder: 'Como você quer chamar',
    save: 'Salvar',
    saveAndPlay: 'Salvar e tocar',
    cancel: 'Cancelar',
    added: (name: string) => `${name} entrou em Minhas músicas.`,
  },

  settings: {
    toggle: 'Ligar o player de música neste aparelho',
    on: 'Ligado neste aparelho.',
    off: 'Desligado. Com ele desligado, o app não faz nenhuma conexão com outros sites.',
    saveFailed: 'Não foi possível guardar a escolha neste aparelho; o player continua desligado.',
    offSaveFailed:
      'O player foi desligado, mas a escolha não pôde ser guardada: ao recarregar ele pode voltar ligado.',
    whatLeaves: [
      'O player é a página oficial do Spotify ou do YouTube, carregada dentro do app. Ao abrir uma música, o seu navegador conecta direto com esse serviço, que vê o que veria em qualquer site com um player incorporado: o seu endereço de internet, o navegador, o endereço deste app e o que você toca.',
      'Nada do vault é enviado: nem notas, nem tarefas, nem nomes de arquivos. Nenhum código desses serviços roda dentro do app.',
      'No Spotify, sem a conta aberta neste navegador, o player toca prévias de 30 segundos.',
      'Você pode desligar quando quiser; desligado, o player some e nenhuma conexão é feita.',
    ],
    libraryOff:
      'A lista fica guardada no vault mesmo com o player desligado. Ligue o player para tocar.',
  },

  commands: {
    group: 'Música',
    openPlayer: 'Abrir o player de música',
    hidePlayer: 'Esconder o player de música',
    closePlayer: 'Fechar o player de música',
    addByLink: 'Adicionar música por link…',
    play: (name: string) => `Tocar ${name}`,
    resume: 'Continuar a música',
    pause: 'Pausar a música',
    setup: 'Ligar o player de música…',
  },
} as const
