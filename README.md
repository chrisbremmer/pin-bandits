# Pin Bandits

A free, points-only vault heist for friends. Four physical peg drops open a choice of bonuses. A shared challenge recreates the other player's board and score. No account, server-side database, analytics, wagering or purchases.

## Play

Tap a numbered chute or press **1–5**. Set the brass rail with the arrows, then press **Drop** or **Space**. You earn the cup plus 20 for each new symbol you tag. The upper deflector changes between shots. Your rail stays still in flight. Tap the lock meter for the key list.

| Game | Key | Objective |
| --- | --- | --- |
| Getaway | Always | Launch Wide or Tight and catch all three symbols. Quiet Crack lets you aim three separate shots at one matching set. |
| The Vault Reels | Three moons | Match symbols from the left. You can hold one reel between spins. |
| Diamond Lock | Three stars | Fill the tray. A new diamond resets your chances, up to six respins. |
| Dynamite | Three bolts | Pick three safes. The detonator doubles the selected points. |
| The Big Score | One of each symbol | Spin for a boost or a short extra game. |
| The Motherlode | Five distinct pins including every type | Spin with a wild center reel, gild a cup and launch the golden volley. |

Try any room from **Practice**. Done returns to the suspended heist. Open the question mark for the paytable or gear for reduced motion and challenge codes.

## Challenge a friend

1. Complete a regular heist. Select **Challenge friends**. Include the bonus name only if you want to give away your route.
2. On a hosted site send the generated link. On localhost or a standalone file send the short code to someone with their own copy. The local filesystem path stays private.
3. Open the link or paste the code in **Settings → Challenge code → Start challenge**. Try `#pb2.0.2363akz` for a sample. Finish the run to compare results and watch any scoring action.

Replay version **pb2** includes a distinct visible deflector for the golden volley. A challenge contains a board seed and actions. Recipients can inspect them. Scores are calculated locally, and this is an honor system. Practice runs cannot be shared. Browser storage holds first and best scores per board and motion preferences. If storage is blocked, the current page keeps them in memory.

## Develop and test

Use Node 24 or 25 with npm. From the root run the following commands.

```sh
npm ci
npx playwright install chromium firefox webkit
npm run dev
```

- `npm run check` runs the unit checks, type check, production build and Chromium tests. Linux CI installs Chromium with its system dependencies.
- `npm run smoke -- --browser=all --workers=3` runs the browser journeys across Chromium, Firefox and WebKit.
- `npm run physics` repeats the 10,000-drop sweep. `npm run balance` compares the six doors and two Getaway routes. See [physics results](PHYSICS.md) and [balance report](BALANCE.md).
- `npm run portable` creates `portable/Pin Bandits.html`. Open it in a desktop browser even when offline. Some mobile file viewers block scripts. Use the hosted version for mobile distribution.
- `npm run format` applies the pinned Prettier settings.

The renderer uses PixiJS and a canvas fallback. Rapier WASM calculates trajectories at 120 fixed ticks per second. Replay depends on the physics version, geometry, draw stream, input codec and scoring. Update the version and fixtures when changing those. Game logic lives under `src/games` and `src/rules.ts`. UI lives in `src/main.ts`, `src/panels.ts`, `src/board.ts` and `src/rooms`.

## Publish to an authorized HTTPS site

1. Run `npm ci`, `npm run build` and `npm run preview`. Check a full game on the preview URL.
2. Use an approved static site at the domain root. Set its build command to `npm ci && npm run build` and its publish directory to `dist`, or upload **the contents of dist** with index.html at the root. No secrets or server code are needed. Serve JavaScript, fonts, WebP and CSS with their normal MIME types. Revalidate index.html on release.
3. Restrict access on the host if the game is friends-only. A private GitHub project does not limit access to published files.
4. Open the HTTPS address in two independent browsers. Send a challenge through the intended group chat. Verify the fragment survives, the target agrees and another device can return a challenge.

The cabinet is silent. The generated effects could not be exported. Missing cues include peg contact, launch, lock, reel stop, fuse, wheel tick and vault opening. Use the Sound plugin for generated effects and add a separate mute control before enabling playback. Keep scoring independent of sound and animation.

[Four-pair playtest](PLAYTEST.md) · [Artwork](ART.md) · [Third-party notices](public/notices.txt)
