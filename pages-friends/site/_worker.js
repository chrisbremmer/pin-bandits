// The friends' address. Everything is answered by the pin-bandits-3-game worker.
// The first address it had sends people on. A browser keeps what follows the #, so old invitations work.
const first = 'pin-bandits-3.pages.dev'
export default {
  fetch(request, env) {
    const url = new URL(request.url)
    if (url.hostname !== first) return env.GAME.fetch(request)
    url.hostname = 'pinbandits.pages.dev'
    return Response.redirect(url, 302)
  },
}
