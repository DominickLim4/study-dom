import type { FencedBlockProps, NoteAccessoryProps } from '@/kernel'

// What the probe puts in the notes' slots: a bar shown with notes of type 'sonda', and a drawing
// for the fenced blocks whose language is 'sonda'.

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
