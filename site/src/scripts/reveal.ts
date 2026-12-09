/**
 * Entrances, once. Elements marked [data-reveal] bring their children in, one after the other;
 * [data-reveal-picture] opens a picture from its top edge; [data-rise] brings a tile in as a whole
 * (its --i, set in the markup, staggers the tiles of one row). The hidden state only exists under
 * html.js and prefers-reduced-motion: no-preference (global.css), so without this script, or with
 * reduced motion, everything is simply there.
 */
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')

function revealAll(nodes: Iterable<Element>) {
  for (const node of nodes) node.classList.add('is-in')
}

const targets = document.querySelectorAll('[data-reveal], [data-reveal-picture], [data-rise]')

for (const group of document.querySelectorAll<HTMLElement>('[data-reveal]')) {
  Array.from(group.children).forEach((child, index) => {
    ;(child as HTMLElement).style.setProperty('--i', String(Math.min(index, 4)))
  })
}

if (reduce.matches || !('IntersectionObserver' in window)) {
  revealAll(targets)
} else {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        entry.target.classList.add('is-in')
        observer.unobserve(entry.target)
      }
    },
    { rootMargin: '0px 0px -10% 0px', threshold: 0.08 },
  )
  for (const target of targets) {
    // Anything already on the first screen arrives at once, without waiting for a scroll.
    const box = target.getBoundingClientRect()
    if (box.top < window.innerHeight * 0.9 && box.bottom > 0) {
      requestAnimationFrame(() => target.classList.add('is-in'))
    } else {
      observer.observe(target)
    }
  }
  // A page restored from the back/forward cache, or printed, shows everything.
  window.addEventListener('beforeprint', () => revealAll(targets))
}
