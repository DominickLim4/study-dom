import type { BadgeTier, PointsRule } from '@/vault'

// The profile's words, in one place.

const n = (value: number) => value.toLocaleString('pt-BR')
const plural = (value: number, one: string, many: string) => (value === 1 ? one : many)

export const TIER_NAMES: Readonly<Record<BadgeTier, string>> = {
  bronze: 'bronze',
  prata: 'prata',
  ouro: 'ouro',
  unico: 'único',
}

export const RULE_NAMES: Readonly<Record<PointsRule, string>> = {
  focus: 'Tempo de foco',
  review: 'Revisões',
  attempt: 'Soluções testadas',
  solved: 'Problemas resolvidos',
  activity: 'Quizzes e exercícios',
  lesson: 'Aulas concluídas',
  course: 'Cursos concluídos',
  studied: 'Notas estudadas',
  post: 'Posts publicados',
}

export const profileStrings = {
  title: 'Perfil',
  unnamed: 'Perfil',
  noName: 'Sem nome ainda.',
  loading: 'Carregando o perfil…',
  loadFailed: 'Não foi possível ler as estatísticas do perfil.',
  edit: 'Editar perfil',
  level: (level: number) => `Nível ${n(level)}`,
  levelProgress: (into: number, span: number, next: number) =>
    `${n(into)} de ${n(span)} pontos para o nível ${n(next)}`,
  levelMeter: 'Caminho até o próximo nível',
  /** The hero's friendly line under the name. */
  toNextLevel: (missing: number, next: number) =>
    `Faltam ${n(missing)} ${plural(missing, 'ponto', 'pontos')} para o nível ${n(next)}`,
  levelRing: (level: number, missing: number, next: number) =>
    `Nível ${n(level)}; faltam ${n(missing)} ${plural(missing, 'ponto', 'pontos')} para o nível ${n(next)}`,
  totalPoints: 'Pontos',
  pointsHint: 'somados desde o começo',
  streak: 'Dias seguidos',
  streakHint: {
    kept: 'você já estudou hoje',
    keep: 'estude hoje para manter',
    start: 'estude hoje para começar',
  },
  days: (value: number) => `${n(value)} ${plural(value, 'dia', 'dias')}`,
  avatarOf: (name: string) => (name === '' ? 'Avatar' : `Avatar de ${name}`),

  numbers: {
    title: 'Seus números',
    focusTime: 'Tempo de foco',
    focusSessions: (value: number) =>
      value === 0
        ? 'nenhuma sessão de foco ainda'
        : `em ${n(value)} ${plural(value, 'sessão', 'sessões')}`,
    days: 'Dias com estudo',
    record: (value: number) =>
      `seu recorde: ${n(value)} ${plural(value, 'dia seguido', 'dias seguidos')}`,
    reviewed: 'Revisões feitas',
    reviewedSplit: (cards: number, problems: number) =>
      `${n(cards)} ${plural(cards, 'cartão', 'cartões')} e ${n(problems)} ${plural(problems, 'problema', 'problemas')}`,
    lessonsCourses: (value: number) =>
      `${n(value)} ${plural(value, 'curso terminado', 'cursos terminados')}`,
    reading: 'Notas estudadas',
    writing: (posts: number, packs: number) =>
      `${n(posts)} ${plural(posts, 'post no blog', 'posts no blog')} e ${n(packs)} ${plural(packs, 'pacote de flashcards', 'pacotes de flashcards')}`,
    focusHours: (minutes: number) => {
      const hours = Math.floor(minutes / 60)
      const rest = minutes % 60
      return hours === 0 ? `${n(rest)} min` : `${n(hours)} h ${String(rest).padStart(2, '0')} min`
    },
    solved: 'Problemas resolvidos',
    solvedSplit: (easy: number, medium: number, hard: number, unknown: number) =>
      `${n(easy)} ${plural(easy, 'fácil', 'fáceis')}, ${n(medium)} ${plural(medium, 'médio', 'médios')} e ${n(hard)} ${plural(hard, 'difícil', 'difíceis')}` +
      (unknown > 0 ? `; ${n(unknown)} sem nível de dificuldade` : ''),
    lessons: 'Aulas concluídas',
  },

  grid: {
    title: 'Atividade no último ano',
    label: 'Atividade por dia no último ano',
    less: 'Menos',
    more: 'Mais',
    weekdays: ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const,
    nothing: 'Nenhum estudo',
    today: 'hoje',
    points: (value: number) => `${n(value)} ${plural(value, 'ponto', 'pontos')}`,
    focus: (sessions: number, minutes: number) =>
      `${n(sessions)} ${plural(sessions, 'sessão de foco', 'sessões de foco')}, ${n(minutes)} min`,
    reviews: (value: number) => `${n(value)} ${plural(value, 'revisão', 'revisões')}`,
    attempts: (value: number) => `${n(value)} ${plural(value, 'tentativa', 'tentativas')}`,
    solved: (value: number) =>
      `${n(value)} ${plural(value, 'problema resolvido', 'problemas resolvidos')}`,
    activities: (value: number) =>
      `${n(value)} ${plural(value, 'resposta de atividade', 'respostas de atividades')}`,
    lessons: (value: number) =>
      `${n(value)} ${plural(value, 'aula concluída', 'aulas concluídas')}`,
    courses: (value: number) =>
      `${n(value)} ${plural(value, 'curso concluído', 'cursos concluídos')}`,
    notes: (value: number) => `${n(value)} ${plural(value, 'nota estudada', 'notas estudadas')}`,
    posts: (value: number) => `${n(value)} ${plural(value, 'post publicado', 'posts publicados')}`,
    packs: (value: number) => `${n(value)} ${plural(value, 'pacote criado', 'pacotes criados')}`,
    summaryNone: 'Nenhum dia de estudo no último ano.',
    summary: (days: number, month: string, weekday: string, best: string) =>
      `${n(days)} ${plural(days, 'dia de estudo', 'dias de estudo')} no último ano; mais ativo em ${month} e ${weekday}. Dia mais forte: ${best}.`,
    weekdayNames: [
      'aos domingos',
      'às segundas',
      'às terças',
      'às quartas',
      'às quintas',
      'às sextas',
      'aos sábados',
    ] as const,
  },

  badges: {
    title: 'Conquistas',
    count: (unlocked: number, total: number) => `${n(unlocked)} de ${n(total)} ganhas`,
    progress: (value: number, target: number, unit: string) =>
      target === 1 ? `${n(value)} de ${n(target)}` : `${n(value)} de ${n(target)} ${unit}`,
    unlockedOn: (date: string) => `ganhou em ${date}`,
    toUnlock: 'Para ganhar:',
    locked: 'Bloqueada',
    complete: 'Todos os níveis',
    tierLine: (tier: BadgeTier, threshold: number, unit: string) =>
      `${TIER_NAMES[tier] === 'único' ? 'Nível único' : capital(TIER_NAMES[tier])}: ${n(threshold)} ${unit}`,
    tierDone: (date: string) => `conquistado em ${date}`,
    tierMissing: (missing: number, unit: string) => `faltam ${n(missing)} ${unit}`,
    tierState: (tier: BadgeTier | null) =>
      tier === null ? 'bloqueada' : tier === 'unico' ? 'conquistada' : `nível ${TIER_NAMES[tier]}`,
  },

  guide: {
    title: 'Como ganhar pontos',
    intro: 'Cada estudo registrado vale pontos. Juntando pontos, você sobe de nível.',
    focus: 'Estudar com o Foco ligado',
    focusPoints: (perMinute: number, max: number) => `+${n(perMinute)} por minuto (até ${n(max)})`,
    review: 'Revisar um cartão ou problema',
    attempt: 'Testar a solução de um problema',
    solved: 'Resolver um problema pela primeira vez',
    solvedPoints: (low: number, high: number) => `+${n(low)} a +${n(high)}`,
    activity: 'Acertar um quiz ou exercício de aula',
    lesson: 'Concluir uma aula',
    course: 'Terminar um curso inteiro',
    studied: 'Marcar uma nota como estudada',
    post: 'Publicar um post no blog',
    plus: (value: number) => `+${n(value)}`,
    once: 'Aulas, notas, quizzes e problemas valem pontos só na primeira vez.',
  },

  goals: {
    title: 'Próximas conquistas',
    intro: 'As que estão mais perto. Toque numa medalha abaixo para ver todas.',
    tierName: (name: string, tier: BadgeTier) =>
      tier === 'unico' ? name : `${name} ${TIER_NAMES[tier]}`,
    progress: (value: number, target: number) => `${n(value)} de ${n(target)}`,
    missing: (missing: number) => `faltam ${n(missing)}`,
    allDone: 'Você ganhou todas as conquistas. Parabéns!',
    label: (name: string, value: number, target: number) => `${name}: ${n(value)} de ${n(target)}`,
  },

  points: {
    title: 'De onde vieram seus pontos',
    future:
      'Os pontos vão servir para recompensas no futuro; por enquanto, eles mostram o caminho feito.',
    byRule: 'Pontos por tipo de estudo',
    none: 'Nenhum ponto ainda. Um tempo de foco ou uma revisão já contam.',
    packs:
      'Criar um pacote de flashcards não rende pontos, mas conta nos números e numa conquista.',
  },

  history: {
    title: 'Histórico',
    today: 'Hoje',
    yesterday: 'Ontem',
    empty:
      'Nada no histórico ainda. Os estudos registrados aparecem aqui, do mais novo ao mais antigo.',
    loadMore: 'Carregar mais',
    loadFailed: 'Não foi possível ler o histórico.',
    points: (value: number) => `+${n(value)} ${plural(value, 'ponto', 'pontos')}`,
    noPoints: 'sem pontos',
    count: (shown: number, total: number) => `${n(shown)} de ${n(total)}`,
    focusMinutes: (minutes: number) => `${n(minutes)} min`,
    attempt: (passed: number, total: number) => `${n(passed)} de ${n(total)} casos`,
    missing: 'item que não está mais no vault',
  },

  banner: {
    add: 'Adicionar banner',
    adjust: 'Ajustar banner',
    title: 'Banner do perfil',
    intro:
      'Uma imagem larga no alto do seu perfil. Ela acompanha seus dados para todos os seus aparelhos.',
    choose: 'Escolher imagem…',
    replace: 'Trocar imagem…',
    remove: 'Remover imagem',
    center: 'Centralizar',
    hint: 'PNG, JPEG, WebP, GIF ou SVG, até 8 MB.',
    none: 'Sem imagem, o banner é um desenho com as cores do tema.',
    removed: 'Ao salvar, o banner volta a ser o desenho com as cores do tema.',
    focusTitle: 'O que fica à vista',
    focusHelp:
      'Arraste o ponto até a parte mais importante da imagem, ou use as setas (com Shift, anda mais). Home volta ao centro.',
    focusLabel: 'Ponto de foco do banner',
    focusValue: (x: number, y: number) =>
      `${n(Math.round(x * 100))}% da esquerda, ${n(Math.round(y * 100))}% do alto`,
    previewTitle: 'Como fica',
    previewWide: 'No computador',
    previewNarrow: 'No celular',
    type: 'Esse arquivo não é uma imagem aceita (PNG, JPEG, WebP, GIF ou SVG).',
    content: 'O conteúdo do arquivo não é a imagem que a extensão diz.',
    size: 'A imagem passa de 8 MB.',
    read: 'Não foi possível ler esse arquivo.',
    broken: 'Não foi possível mostrar essa imagem. Escolha outra.',
    storedProblem: {
      'too-large':
        'A imagem guardada passa de 8 MB e não é mostrada; o perfil usa o desenho. Escolha outra ou remova.',
      content:
        'A imagem guardada não é a imagem que a extensão diz e não é mostrada; o perfil usa o desenho. Escolha outra ou remova.',
      unreadable:
        'Não foi possível ler a imagem guardada; o perfil usa o desenho. Escolha outra ou remova.',
    },
    cancel: 'Cancelar',
    save: 'Salvar banner',
    saved: 'Banner salvo.',
    saveFailed: 'Não foi possível salvar o banner. Tente de novo.',
    settingsUnreadable:
      'O arquivo de configurações (.studydom/settings.json) está danificado. Para não perder o que há nele, nada foi gravado. Corrija ou restaure o arquivo e tente de novo.',
  },

  progress: {
    title: 'Progresso',
    loading: 'Lendo o registro de estudo…',
    failed: 'Não foi possível ler o registro de estudo.',
    what: 'O quê',
    today: 'Hoje',
    weekCol: 'Esta semana',
    all: 'Sempre',
    rows: {
      focusMinutes: 'Minutos de foco',
      attempts: 'Tentativas',
      problemsSolved: 'Problemas resolvidos',
      reviews: 'Revisões',
      lessonsDone: 'Aulas concluídas',
      notesStudied: 'Notas estudadas',
      streak: 'Sequência',
    },
    streakCell: (current: number, longest: number) =>
      `${n(current)} ${plural(current, 'dia', 'dias')} agora, a maior ${n(longest)} ${plural(longest, 'dia', 'dias')}`,
  },

  editor: {
    title: 'Editar perfil',
    name: 'Nome',
    nameHint: (used: number, max: number) => `${n(used)} de ${n(max)} caracteres`,
    bio: 'Bio',
    bioHint: (used: number, max: number, lines: number) =>
      `${n(used)} de ${n(max)} caracteres, até ${n(lines)} linhas`,
    nameTooLong: (max: number) => `O nome passa de ${n(max)} caracteres.`,
    bioTooLong: (max: number, lines: number) =>
      `A bio passa de ${n(max)} caracteres ou de ${n(lines)} linhas.`,
    avatar: 'Avatar',
    avatarHint: 'PNG, JPEG, WebP, GIF ou SVG, até 8 MB.',
    choose: 'Escolher imagem…',
    replace: 'Trocar imagem…',
    remove: 'Remover imagem',
    removed: 'Sem imagem: o avatar mostra as iniciais.',
    avatarType: 'Esse arquivo não é uma imagem aceita (PNG, JPEG, WebP, GIF ou SVG).',
    avatarContent: 'O conteúdo do arquivo não é a imagem que a extensão diz.',
    avatarSize: 'A imagem passa de 8 MB.',
    avatarRead: 'Não foi possível ler esse arquivo.',
    cancel: 'Cancelar',
    save: 'Salvar perfil',
    saved: 'Perfil salvo.',
    saveFailed: 'Não foi possível salvar o perfil. Tente de novo.',
    settingsUnreadable:
      'O arquivo de configurações (.studydom/settings.json) está danificado. Para não perder o que há nele, nada foi gravado. Corrija ou restaure o arquivo e tente de novo.',
  },

  celebrate: {
    level: (level: number) => `Nível ${n(level)}!`,
    badge: (name: string, tier: BadgeTier) =>
      tier === 'unico' ? `Conquista: ${name}` : `Conquista: ${name} (${TIER_NAMES[tier]})`,
    badges: (list: string) => `Conquistas: ${list}`,
    entry: (name: string, tier: BadgeTier) =>
      tier === 'unico' ? name : `${name} (${TIER_NAMES[tier]})`,
  },

  chip: {
    prefix: 'Perfil: ',
    spokenLevel: (level: number) => `, nível ${n(level)}`,
    level: (level: number) => `Nív. ${n(level)}`,
  },
}

export function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const hours = (minutes: number) => {
  const value = Math.round(minutes / 60)
  return `${n(value)} ${plural(value, 'hora', 'horas')}`
}

/**
 * What to do to reach a badge's next tier, in everyday words, by badge id; `target` is the tier's
 * threshold. A badge missing here falls back to its description.
 */
export const GOAL_SENTENCES: Readonly<Record<string, (target: number) => string>> = {
  'primeiros-passos': () => 'Faça seu primeiro estudo: uma revisão, uma aula ou um tempo de foco.',
  sequencia: (t) => `Estude ${n(t)} dias seguidos, sem pular nenhum.`,
  'dias-de-estudo': (t) => `Estude em ${n(t)} dias diferentes.`,
  'horas-de-foco': (t) => `Some ${hours(t * 60)} de estudo com o Foco ligado.`,
  maratona: (t) => `Fique ${hours(t)} seguidas no Foco, numa sessão só.`,
  revisoes: (t) => `Faça ${n(t)} revisões de cartões ou problemas.`,
  flashcards: (t) => `Revise ${n(t)} cartões dos seus pacotes de flashcards.`,
  pacotes: (t) =>
    t === 1 ? 'Crie seu primeiro pacote de flashcards.' : `Crie ${n(t)} pacotes de flashcards.`,
  problemas: (t) => `Resolva ${n(t)} problemas, com todos os testes passando.`,
  'problemas-dificeis': (t) =>
    t === 1 ? 'Resolva um problema difícil.' : `Resolva ${n(t)} problemas difíceis.`,
  aulas: (t) => `Conclua ${n(t)} aulas dos cursos.`,
  cursos: (t) => (t === 1 ? 'Termine um curso inteiro.' : `Termine ${n(t)} cursos.`),
  acertos: (t) => `Acerte ${n(t)} quizzes ou exercícios das aulas.`,
  'notas-estudadas': (t) => `Marque ${n(t)} notas como estudadas.`,
  blog: (t) =>
    t === 1 ? 'Publique seu primeiro post no blog.' : `Publique ${n(t)} posts no blog.`,
  madrugador: (t) => `Estude entre 5h e 8h da manhã em ${n(t)} dias.`,
  coruja: (t) => `Estude entre 23h e 4h da madrugada em ${n(t)} dias.`,
}
