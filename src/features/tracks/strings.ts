const num = new Intl.NumberFormat('pt-BR')
const count = (n: number, one: string, many: string) => `${num.format(n)} ${n === 1 ? one : many}`

export const tracksStrings = {
  title: 'Trilhas',
  count: (n: number) => count(n, 'trilha', 'trilhas'),
  newTrack: 'Nova trilha',
  empty:
    'Nenhuma trilha ainda. Uma trilha é uma nota em tracks/ com uma lista de links: notas, aulas, cursos e problemas, na ordem de estudo.',
  loading: 'Lendo as trilhas…',
  building: (done: number, total: number) =>
    total === 0
      ? 'Lendo o vault…'
      : `Lendo o vault: ${num.format(done)} de ${num.format(total)} notas`,
  loadError: 'Não foi possível ler as trilhas do índice.',
  retry: 'Tentar de novo',
  progress: (done: number, total: number) =>
    total === 0
      ? 'nada para contar ainda'
      : `${num.format(done)} de ${count(total, 'item', 'itens')}`,
  progressLabel: (title: string) => `Avanço na trilha ${title}`,
  next: (title: string) => `Próximo: ${title}`,
  allDone: 'Tudo concluído',
  noItems: 'Sem itens ainda: edite a trilha e escreva - [[nome]] para cada passo.',
  back: 'Trilhas',
  edit: 'Editar trilha',
  open: 'Abrir a trilha',
  notFound: 'Esta trilha não está no vault (ou o índice ainda não chegou a ela).',
  issues: 'O que não pôde ser lido',
  kind: {
    note: 'Nota',
    lesson: 'Aula',
    course: 'Curso',
    problem: 'Problema',
    drawing: 'Desenho',
    file: 'Arquivo',
    unresolved: 'Link sem destino',
  } as Record<string, string>,
  status: { done: 'Concluído', open: 'A fazer', none: 'Sem situação' } as Record<string, string>,
  nextMark: 'Próximo',
  unresolved: (target: string) => `“${target}” não leva a nenhum arquivo do vault; não conta.`,
  repeated: (n: number) =>
    n === 1
      ? 'Um item repete um anterior e conta uma vez só:'
      : `${String(n)} itens repetem anteriores e contam uma vez só:`,
  line: (line: number) => `linha ${String(line + 1)}`,
  markStudied: 'Marcar como estudada',
  studied: 'Estudada',
  noId: 'Sem id no cabeçalho: não pode ser marcada',
  noIdHint: 'Uma nota sem id no frontmatter não pode ser marcada; uma nota nova já nasce com id.',
  newDialog: {
    title: 'Nova trilha',
    name: 'Nome da trilha',
    placeholder: 'Por exemplo: Grafos do zero',
    create: 'Criar trilha',
    failed: 'Não foi possível criar a trilha.',
    nameMissing: 'Escreva um nome com letras ou números.',
  },
}
