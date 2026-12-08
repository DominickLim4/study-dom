import type { MusicProvider, MusicSource } from '@/vault'
import type { AccountStatus } from './accounts/accounts'
import type { AccountErrorCode } from './accounts/errors'
import type { StateRejection } from './accounts/pending'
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
    youtubeRefused:
      'O YouTube não toca dentro do app no Mac: o player dele só aceita tocar em páginas da web. Ouça no navegador, ou use um link do Spotify.',
    openOnYoutube: 'Abrir no YouTube',
  },

  library: {
    empty: 'Nenhuma música salva ainda. Cole o link de uma playlist ou de um vídeo para começar.',
    loading: 'Lendo Minhas músicas…',
    readFailed: 'Não foi possível ler Minhas músicas.',
    skipped: (count: number) =>
      count === 1
        ? '1 item do arquivo de configurações não pôde ser lido. Ele continua no arquivo, sem alteração.'
        : `${String(count)} itens do arquivo de configurações não puderam ser lidos. Eles continuam no arquivo, sem alteração.`,
    unreadable:
      'O arquivo de configurações (.studydom/settings.json) está danificado. Nada será gravado nele até ser corrigido.',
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
        'O arquivo de configurações está danificado; nada foi gravado para não perder o que há nele.',
      storage: 'Não foi possível salvar. Nada mudou.',
    },
  },

  add: {
    open: 'Adicionar por link…',
    title: 'Adicionar por link',
    link: 'Link',
    linkPlaceholder: 'https://open.spotify.com/playlist/…',
    recognized: (label: string) => `Reconhecido: ${label}`,
    name: 'Nome',
    namePlaceholder: 'Como você quer chamar…',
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
    whatLeavesTitle: 'O que sai do app',
    whatLeaves: [
      'O player é a página oficial do Spotify ou do YouTube, carregada dentro do app. Ao abrir uma música, o seu navegador conecta direto com esse serviço, que vê o que veria em qualquer site com um player incorporado: o seu endereço de internet, o navegador, o endereço deste app e o que você toca.',
      'Nada dos seus dados é enviado: nem notas, nem tarefas, nem nomes de arquivos. Nenhum código desses serviços roda dentro do app.',
      'No Spotify, sem a conta aberta neste navegador, o player toca prévias de 30 segundos.',
      'Você pode desligar quando quiser; desligado, o player some e nenhuma conexão é feita.',
    ],
    libraryOff:
      'A lista fica guardada com seus dados mesmo com o player desligado. Ligue o player para tocar.',
  },

  accounts: {
    title: (provider: MusicProvider) => providers[provider],
    status: {
      unlinked: 'Não conectado',
      linking: 'Conectando…',
      linked: 'Conectado',
      ended: 'Vínculo terminado',
    } satisfies Record<AccountStatus, string>,
    playerOff:
      'Ligue o player neste aparelho para conectar uma conta. Desligado, o app não fala com nenhum serviço.',
    clientId: (provider: MusicProvider) =>
      provider === 'spotify' ? 'Client ID do app no Spotify' : 'ID do cliente OAuth do Google',
    clientIdPlaceholder: (provider: MusicProvider) =>
      provider === 'spotify'
        ? '32 letras e números, como 0a1b2c…'
        : '1234…-abc….apps.googleusercontent.com',
    saveClientId: 'Salvar Client ID',
    clientIdSaved: 'Client ID guardado neste aparelho.',
    clientIdInvalid: (provider: MusicProvider) =>
      provider === 'spotify'
        ? 'Isso não parece um Client ID do Spotify: são 32 letras de a a f e números, copiados de Settings no painel do app.'
        : 'Isso não parece um ID do cliente do Google: ele termina em .apps.googleusercontent.com.',
    clientIdStorage: 'Não foi possível guardar o Client ID neste aparelho.',
    clientIdMissing: 'Cole o Client ID do seu app antes de conectar (veja como criar, abaixo).',
    connect: (provider: MusicProvider) => `Conectar ao ${providers[provider]}`,
    reconnect: 'Entrar de novo',
    disconnect: 'Desconectar',
    youtubeLasts: 'O vínculo com o YouTube dura cerca de uma hora; depois, é só entrar de novo.',
    youtubeEnded:
      'O vínculo com o YouTube dura cerca de uma hora e terminou. Entre de novo para ver as suas playlists.',
    howTo: (provider: MusicProvider) =>
      provider === 'spotify'
        ? 'Como criar o seu app no Spotify'
        : 'Como criar o seu cliente no Google Cloud',
    redirectLabel: 'URI de retorno a registrar',
    originLabel: 'Origem JavaScript a registrar',
    copy: 'Copiar',
    copied: 'Copiado',
    copyLabel: (what: string) => `Copiar ${what}`,
    copiedLabel: (what: string) => `Copiado: ${what}`,
    copyFailed: 'Não foi possível copiar; selecione o texto e copie à mão.',
    spotifySteps: [
      'Abra developer.spotify.com/dashboard e entre com a sua conta. O Spotify exige que o dono do app tenha Premium.',
      'Crie um app (Create app). Em “Which API/SDKs”, marque Web API.',
      'Em Redirect URIs, registre exatamente o endereço abaixo e salve.',
      'Em User Management, adicione o e-mail da sua conta do Spotify: em modo de desenvolvimento só contas da lista (até 5) entram.',
      'Copie o Client ID (em Settings do app) e cole no campo acima.',
    ],
    spotifyLoopback:
      'Em desenvolvimento, o Spotify só aceita http://127.0.0.1:<porta>, nunca localhost: abra o app por 127.0.0.1 e registre esse endereço.',
    spotifyOnLocalhost: (address: string) =>
      `Este app está aberto por localhost, que o Spotify recusa. Abra por ${address} e registre esse endereço.`,
    googleSteps: [
      'Em console.cloud.google.com, crie um projeto e ative a YouTube Data API v3.',
      'Em Google Auth Platform › Público, escolha Externo, mantenha em teste e adicione a sua conta em Usuários de teste.',
      'Em Clientes, crie um ID do cliente OAuth do tipo Aplicativo da Web.',
      'Registre a origem e a URI de retorno abaixo, exatamente como estão.',
      'Copie o ID do cliente (termina em .apps.googleusercontent.com) e cole no campo acima.',
    ],
    mismatchHint:
      'Se a página do serviço mostrar redirect_uri_mismatch ou INVALID_CLIENT, o endereço registrado não é idêntico ao mostrado aqui, ou o Client ID está errado.',
    revoke: (provider: MusicProvider) =>
      provider === 'spotify'
        ? 'Desconectado neste aparelho. Para tirar o acesso do app da sua conta, use spotify.com › Conta › Gerenciar apps.'
        : 'Desconectado neste aparelho. Para tirar o acesso do app da sua conta, use myaccount.google.com › Segurança › Apps e serviços de terceiros.',
    linked: (provider: MusicProvider) =>
      `${providers[provider]} conectado. As suas playlists aparecem em Minhas músicas e no player.`,
    discarded:
      'Um retorno de login chegou com o player desligado neste aparelho e foi descartado. Nada foi guardado.',
    state: {
      malformed: 'O retorno do login veio num formato que o app não aceita. Nada foi guardado.',
      unknown:
        'O retorno do login não corresponde a um pedido feito nesta aba. Nada foi guardado; tente conectar de novo.',
      reused: 'Esse retorno de login já foi usado uma vez. Nada foi guardado.',
      expired:
        'O pedido de login venceu (mais de 10 minutos). Nada foi guardado; tente conectar de novo.',
      'wrong-provider':
        'O retorno do login veio de outro serviço que não o pedido. Nada foi guardado.',
    } satisfies Record<StateRejection | 'malformed', string>,
    errors: {
      off: 'O player está desligado neste aparelho ou a conta não está conectada.',
      'no-client-id': 'Cole o Client ID do seu app antes de conectar.',
      unsaved:
        'Não foi possível salvar o que está aberto, então o app não saiu da página. Salve ou copie o texto e tente de novo.',
      'no-session-storage':
        'O navegador não deixou guardar o pedido de login nesta aba (armazenamento da sessão bloqueado).',
      denied: 'O acesso não foi autorizado na página do serviço. Nada foi guardado.',
      'invalid-client':
        'O serviço recusou o Client ID ou a URI de retorno. Confira o Client ID nesta tela e se a URI registrada no painel é exatamente a mostrada em “Como criar”.',
      'code-rejected': 'O código de login venceu ou já foi usado. Tente conectar de novo.',
      expired: 'O acesso à conta venceu ou foi retirado. Conecte de novo.',
      'not-allowed':
        'O Spotify recusou esta conta (403). Em modo de desenvolvimento, só contas adicionadas em User Management no painel do app podem usar, e o dono do app precisa ter Premium.',
      forbidden:
        'O YouTube recusou o pedido (403). Confira se a YouTube Data API v3 está ativa no projeto e se a sua conta é usuária de teste.',
      'rate-limited': 'Pedidos demais ao serviço. Espere um pouco antes de tentar de novo.',
      offline: 'Sem conexão, ou o serviço não respondeu. Tente de novo quando a internet voltar.',
      unavailable: 'O serviço está com problemas agora. Tente de novo mais tarde.',
      unexpected: 'Resposta inesperada do serviço. Nada foi alterado.',
      scope: 'O acesso foi dado sem a permissão de ver as playlists. Conecte de novo e aceite.',
      storage: 'Não foi possível guardar o vínculo neste aparelho. Nada foi guardado.',
    } satisfies Record<AccountErrorCode, string>,
    retryIn: (seconds: number) =>
      `Pedidos demais ao serviço. Tente de novo em ${String(seconds)} s.`,
    dismiss: 'Fechar aviso',
    fromAccount: (provider: MusicProvider) => `Da sua conta · ${providers[provider]}`,
    show: 'Mostrar minhas playlists',
    loading: 'Carregando playlists…',
    loadMore: 'Carregar mais',
    retry: 'Tentar de novo',
    filter: (provider: MusicProvider) => `Filtrar playlists do ${providers[provider]}`,
    filterPlaceholder: 'Filtrar por nome…',
    empty: 'Nenhuma playlist nesta conta.',
    noMatch: 'Nenhuma playlist com esse nome.',
    capped: (cap: number) => `Mostrando as primeiras ${String(cap)} playlists.`,
    skipped: (count: number) =>
      count === 1
        ? '1 playlist veio num formato que o app não lê e ficou de fora.'
        : `${String(count)} playlists vieram num formato que o app não lê e ficaram de fora.`,
    untitled: 'Playlist sem nome',
    detail: (owner: string | null, count: number | null) =>
      [owner, count === null ? null : count === 1 ? '1 item' : `${String(count)} itens`]
        .filter((part) => part !== null)
        .join(' · '),
    save: 'Guardar',
    saveLabel: (name: string) => `Guardar ${name} em Minhas músicas`,
    saved: 'Em Minhas músicas',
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
