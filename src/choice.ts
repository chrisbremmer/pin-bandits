// The chute is the one choice in every drop, and a board that comes with chute 3
// lit looks as if it had been made already. On a frame's heist the other chutes
// glow until this drop's has been picked, and the first time a strip on the
// cabinet says how. DROP always works: it names the chute it would use.
import './choice.css'

// Said once, and a refresh does not say it again. The tab keeps that to itself.
const store = 'pb-told'
let told = false
try {
  told = !!sessionStorage.getItem(store)
} catch {
  /* private mode */
}
const count = ['', '', 'Two', 'Three', 'Four', 'Five']
/** `open` while a drop is being aimed and nobody has picked its chute. */
export function choice(app: HTMLElement, open: boolean) {
  app.classList.toggle('choosing', open)
  const strip = app.querySelector('.pickone')
  if (!open && strip) {
    told = true
    strip.remove()
    try {
      sessionStorage.setItem(store, '1')
    } catch {
      /* private mode */
    }
  }
  // A chute that is crossed out is no way down, and one way is no choice.
  const ways = app.querySelectorAll('#board button:not(:disabled)').length
  // The chutes are buttons with names of their own, so this is for the eye alone.
  if (open && !told && !strip && ways > 1)
    app
      .querySelector('#vault')!
      .insertAdjacentHTML(
        'beforeend',
        `<p class="pickone" aria-hidden="true"><span>${count[ways]} ways down. </span><b>Tap under a chute to pick it.</b></p>`,
      )
}
