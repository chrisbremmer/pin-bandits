// The chute is the one choice in every drop, and a board that comes with chute 3
// lit looks as if it had been made already. On a frame's heist the other chutes
// glow until this drop's has been picked, and the first time a strip on the
// cabinet says how. DROP always works: it names the chute it would use.
import './choice.css'

// Said once a page. Nothing about it is stored.
let told = false
/** `open` while a drop is being aimed and nobody has picked its chute. */
export function choice(app: HTMLElement, open: boolean) {
  app.classList.toggle('choosing', open)
  const strip = app.querySelector('.pickone')
  if (!open && strip) {
    told = true
    strip.remove()
  }
  // The chutes are buttons with names of their own, so this is for the eye alone.
  if (open && !told && !strip)
    app
      .querySelector('#vault')!
      .insertAdjacentHTML(
        'beforeend',
        '<p class="pickone" aria-hidden="true"><span>Five ways down. </span><b>Tap under a chute to pick it.</b></p>',
      )
}
