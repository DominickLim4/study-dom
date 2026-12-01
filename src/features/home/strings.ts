export const homeStrings = {
  vaultTitle: 'Este vault',
  createdAt: 'Criado em',
  location: 'Onde fica',
  here: 'Neste navegador',
  contents: 'Conteúdo',
  noFiles: 'Nenhum arquivo ainda',
  storage: 'Armazenamento',
  persistence: {
    unknown: '—',
    asking: 'Aguardando o navegador',
    granted: 'Persistente',
    'not-granted': 'Pode ser liberado pelo navegador',
  },
  backupTitle: 'Cópia de segurança',
  lastExport: 'Última exportação',
  never: 'Nunca',
  backupText:
    'O vault existe só neste navegador. Um .zip exportado é a cópia que sobrevive a uma limpeza dos dados do site.',
  exportAction: 'Exportar vault',
  exported: (fileName: string) => `Exportado: ${fileName}`,
  exportFailed: 'A exportação falhou. O vault não foi alterado.',
  measuring: 'Medindo…',
} as const
