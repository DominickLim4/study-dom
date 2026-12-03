const num = new Intl.NumberFormat('pt-BR')

function parts(date: string): Date {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1)
}

/** 'terça-feira, 2 de dezembro de 2026': the heading a day of posts goes under. */
export function dayHeading(date: string): string {
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full' }).format(parts(date))
}

/** '2 de dez. de 2026' */
export function shortDate(date: string): string {
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' }).format(parts(date))
}

/** 'dezembro' for '2026-12'. */
export function monthName(month: string): string {
  return new Intl.DateTimeFormat('pt-BR', { month: 'long' }).format(parts(`${month}-01`))
}

/** 'dezembro de 2026' for '2026-12'. */
export function monthAndYear(month: string): string {
  return new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(
    parts(`${month}-01`),
  )
}

export function count(n: number, one: string, many: string): string {
  return `${num.format(n)} ${n === 1 ? one : many}`
}

export const blogStrings = {
  screenTitle: 'Blog',
  newPost: 'Novo post',
  configure: 'Configurar blog',
  exportSite: 'Exportar como site',
  more: 'Mais ações do blog',
  loading: 'Lendo o blog…',
  loadError: 'Não foi possível ler o blog.',
  retry: 'Tentar de novo',

  postedBy: (author: string, time: string | null) =>
    author === ''
      ? time === null
        ? 'Postado'
        : `Postado às ${time}`
      : time === null
        ? `Postado por ${author}`
        : `Postado por ${author} às ${time}`,
  labels: 'Marcadores:',
  draftMark: 'Rascunho',
  draftNotice: 'Rascunho: só você vê este post. Ele não entra no site exportado.',
  editPost: 'Editar post',
  pager: 'Outras postagens',
  postsRegion: 'Postagens',
  older: 'Postagens mais antigas',
  newer: 'Postagens mais recentes',
  home: 'Página inicial',
  olderPost: 'Post mais antigo',
  newerPost: 'Post mais recente',
  backToBlog: 'Voltar ao blog',
  pageOf: (page: number, pages: number) => `Página ${num.format(page)} de ${num.format(pages)}`,
  filterLabel: (label: string) => `Postagens com o marcador “${label}”`,
  filterMonth: (month: string) => `Postagens de ${monthAndYear(month)}`,
  clearFilter: 'Mostrar todas',
  postNotFound: 'Este post não está mais no blog.',
  noPosts: 'Nenhum post publicado ainda.',
  noPostsHint:
    'Escreva um post e marque “Publicado no blog” na barra do post. Rascunhos ficam só na lista ao lado.',
  noMatch: 'Nenhuma postagem aqui.',
  firstPost: 'Escrever o primeiro post',

  sidebar: {
    label: 'Barra lateral do blog',
    drafts: 'Rascunhos',
    draftsHint: 'Só você vê. Não entram no site exportado.',
    noDrafts: 'Nenhum rascunho.',
    about: 'Sobre',
    aboutEmpty: 'Escreva algo sobre você em “Configurar blog”.',
    author: (author: string) => `Por ${author}`,
    archive: 'Arquivo do blog',
    archiveEmpty: 'Nada publicado ainda.',
    labels: 'Marcadores',
    labelsEmpty: 'Nenhum marcador ainda.',
    postCount: (n: number) => count(n, 'postagem', 'postagens'),
  },

  untitled: 'Sem título',

  bar: {
    label: 'Post do blog',
    title: 'Título do post',
    titlePlaceholder: 'Título do post',
    date: 'Data',
    labels: 'Marcadores',
    labelsPlaceholder: 'Novo marcador',
    labelsHint: 'Enter ou vírgula adiciona.',
    addLabel: (label: string) => `Adicionar “${label}”`,
    removeLabel: (label: string) => `Remover o marcador “${label}”`,
    status: 'Situação',
    draft: 'Rascunho',
    published: 'Publicado no blog',
    view: 'Ver no blog',
    refused:
      'O cabeçalho deste post foi escrito de um jeito que o app não sabe editar. Edite o arquivo à mão.',
    tooManyLabels: 'Um post leva no máximo 20 marcadores.',
    titleMissing: 'O título não pode ficar vazio.',
  },

  settings: {
    title: 'Configurar blog',
    description: 'Guardado com seus dados. Vale para o blog no app e para o site exportado.',
    name: 'Nome do blog',
    namePlaceholder: 'Meu blog',
    tagline: 'Descrição',
    taglinePlaceholder: 'Uma frase sob o nome do blog',
    author: 'Autor',
    authorHint: 'Aparece em cada post: “Postado por …”.',
    about: 'Sobre',
    aboutHint: 'O quadro “Sobre” da barra lateral. Aceita **negrito**, _itálico_ e links.',
    save: 'Salvar',
    cancel: 'Cancelar',
    saved: 'Blog configurado.',
    failed: 'Não foi possível salvar. Tente de novo.',
    changed: 'O blog.md mudou em outro lugar. Feche e abra de novo para ver a versão nova.',
    refused: 'O blog.md tem um cabeçalho que o app não sabe editar. Edite o arquivo à mão.',
    nameMissing: 'Dê um nome ao blog.',
  },

  export: {
    title: 'Exportar como site',
    description:
      'Baixa o blog como um site pronto (um arquivo .zip) para publicar onde quiser. Nada é publicado sozinho.',
    theme: 'Tema do site',
    contents: 'O que vai no site',
    posts: (n: number) => count(n, 'post publicado', 'posts publicados'),
    images: (n: number) => count(n, 'imagem usada nos posts', 'imagens usadas nos posts'),
    drafts: (n: number) =>
      n === 0
        ? 'Nenhum rascunho no blog.'
        : `${count(n, 'rascunho fica', 'rascunhos ficam')} de fora.`,
    nothingElse: 'Nenhuma outra nota, arquivo ou dado seu entra.',
    noScripts: 'O site não tem scripts e funciona aberto de qualquer pasta.',
    nothing: 'Não há posts publicados para exportar.',
    download: 'Baixar .zip',
    cancel: 'Cancelar',
    building: 'Montando o site…',
    done: (posts: number) => `Site exportado com ${count(posts, 'post', 'posts')}.`,
    failed: 'Não foi possível montar o site.',
    skipped: (n: number) =>
      `${count(n, 'imagem ficou', 'imagens ficaram')} de fora: arquivo ausente, grande demais ou de um tipo que o site não mostra.`,
  },

  site: {
    archive: 'Arquivo do blog',
    labels: 'Marcadores',
    about: 'Sobre',
    older: 'Postagens mais antigas',
    newer: 'Postagens mais recentes',
    home: 'Página inicial',
    olderPost: 'Post mais antigo',
    newerPost: 'Post mais recente',
    labelPage: (label: string) => `Postagens com o marcador “${label}”`,
    monthPage: (month: string) => `Postagens de ${monthAndYear(month)}`,
    postedBy: (author: string, time: string | null) =>
      author === ''
        ? time === null
          ? 'Postado'
          : `Postado às ${time}`
        : time === null
          ? `Postado por ${author}`
          : `Postado por ${author} às ${time}`,
    labelsHeading: 'Marcadores:',
    externalImage: (alt: string) => (alt === '' ? 'imagem externa' : `imagem: ${alt}`),
    taskDone: 'feito',
    taskOpen: 'a fazer',
  },
}
