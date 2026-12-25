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
- One gift a day. Missed days cost nothing.
- A crate every three heists, and one for any payout of ×5 or better. Crates are never sold. Their odds are printed in the game: 60% common, 27% rare, 10% epic, 3% legendary.
- The Fence sells balls and cabinet finishes at fixed prices. They change looks only.
- A heist survives a refresh. A vault you have already played is free play, with no buy-in and no payout.

Balances live in each browser. Clearing site data clears them, and a determined friend can edit theirs. The [bankroll report](ECONOMY.md) shows what each table returns.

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
| `npm run test:party` | Party and league server tests |
| `npm run smoke -- --browser=all --workers=3` | Browser journeys in Chromium, Firefox and WebKit |
| `npm run physics` | Every possible shot, twice. See [PHYSICS.md](PHYSICS.md) |
| `npm run balance` | Every bonus on 30 boards. See [BALANCE.md](BALANCE.md) |
| `npm run economy` | Simulated bankrolls. See [ECONOMY.md](ECONOMY.md) |
| `npm run twists` | What each rule twist does to scores, doors and aim |
| `npm run today` | Today’s Vault with a stand-in crew, to try alone. See below |
| `npm run locks` | Which locks are fair on which board, for `server/locks.json`. Add `-- odds 42` to see how six weeks of nights play |
| `npm run standins` | Stand-in players for the league. See the top of `scripts/standins.ts` |
| `npm run shots` | Rebuild the hosted server’s shot table. See [HOSTING.md](HOSTING.md) |
| `npm run portable` | One offline HTML file in `portable/` |

Rapier runs the balls at 120 fixed steps per second. A replay depends on the physics version, board geometry, draws and scoring, so change the rules version in `src/challenge.ts` with any of them. Rules live in `src/rules.ts` and `src/games`. Chips live only in `src/bank.ts` and never reach the rules.

A twist is one heist’s house rules: what the cups, tags, machines and doors pay, how many drops and nudges there are, and one job on the side. The physics never changes. `start(seed, practice, twist)` takes one, a twisted heist replays from its seed, twist and inputs, and it has no challenge code. The catalogue and `checkTwist`, which every twist from outside must pass, are in `src/games/twist.ts`. A twist earns its place by spoiling the setup a regular already knows by heart; `scripts/aim.ts` measures that with perfect play. Inside a boosted door the rooms and the board show every prize at tonight’s rate, so what they show is what the score adds. A frame (`src/frame.ts`) puts a heist on the table outside the bank: no buy-in, no payout, nothing saved. The Lab at the bottom of Settings (`src/lab.ts`) and Today’s Vault (`src/today/`) use one. A frame may also keep the inputs so that a refresh changes nothing, point the next drop, draw on the glass, and take the place of the plate, the controls and the guide.

The league deals one vault a night to a crew of friends. The party server answers it at `POST /api/league` (`server/league.mjs`), and `src/league.ts` is the browser’s typed client. The screens are in `src/today/`. A ticket for Today’s Vault appears on the cabinet when a league answers, and `#today` opens it. Without a league the game shows no sign of it.

The lock is a picture: three to five of the nine symbols that must be lit (`src/lock.ts`). It opens with the ball that lights the last of them, and that ball’s number is the whole result. Points decide nothing, so the board prints none, and no bonus room follows. A night has two parts. First you look round with two free balls, 1 and 2 or 3 and 4, whichever fewer of your crew have thrown: each ball number plays differently. Then you crack it: four balls, one go, each chute once, with everybody’s shots chalked on the glass. Pencil in a line for each ball and the run plays your plan by itself until you stop it.

Your crew’s chalk is sealed until you have looked, and their results until your own is in. Mabel, at the telephone exchange, brings each ball you did not look at up to two shots. She rings at once where nobody has been, or while the chalk would end a casual run one symbol short more often than it opens the lock, and otherwise three hours after your look. Her shots are picked blind, and the glass says so. Miss a night and nothing happens: a week goes by a player’s first four, and the last seven stay in the drawer to play late. A vault that held can be gone back for from the next day on, as often as it takes, with the shots that opened it on the glass. That pays whoever was waiting for their wages and moves nobody’s table.

The dealer (`server/league.mjs`) picks place, picture and house rule from the league’s secret, out of the locks that `npm run locks` found fair on that very board. With their own two balls and Mabel’s on the glass, a casual newcomer opens it at least half the time, and neither they nor a careful player ends one symbol short more often than it opens. No picture comes back to the same place within three weeks. The model players are in `src/odds.ts`. The same code reads the chalk that is really there: when some of it opens the lock for certain the glass says in how many balls, and otherwise how often the lock opens for a casual player.

Both runs are replayed on the server, counted once and never replaced. The league’s `play` hears of each ball as it leaves its chute, so a refresh loses nothing and a second tab gets no second try. A run that ends with the league down is told as it was, kept in the browser and handed in later (`src/today/runs.ts`). Names come off a list, for players and for crews, and nothing anybody types is shown to anybody else. The night’s seed is public once the server hands it out, so a determined player can work out the board at home first. A second enrolment can look for the first, though not without a trace: whoever leaves a crew stays on its table for the nights they played there. It is a crew game with nothing to win.

The league’s record is one file, `data.nosync/league.json`, or the file `LEAGUE_DATA` names. It holds the secret behind every vault to come. `npm run dev` serves the files of this project and refuses that folder, so keep it there or outside the project. The record goes back 35 days that somebody played, and each day keeps its own copy of the house rules it was played under. One process has the file at a time. A server that cannot use it says why and runs its parties without a league. `LEAGUE_MABEL_MINUTES` sets how long after a look Mabel rings (180, or 0 for at once). `npm run standins` fills a crew with flagged stand-in players so one person can see a living table, and `npm run standins -- --remove` takes them away. Stop the server first.

To live a few nights of it alone:

```sh
npm run today
```

Open the address it prints. Add `-- --port 5241` for another port. A crew of stand-ins has played the last six nights, and one of them has looked at tonight’s balls 3 and 4. After your own look the others come in over the next four minutes, the first after half a minute and one of them down your chalk. “Skip to this evening” brings them at once, and “Skip to tomorrow” turns the night. Both are under the paper, and only here. Mabel takes 25 seconds, except on the first evening, when she has rung already. The demo is kept in `data.nosync/demo.json`; add `-- --fresh` to start it over. The wiring is in `server/demo.mjs`, outside the league.

Each stand-in has a way of playing that holds over the nights (`scripts/cast.ts`). Nell pencils in all four balls. Otis takes the biggest chalk. Pearl goes down a friend’s, and yours before anybody else’s. Gus goes in the moment the look is over, on next to no chalk. Dot throws where nobody has been, for as long as the chalk leaves a way in after it. Lefty saves it for the last ball. Three in ten of other people’s lines go past them, none of them knows what a shot does before somebody has thrown it, and the league replays their runs like anybody’s. Beside a player who follows the chalk, Nell opens about nine vaults in ten and Gus six, somebody’s vault holds on three nights in four, and on about one night in ten all who open it finish on the same ball.

## Host it

[HOSTING.md](HOSTING.md) puts everything on Cloudflare’s free plan behind one shared password. Anywhere else, `dist` is a plain static site and party mode needs `npm run party` on a machine that stays on, with HTTPS in front. A private GitHub project does not hide a published site.

[Playtest guide](PLAYTEST.md) · [Artwork and sound](ART.md) · [Third-party notices](public/notices.txt)
