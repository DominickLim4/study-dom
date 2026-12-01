import { useId, useState } from 'react'
import { Button } from '@/ui'
import type { CardActivity } from '@/vault'
import { coursesStrings } from '@/features/courses/strings'
import { InlineText } from './InlineText'

const text = coursesStrings.activity

/** A review card in the text: its front, and the back on demand. Nothing is recorded here. */
export function CardActivityView({ card }: { card: CardActivity }) {
  const id = useId()
  const [shown, setShown] = useState(false)
  return (
    <section className="crs-act" data-kind="card" aria-labelledby={`${id}-front`}>
      <p className="crs-act-kind">{text.kind.card}</p>
      <p className="crs-act-question" id={`${id}-front`}>
        <InlineText text={card.front} />
      </p>
      {shown ? (
        <div className="crs-card-back">
          <p className="crs-quiet crs-card-label">{text.answer}</p>
          <p>
            <InlineText text={card.back} />
          </p>
        </div>
      ) : null}
      <div className="crs-act-actions">
        <Button
          size="sm"
          aria-expanded={shown}
          onClick={() => {
            setShown(!shown)
          }}
        >
          {shown ? text.hideAnswer : text.showAnswer}
        </Button>
      </div>
    </section>
  )
}
