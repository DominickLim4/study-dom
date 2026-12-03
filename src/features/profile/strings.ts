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
  focus: 'Sessões de foco',
  review: 'Revisões',
  attempt: 'Tentativas de problema',
  solved: 'Problemas resolvidos',
  activity: 'Atividades de aula',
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
  totalPoints: 'Pontos',
  streak: 'Sequência atual',
  days: (value: number) => `${n(value)} ${plural(value, 'dia', 'dias')}`,
  avatarOf: (name: string) => (name === '' ? 'Avatar' : `Avatar de ${name}`),

  numbers: {
    title: 'Números',
    focus: 'Sessões de foco',
    focusHours: (minutes: number) => {
      const hours = Math.floor(minutes / 60)
      const rest = minutes % 60
      return hours === 0 ? `${n(rest)} min` : `${n(hours)} h ${String(rest).padStart(2, '0')} min`
    },
    reviews: 'Revisões',
    reviewsSplit: (cards: number, packs: number, problems: number) =>
      `${n(cards)} ${plural(cards, 'cartão', 'cartões')} · ${n(packs)} de flashcards · ${n(problems)} ${plural(problems, 'problema', 'problemas')}`,
    solved: 'Problemas resolvidos',
    solvedSplit: (easy: number, medium: number, hard: number, unknown: number) =>
      `${n(easy)} ${plural(easy, 'fácil', 'fáceis')} · ${n(medium)} ${plural(medium, 'médio', 'médios')} · ${n(hard)} ${plural(hard, 'difícil', 'difíceis')}` +
      (unknown > 0 ? ` · ${n(unknown)} sem dificuldade` : ''),
    lessons: 'Aulas concluídas',
    courses: (value: number) =>
      `${n(value)} ${plural(value, 'curso concluído', 'cursos concluídos')}`,
    notes: 'Notas estudadas',
    posts: 'Posts publicados',
    packs: 'Pacotes de flashcards',
    studyDays: 'Dias de estudo',
    longest: 'Maior sequência',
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
    count: (unlocked: number, total: number) => `${n(unlocked)} de ${n(total)}`,
    progress: (value: number, target: number, unit: string) =>
      `${n(value)} de ${n(target)} ${unit}`,
    unlockedOn: (date: string) => `Desde ${date}`,
    locked: 'Bloqueada',
    complete: 'Todos os níveis',
    tierLine: (tier: BadgeTier, threshold: number, unit: string) =>
      `${TIER_NAMES[tier] === 'único' ? 'Nível único' : capital(TIER_NAMES[tier])}: ${n(threshold)} ${unit}`,
    tierDone: (date: string) => `conquistado em ${date}`,
    tierMissing: (missing: number, unit: string) => `faltam ${n(missing)} ${unit}`,
    open: (name: string, state: string) => `${name}, ${state}`,
    tierState: (tier: BadgeTier | null) =>
      tier === null ? 'bloqueada' : tier === 'unico' ? 'conquistada' : `nível ${TIER_NAMES[tier]}`,
  },

  points: {
    title: 'Pontos',
    rulesToggle: 'Como ganhar pontos',
    future:
      'Os pontos vão servir para recompensas no futuro; por enquanto, eles mostram o caminho feito.',
    byRule: 'Pontos por tipo de estudo',
    none: 'Nenhum ponto ainda. Uma sessão de foco ou uma revisão já conta.',
    packs:
      'Criar um pacote de flashcards não rende pontos, mas conta nos números e numa conquista.',
    version: (version: number) => `Tabela de pontos, versão ${n(version)}.`,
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

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** The rules of points v1, in plain words, for "Como ganhar pontos". */
export function rulesInWords(rules: {
  focus: { perMinute: number; maxPerSession: number }
  review: number
  attempt: number
  solved: { easy: number; medium: number; hard: number; unknown: number }
  activity: number
  lesson: number
  course: number
  studied: number
  post: number
}): { rule: PointsRule; text: string }[] {
  return [
    {
      rule: 'focus',
      text: `Sessão de foco: ${n(rules.focus.perMinute)} ${plural(rules.focus.perMinute, 'ponto', 'pontos')} por minuto inteiro, até ${n(rules.focus.maxPerSession)} por sessão.`,
    },
    { rule: 'review', text: `Revisão de cartão ou problema: ${n(rules.review)} pontos cada.` },
    {
      rule: 'attempt',
      text: `Tentativa de problema (rodar contra os casos): ${n(rules.attempt)}.`,
    },
    {
      rule: 'solved',
      text: `Primeira vez que um problema passa em todos os casos: ${n(rules.solved.easy)} (fácil), ${n(rules.solved.medium)} (médio) ou ${n(rules.solved.hard)} (difícil).`,
    },
    {
      rule: 'activity',
      text: `Primeira resposta certa de um quiz ou exercício: ${n(rules.activity)}.`,
    },
    { rule: 'lesson', text: `Aula concluída pela primeira vez: ${n(rules.lesson)}.` },
    { rule: 'course', text: `Curso concluído (a última aula do sumário): ${n(rules.course)}.` },
    { rule: 'studied', text: `Nota marcada como estudada pela primeira vez: ${n(rules.studied)}.` },
    { rule: 'post', text: `Post publicado no blog: ${n(rules.post)}.` },
  ]
}
