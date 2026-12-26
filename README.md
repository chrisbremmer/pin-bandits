# Pin Bandits 2.0

A play-money vault heist for friends. Buy in, drop four balls, nudge them mid-flight, pick a bonus and get paid by your score. Send the same vault to a friend, or open a party and race for the pot.

Chips are play money. They cannot be bought, sold, sent or cashed out. There are no accounts, ads, analytics or purchases.

## Play

| Step | What happens |
| --- | --- |
| Buy in | Pick 50 chips or more. The first drop takes them. |
| Aim | Tap a chute or press **1–5**. Tilt the rail with the arrows. Press **Drop** or **Space**. |
| Nudge | Time slows once per drop. Knock the ball left or right, or let it ride. |
| Tag | Every new symbol pays 20 and helps open a bonus. |
| Choose | After four drops pick one open door. **Double down** first if you like the look of it. |
| Get paid | Your score sets the payout, from nothing up to ×75. |

| Bonus | Key | What you do |
| --- | --- | --- |
| Getaway | Always open | Launch three balls, take six careful shots in Quiet Crack, or steer the Police Pursuit. |
| The Vault Reels | Three moons | Free spins with tumbling wins, wilds and one reel to hold. |
| Dynamite | Three bolts | Blow the hall open, then choose a tunnel. |
| Diamond Lock | Three stars | Lock gems and pick tools that grow the tray. |
| The Big Score | One of each symbol | Spin inward through three rings. |
| The Motherlode | Seven pins including every type | Wild reels, a pour of gold and five golden balls. |

Five locations have their own machinery: Midnight Bank, Neon Vegas, Pirate’s Cove, Area 51 and The Underworld. **Practice** opens any bonus for free. The question mark holds the full rules.

## The bank

Tap the chip counter for the bank.

- Everyone starts with 1,000 chips. The exact payout tables are on screen. Bigger tables pay more and ask for a better score.
- Below 50 chips the house gives you 500, free, every time.
- The doors say how often each bonus wins chips from where you stand, or doubles the buy-in once you are ahead. That is counted, not guessed: `src/games/odds.json` holds 20,000 plays of every room with random choices, the Getaway once for every number of tagged symbols, and the words never round up. Double down changes what is won or lost, never how often.
- One gift a day. Missed days cost nothing.
- A crate every three heists, and one for any payout of ×5 or better. Crates are never sold. Their odds are printed in the game: 60% common, 27% rare, 10% epic, 3% legendary.
- The Fence sells balls and cabinet finishes at fixed prices. They change looks only.
- A heist survives a refresh. A vault you have already played is free play, with no buy-in and no payout.

Balances live in each browser. Clearing site data clears them, and Safari on an iPhone does that by itself after about a week without a visit. To keep a copy, open **The bank → Your save** (or **Settings → Your save**), press **Copy my save** and paste the text into your notes or a message to yourself. The same page brings it back, also on another phone, shows what it would replace first, and can undo that once. The text holds chips, looks and the heist on the table, but no names, friends or party seats. A stored save the game cannot read is set aside and never written over.

A determined friend can edit their balance. The [bankroll report](ECONOMY.md) shows what each table returns.

## Play with friends

**Challenge link.** Finish a heist and choose **Challenge**. Your friend gets the same board and the same luck, then sees both scores. From a downloaded file you send a code instead: **Settings → Challenge code**. Try `#pb3.0.2363akz`. Links contain the seed and your actions, so a curious friend can read them.

**Party.** Live duels and five-round tournaments with an invite, spectators, reactions, rejoining and an optional chip ante. Party needs the small server below. Everything else works without it.

```sh
npm ci
npm run build
npm run party -- --port 4174
```

Open `http://localhost:4174`. By default only this computer can connect. To let phones on your own Wi-Fi join:

```sh
HOST=0.0.0.0 npm run party -- --port 4174
```

Then open this computer’s network address on each phone. The first time, macOS may ask whether Node can accept connections. If you put the server behind a tunnel or your own domain, list that name in `PARTY_HOSTS`. Use HTTPS there.

Rooms live in the server’s memory. The server replays every submitted action with the same rules, so race scores cannot be typed in. Antes and pots are paid into each player’s own browser balance on trust. Invites stay out of ordinary share links. Treat an invite like a key to the room.

## Clips

Every play in a receipt has a film button. It makes a short vertical video on your device. Some browsers cannot record video; the replay link always works.

## Develop

Node 24 or 25.

```sh
npm ci
npx playwright install chromium firefox webkit
npm run dev
```

| Command | Does |
| --- | --- |
| `npm run check` | Unit tests, type check, build and Chromium journeys |
| `npm run test:party` | Party server tests |
| `npm run smoke -- --browser=all --workers=3` | Browser journeys in Chromium, Firefox and WebKit |
| `npm run physics` | Every possible shot, twice. See [PHYSICS.md](PHYSICS.md) |
| `npm run balance` | Every bonus on 30 boards. See [BALANCE.md](BALANCE.md) |
| `npm run doors` | How often each bonus pays what, and where nudges end. `-- --write` counts again for the doors and the guide |
| `npm run economy` | Simulated bankrolls. See [ECONOMY.md](ECONOMY.md) |
| `npm run shots` | Rebuild the hosted server’s shot table. See [HOSTING.md](HOSTING.md) |
| `npm run portable` | One offline HTML file in `portable/` |

Rapier runs the balls at 120 fixed steps per second. A replay depends on the physics version, board geometry, draws and scoring, so change the rules version in `src/challenge.ts` with any of them. Rules live in `src/rules.ts` and `src/games`. Chips live only in `src/bank.ts` and never reach the rules. The copied text is made and read in `src/save.ts`. It points into the lists of looks, outfits, trails, bonuses and buy-ins by position, so append to those lists only.

## Host it

[HOSTING.md](HOSTING.md) puts everything on Cloudflare’s free plan behind one shared password. Anywhere else, `dist` is a plain static site and party mode needs `npm run party` on a machine that stays on, with HTTPS in front. A private GitHub project does not hide a published site.

[Playtest guide](PLAYTEST.md) · [Artwork and sound](ART.md) · [Third-party notices](public/notices.txt)
