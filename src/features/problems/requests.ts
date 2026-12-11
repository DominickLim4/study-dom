// "Novo problema", asked for from anywhere (the palette, "Novo", the list) and done by the
// provider mounted while a vault is open: it loads the guide's code, then shows it.

let maker: (() => void) | null = null

/** Shows the "Novo problema" guide, through the provider mounted now. */
export function newProblem(): void {
  maker?.()
}

/** The provider's way to show the guide, until the returned function is called. */
export function provideNewProblem(make: () => void): () => void {
  maker = make
  return () => {
    if (maker === make) maker = null
  }
}
