/** Words the vault writes into file names and new files: the user sees them in the vault. */
export const strings = {
  untitledNote: 'Sem título',
  conflict: 'conflito',
  attachment: 'anexo',
  solution: 'solucao',
  statementHeading: 'Enunciado',
  problemNotesHeading: 'Anotações',
  lessonSlug: 'aula',
  /** The body a lesson written by hand starts with. */
  lessonTemplate: [
    '## Objetivo',
    '',
    'Em uma frase: o que se sabe fazer depois desta aula.',
    '',
    '## Explicação',
    '',
    'A ideia central, com as suas palavras. Um parágrafo curto por ideia.',
    '',
    '## Exemplo',
    '',
    'Um exemplo pequeno; se tiver código, ele roda aqui mesmo.',
    '',
    '## Atividades',
    '',
    'Para criar uma pergunta ou um cartão de revisão, digite / numa linha vazia e escolha “Pergunta de múltipla escolha” ou “Cartão”.',
    '',
  ].join('\n'),
} as const
