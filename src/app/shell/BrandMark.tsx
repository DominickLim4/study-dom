import './brand-mark.css'

/**
 * The app's symbol beside its name: Lume, an open book whose pages hold a flame. The shapes of the
 * app icon (build/icons.ts) without its tile, in the theme's own inks (brand-mark.css), so it reads in
 * every theme, created ones included. Decorative: the name next to it says what it is.
 */
export function BrandMark() {
  return (
    <svg className="app-brand-mark" viewBox="152 146 720 720" aria-hidden="true" focusable="false">
      <path
        className="app-brand-mark-pages"
        d="M 196 584 Q 400 566 494 676 L 494 862 Q 400 760 196 774 Z M 828 584 Q 624 566 530 676 L 530 862 Q 624 760 828 774 Z"
      />
      <path
        fillRule="evenodd"
        d="M 530 150 C 582 236 616 322 616 470 A 104 104 0 0 1 408 470 C 408 352 470 262 530 150 Z M 520 352 C 540 392 556 420 556 470 A 44 44 0 0 1 468 470 C 468 432 492 396 520 352 Z"
      />
    </svg>
  )
}
