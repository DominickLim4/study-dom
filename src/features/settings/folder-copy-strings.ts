import type { FolderCopyProblem } from '@/session'

const retry = 'O app tenta de novo daqui a uma hora.'

/** Configurações › Dados › Cópia automática. */
export const folderCopyStrings = {
  title: 'Cópia automática',
  text: 'Uma cópia de segurança numa pasta do seu computador, feita sem você precisar lembrar.',
  unsupported:
    'Este navegador não deixa o app gravar numa pasta do computador. A cópia automática funciona no Chrome e no Edge; aqui, continue usando “Fazer cópia de segurança” de vez em quando.',
  waiting: 'Conferindo a pasta…',
  offBody:
    'Escolha uma pasta e, enquanto o app estiver aberto, ele guarda nela uma cópia de tudo, toda semana ou todo dia. Outros arquivos da pasta não são tocados.',
  choose: 'Escolher pasta',
  folder: 'Pasta',
  frequency: 'Frequência',
  frequencyLabel: 'Com que frequência copiar',
  daily: 'Todo dia',
  weekly: 'Toda semana',
  lastCopy: 'Última cópia',
  noCopy: 'Ainda nenhuma',
  names: (example: string) =>
    `Cada cópia é um arquivo como ${example}; o código depois de study-dom é deste cofre. Ficam as 10 cópias mais recentes dele; nada mais na pasta é apagado.`,
  copyNow: 'Copiar agora',
  more: 'Mais opções da cópia automática',
  chooseOther: 'Escolher outra pasta…',
  stop: 'Parar de copiar',
  allow: 'Permitir cópia',
  prompt: (folder: string) =>
    `O navegador precisa da sua permissão para gravar na pasta ${folder}.`,
  denied: (folder: string) =>
    `O navegador não deu permissão para gravar na pasta ${folder}. Para voltar a copiar, escolha a pasta de novo.`,
  chooseAgain: 'Escolher a pasta de novo',
  missing: (folder: string) =>
    `A pasta ${folder} não foi encontrada: ela pode ter sido movida, renomeada ou apagada. Escolha uma pasta para voltar a copiar.`,
  missingAction: 'Escolher outra pasta',
  copied: (folder: string, file: string) => `Cópia salva na pasta ${folder}: ${file}.`,
  stopped: 'A cópia automática parou. As cópias que já estão na pasta continuam lá.',
  busy: 'Outra cópia está sendo feita agora. Tente de novo em instantes.',
  problems: {
    quota: `A última cópia não coube no disco. Libere espaço no computador; ${retry.toLowerCase()}`,
    write: `Não foi possível gravar a última cópia na pasta. ${retry}`,
    missing: `A pasta não foi encontrada. ${retry}`,
    denied: `O navegador não deixou gravar na pasta. ${retry}`,
    unexpected: `Não foi possível fazer a última cópia. ${retry}`,
  } satisfies Record<FolderCopyProblem, string>,
} as const
