import { coursesStrings as text } from '@/features/courses/strings'
import type { CourseStep } from './organize'

/**
 * "Próxima aula: Árvores binárias, no módulo Busca", "Onde parou: …", "Primeira aula: …", with
 * "(ainda a gerar)" after a lesson not written yet: the step as one sentence.
 */
export function StepLine({ step, className }: { step: CourseStep; className: string }) {
  const lead = { first: text.step.first, next: text.step.next, resume: text.step.resume }[step.kind]
  return (
    <p className={className}>
      {lead}: <strong>{step.title}</strong>
      {step.module === undefined ? null : <>, {text.step.module(step.module)}</>}
      {step.path === null ? <> {text.step.pending}</> : null}
    </p>
  )
}
