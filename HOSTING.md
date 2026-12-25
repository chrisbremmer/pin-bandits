# Hosting for friends

The whole game on Cloudflare’s free plan, parties included, behind one shared password. It lives at `https://pin-bandits.<your account>.workers.dev`, and at `https://pin-bandits.pages.dev` once the short address is set up.

## Go live

1. Sign in to Cloudflare. This opens a browser.

   ```sh
   npx wrangler login
   ```

2. Choose the password friends will type, 8 characters or more. Cloudflare keeps it as a secret. It never touches this project.

   ```sh
   npx wrangler secret put PARTY_PASSWORD
   ```

   The first time, it offers to create the `pin-bandits` worker. Say yes. Nothing playable is online yet.

3. Put it online.

   ```sh
   npm run cloud:deploy
   ```

To try it first in Cloudflare’s runtime on this computer only, run `npm run cloud`, open `http://localhost:8788` and use the password `try-it-out`.

## The short address

`pages/` is a small Cloudflare Pages project whose only job is to pass every request to the worker, which gives the game the address `https://pin-bandits.pages.dev`. The worker still asks for the password. Put the worker online first, then:

```sh
npx wrangler pages project create pin-bandits --production-branch main
npm run cloud:address
```

This is needed once. New versions only need `npm run cloud:deploy`. Browsers treat the two addresses as different sites, so chips saved at one do not appear at the other.

## What free means

Read from Cloudflare’s [Workers](https://developers.cloudflare.com/workers/platform/limits/) and [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) pages in December 2026.

| Limit                 | Free each day | About as much as                                          |
| --------------------- | ------------- | --------------------------------------------------------- |
| Requests              | 100,000       | 5 hours of a full eight-player room, or 20 hours of duels |
| Active room time      | 13,000 GB-s   | 28 hours of one open room                                 |
| Computing per request | 10 ms         | A move needs a table lookup, not physics                  |

- Past a limit, Cloudflare refuses requests until midnight UTC. The free plan has no overage bill. Because the password guards every file, nobody could open the game until then. A solo game that is already open keeps going.
- The account’s other workers share the same daily limits.

## Good to know

- **Who can get in:** anyone with the link and the password. Each device asks once and remembers for 180 days. Wrong guesses are limited.
- **Rooms** are saved after every change, so they survive a quiet spell, a restart or a new version. A room closes after 2 hours without visitors, or after 12 hours.
- **Balances** stay in each browser. Chips from `localhost` or the offline file do not move to the new address.
- **Without a password** the site refuses to serve anything.

## Later

| To                                        | Do                                       |
| ----------------------------------------- | ---------------------------------------- |
| Put out a new version                     | `npm run cloud:deploy`                   |
| Change the password and sign everyone out | `npx wrangler secret put PARTY_PASSWORD` |
| See errors as they happen                 | `npx wrangler tail`                      |
| Take it offline for good                  | `npx wrangler delete`                    |

## The league is not hosted

`npm run party` runs the league (`server/league.mjs`). The hosted copy does not, and answers no request for it. The rules are ready to move: the shot table says enough about each shot to know what it lights, and the league tests deal and check every night from it alone. Still missing:

| Missing            | Why                                                                                                                                                                                                                                    |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A way in           | `worker/index.mjs` passes on `/api/party` only, and only there does it tell a signed-out page in JSON that the password ran out. `src/league.ts` would also have to reload the page then, as the party’s client does                   |
| A place to live    | A Durable Object of its own, with a binding and a migration in `wrangler.jsonc`                                                                                                                                                        |
| A record in parts  | The league saves its whole record after every change. Cloudflare keeps up to 8 MB in one value, and about 400 people playing every day would fill that. The league takes 500                                                           |
| Room to compute    | The free plan allows 10 ms of computing for a request. Reading the glass takes up to 10 ms on a new Mac, nearly all of it for what one more friend and three of them might still bring. That would be worked out once a night and kept |
| Limits at the door | How often one address may ask, enrol or join is counted in `server/party.mjs`, not in the rules                                                                                                                                        |
| Stand-ins          | `scripts/standins.ts` works on the local file                                                                                                                                                                                          |

## How it works

`worker/index.mjs` checks the password, serves `dist` and passes each party request to a Durable Object holding that one room. The party rules are the same file the local server uses, `server/lobby.mjs`. Cloudflare allows too little computing per request to run the physics there, so `worker/shots.json` lists how all 5,100 possible shots end and what each ball was paid. After changing the physics or a venue, run `npm run shots`. The venue tests compare every entry and fail if it is out of date.
