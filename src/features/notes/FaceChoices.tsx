import { useEffect } from 'react'
import {
  faceFamily,
  facesFor,
  faceInfo,
  loadFace,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  type FaceId,
} from '@/ui'
import { notesStrings } from '@/features/notes/strings'
import type { FacePart, NoteFaceControls } from './faces'

const text = notesStrings.faces

const DEFAULT = 'default'
type Choice = FaceId | typeof DEFAULT
const CHOICES: Record<FacePart, readonly Choice[]> = {
  title: [DEFAULT, ...facesFor('title').map((face) => face.id)],
  text: [DEFAULT, ...facesFor('text').map((face) => face.id)],
}

/**
 * The faces one part of a note can be read in, each drawn in itself, inside a menu: the part's
 * name and that the choice is the whole note's, then "Usar o padrão" and the faces made for that
 * part (the handwritten and display faces are for titles only).
 * Choosing what is already chosen changes nothing (a value this version does not know stays).
 */
export function FaceChoices({ part, controls }: { part: FacePart; controls: NoteFaceControls }) {
  const current: Choice = controls.chosen[part] ?? DEFAULT
  const fallback = controls.defaults[part]

  // Every option is drawn in its own face.
  useEffect(() => {
    for (const face of facesFor(part)) void loadFace(face.id)
  }, [part])

  return (
    <>
      <MenuLabel>
        <span className="note-faces-part">{text.part[part]}</span>
        <span className="note-faces-scope">{text.scope[part]}</span>
      </MenuLabel>
      <MenuRadioGroup
        value={current}
        values={CHOICES[part]}
        onValueChange={(next) => {
          if (next === current) return
          controls.pick(part, next === DEFAULT ? null : next)
        }}
      >
        <MenuRadioItem
          value={DEFAULT}
          hint={
            <>
              <span className="note-face-name" style={{ fontFamily: faceFamily(fallback) }}>
                {faceInfo(fallback).name}
              </span>
              , {text.defaultHint}
            </>
          }
        >
          {text.useDefault}
        </MenuRadioItem>
        {facesFor(part).map((face) => (
          <MenuRadioItem key={face.id} value={face.id}>
            <span className="note-face-name" style={{ fontFamily: faceFamily(face.id) }}>
              {face.name}
            </span>
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
    </>
  )
}
