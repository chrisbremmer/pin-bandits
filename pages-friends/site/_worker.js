// The friends' address. Everything is answered by the pin-bandits-3-game worker.
export default { fetch: (request, env) => env.GAME.fetch(request) }
