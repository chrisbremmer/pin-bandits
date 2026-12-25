// The short address. Everything is answered by the pin-bandits worker, which
// also checks the password, so there is nothing to protect or update here.
export default { fetch: (request, env) => env.GAME.fetch(request) }
