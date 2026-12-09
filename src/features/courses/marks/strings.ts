import type { MarkColor } from '@/vault'

/** The highlighter's words (Brazilian Portuguese). */
export const marksStrings = {
  toolbar: 'Marca-texto',
  toolbarHint: 'Alt+F10 leva ao marca-texto',
  /** The colour as a word, for "Marca amarela" and the list. */
  colorName: {
    yellow: 'amarela',
    green: 'verde',
    blue: 'azul',
    pink: 'rosa',
    purple: 'roxa',
  } satisfies Record<MarkColor, string>,
  /** "Marcar em amarelo": a button of the toolbar. */
  markIn: {
    yellow: 'Marcar em amarelo',
    green: 'Marcar em verde',
    blue: 'Marcar em azul',
    pink: 'Marcar em rosa',
    purple: 'Marcar em roxo',
  } satisfies Record<MarkColor, string>,
  /** A colour swatch of a mark already made. */
  swatch: {
    yellow: 'Amarelo',
    green: 'Verde',
    blue: 'Azul',
    pink: 'Rosa',
    purple: 'Roxo',
  } satisfies Record<MarkColor, string>,
  markName: (color: MarkColor) => `Marca ${marksStrings.colorName[color]}`,
  handle: (color: MarkColor, comment: boolean) =>
    comment
      ? `Marca ${marksStrings.colorName[color]} com comentário`
      : `Marca ${marksStrings.colorName[color]}`,
  comment: 'Comentar',
  commentLabel: 'Comentário',
  commentPlaceholder: 'Ex.: rever antes da prova…',
  save: 'Salvar',
  cancel: 'Cancelar',
  saveHint: (shortcut: string) => `${shortcut} salva`,
  editComment: 'Editar comentário',
  deleteComment: 'Apagar comentário',
  noComment: 'Sem comentário.',
  colors: 'Cor da marca',
  remove: 'Remover marca',
  close: 'Fechar',
  removed: 'Marca removida.',
  undo: 'Desfazer',
  commentDeleted: 'Comentário apagado.',
  failed: 'Não foi possível gravar a marca. Tente de novo.',
  queued: 'A marca será gravada quando o cofre estiver disponível.',
  tooLong: (limit: number) => `Trecho longo demais para marcar: até ${String(limit)} caracteres.`,
  nothingSelected: 'Selecione um trecho da aula para marcar.',
  list: (count: number) => (count === 0 ? 'Marcas' : `Marcas (${String(count)})`),
  listLabel: 'Marcas da aula',
  listEmpty: 'Nenhuma marca nesta aula. Selecione um trecho para marcar.',
  orphans: 'Sem lugar',
  orphansHint: 'O texto destes trechos mudou e eles não foram encontrados na aula.',
  goTo: 'Ir para a marca',
}
