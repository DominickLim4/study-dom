export const homeStrings = {
  todayTitle: 'Para hoje',
  startReview: 'Começar revisão',
  allTasks: 'Todas as tarefas',
  recentTitle: 'Notas recentes',
  noNotes: 'Nenhuma nota ainda.',
  notesLoading: 'Lendo as notas…',
  notesFailed: 'Não foi possível ler as notas do índice.',
  root: 'raiz do vault',
  backupNever:
    'Este vault nunca foi exportado. Ele existe só neste navegador; um .zip exportado é a cópia que sobrevive a uma limpeza dos dados do site.',
  backupOld: (days: number) =>
    `A última exportação foi há ${String(days)} dias. Uma cópia nova guarda o que mudou desde então.`,
  exportAction: 'Exportar vault',
  exported: (fileName: string) => `Exportado: ${fileName}`,
  exportFailed: 'A exportação falhou. O vault não foi alterado.',
} as const
