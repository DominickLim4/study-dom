import type { DayTasks, FencedBlockProps, NoteAccessoryProps } from '@/kernel'
import type { IndexedTask } from '@/vault'

// What the probe puts in the slots: in the notes', a bar shown with notes of type 'sonda' and a
// drawing for the fenced blocks whose language is 'sonda'; when a test asks, the day's tasks.

export function ProbeAccessory({ placement }: NoteAccessoryProps) {
  return (
    <p data-testid="probe-accessory" data-placement={placement}>
      Nota da sonda
    </p>
  )
}

export function ProbeFencedBlock({ source }: FencedBlockProps) {
  const lines = source.split('\n').filter((line) => line.trim() !== '').length
  return (
    <figure data-testid="probe-drawing">
      <figcaption>Desenho da sonda</figcaption>
      <p>{lines === 1 ? '1 linha' : `${String(lines)} linhas`}</p>
    </figure>
  )
}

function ProbeDayCapture() {
  return <p data-testid="probe-day-capture">Captura da sonda</p>
}

function ProbeDayList() {
  return <p data-testid="probe-day-list">Lista da sonda</p>
}

/** The probe's day's tasks: "Todas as tarefas" leads to the probe; each toggle is kept in `toggled`. */
export function probeDayTasks(
  toggled: { task: IndexedTask; checked: boolean }[],
  saved = true,
): DayTasks {
  return {
    Capture: ProbeDayCapture,
    List: ProbeDayList,
    all: { name: 'module', module: 'sonda' },
    toggle: (task, checked) => {
      toggled.push({ task, checked })
      return Promise.resolve(saved)
    },
  }
}
