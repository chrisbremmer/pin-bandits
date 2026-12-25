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
| `npm run job` | How the Job plays for a newcomer, a regular and a sharp player, and what each gadget pays them |
| `npm run doors` | How often each bonus room pays what, for the doors of the Job. `-- --write` rebuilds `src/games/odds.json` |
| `npm run feel` | How one drop handles: today’s nudge against the save, on all 30 boards |
| `npm run standins` | Stand-in players for the league. See the top of `scripts/standins.ts` |
| `npm run shots` | Rebuild the hosted server’s shot table. See [HOSTING.md](HOSTING.md) |
| `npm run portable` | One offline HTML file in `portable/` |

Rapier runs the balls at 120 fixed steps per second. A replay depends on the physics version, board geometry, draws and scoring, so change the rules version in `src/challenge.ts` with any of them. Rules live in `src/rules.ts` and `src/games`. Chips live only in `src/bank.ts` and never reach the rules.

A twist is one heist’s house rules: what the cups, tags, machines and doors pay, how many drops and nudges there are, and one job on the side. The physics never changes. `start(seed, practice, twist)` takes one, a twisted heist replays from its seed, twist and inputs, and it has no challenge code. The catalogue and `checkTwist`, which every twist from outside must pass, are in `src/games/twist.ts`. A twist earns its place by spoiling the setup a regular already knows by heart; `scripts/aim.ts` measures that with perfect play. Inside a boosted door the rooms and the board show every prize at tonight’s rate, so what they show is what the score adds. A frame (`src/frame.ts`) puts a heist on the table outside the bank: no buy-in, no payout, nothing saved. The Lab at the bottom of Settings (`src/lab.ts`) is the first to use one.

A heist may also name its physics: `start(seed, practice, twist, physics)`. The one there is, `'save'`, has no nudge at the gate. A push carries the launched ball from the mouth of its cup into the one next door instead (`saveGate` and `hop` in `src/physics.ts`), twice a heist (`saves` in `src/games/twist.ts`), never into a wall, and not at all in a twist where every cup pays the same. While one is left, a ball hangs over its cup for a second and a half wherever a push could gain something (`hover` in `src/flight.ts`), and the buttons name what each cup pays. Where no cup next door is worth more it draws breath for a third of a second (`breath`) and drops. Nothing else about a drop’s length may depend on what it pays. The neon marker in Vegas waits as well: whichever way the ball goes, it is paid by the marker it would have met left alone. The name is part of the game state, so a seed, its physics and its inputs replay exactly wherever the real physics runs. The hosted shot table holds only the printed game and turns such a heist away, and it has no challenge code. A vault of the Job can be dealt for either physics (`deal` in `src/job.ts`), and its marks are only ones that a drop on that physics can be sure to reach. The Job itself plays the printed one, aimed by the chalk line (`src/aim.ts`), which is drawing only and moves no ball. With none named, nothing changes. A frame can also ask for the aim line (`src/aim.ts`, drawn by `src/chalk.ts`): chalk that shows each chute’s real flight as far as nothing can bend it, rings the symbols the chosen chute will tag and hangs the others’ under their numbers. It only draws. In the Lab, “The readable drop” plays both, a switch sets the feel of every heist, and the results offer the same vault on the other feel. Nothing the board does may depend on what a ball is about to pay: no slowing down, no word, no line. `tests/glass.spec.ts` holds it to that.

The Job is a run of five vaults, one at each location, on a card in the Lab or at `#job`. Each vault holds what one person of the old night shift is owed, and that is its target. Two marks on each drop pay extra, vaults three and five carry a contract from the twist catalogue, and each cracked vault adds a gadget to the kit. From the moment the target falls the player may take it and go. A lost vault can be called off for the alarm it would have cost, and the third alarm ends the job. What is over the target goes in the tin, and every full tin pays one more person. `src/job.ts` holds the rules and nothing else: a job follows from its seed, its scale and the player’s inputs, so it replays. Raise its `edition` with any change that would deal a saved job differently, and an older save is put away instead of played on. `src/tin.ts` has the people and the tin. Marks and gadgets are two optional fields of a twist (`src/games/kit.ts`), paid inside the rules on ledger lines of their own. `src/jobdesk.ts` has the screens and the save, and keeps every chip out of it. Set targets, the tin and gadget pay with `npm run job`, never by feel.

The doors of a job say how often each room pays what the vault still needs. That is measured, not guessed: `src/games/odds.json` holds 20,000 plays of every room with random choices. Run `npm run doors -- --write` after any change to what a room pays. The Getaway pays half on a job (`getaway` in the twist), because it is always open and cannot be failed.

The league is a vault of the day for a crew of friends. It has no screen yet: the party server answers it at `POST /api/league` (`server/league.mjs`), and `src/league.ts` is the browser’s typed client. A day has three steps. The blind run is your first run of the day’s vault. Then comes intel: every route your crew has taken and, after a wait, three shots from lookouts that nobody has played. The inside job is your second run. Both are replayed on the server, counted once and never replaced. Scores are set against a par for the day and shown inside a crew only, and whoever made a drop first is credited as the scout each time a crewmate’s inside job repeats it. A day you have not played hides its scores from you until it is over everywhere on Earth. After that the whole crew reads the same ones. A week’s take is a player’s best four blind runs of the seven days, so three days can be missed.

How blind is a blind run? The league’s `play` takes a run input by input, as a party room does. It keeps the run through a reload and refuses another start, so a screen should use it. `submit` takes a finished run and can only believe that it was the first. The day’s seed is public once the server hands it out, so a determined player can study the board at home first. A second enrolment can scout for the first, though not without a trace: whoever leaves a crew stays on its table for the days they played there, and the second player to go by a name has a number behind it. It is a crew game with nothing to win.

The league’s record is one file, `data.nosync/league.json`, or the file `LEAGUE_DATA` names. It holds the secret behind every vault to come. `npm run dev` serves the files of this project and refuses that folder, so keep it there or outside the project. The record goes back 35 days that somebody played, and each day keeps its own copy of the house rules it was played under. One process has the file at a time. A server that cannot use it says why and runs its parties without a league. `LEAGUE_LOOKOUT_MINUTES` sets the lookouts’ wait (180, or 0 for none). `npm run standins` fills a crew with flagged stand-in players so one person can see a living table, and `npm run standins -- --remove` takes them away. Stop the server first.

## Host it

[HOSTING.md](HOSTING.md) puts everything on Cloudflare’s free plan behind one shared password. Anywhere else, `dist` is a plain static site and party mode needs `npm run party` on a machine that stays on, with HTTPS in front. A private GitHub project does not hide a published site.

[Playtest guide](PLAYTEST.md) · [Artwork and sound](ART.md) · [Third-party notices](public/notices.txt)
