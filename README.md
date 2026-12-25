# Pin Bandits 2.0

A play-money vault heist for friends. Buy in, drop four balls, nudge them mid-flight, pick a bonus and get paid by your score. Send the same vault to a friend, or open a party and race for the pot.

Chips are play money. They cannot be bought, sold, sent or cashed out. There are no accounts, ads, analytics or purchases.

## Trying the 3.0 prototypes

```sh
npm ci
npm run pb3
```

Open `http://localhost:4190/#preview`. It shows a card with a button for each prototype. None of them moves a chip or touches a record. A small “3.0 preview” ticket then stays on the cabinet and brings you back to the card, in one tap from a board and in two from most cards.

Try them in this order: look round today’s vault, crack a vault or two in the Job, then come back and crack today’s.

**Today’s Vault**

- What it is: one vault a night, the same for your whole crew. It opens when every symbol of its picture is lit, and points count for nothing. First you look round with two balls that do not count, then you have one go that does.
- How to try it: press **Today’s Vault**, then **Look round**. Sign with the name it offers and join the Night Shift, a crew that the computer plays. Everybody’s shots are then chalked on the glass: tap one to pencil it in for that ball. Press **Crack it now**, or **Come back later** when there is more chalk. A ball without a line is aimed down the best chalk there is, and **Drop** says whose that is. “Skip to this evening” and “Skip to tomorrow” in the paper turn the clock.
- Pay attention to: whether you wait for your crew’s chalk before you go, and whether you want to come back tomorrow.

**The Job**

- What it is: five vaults in a row, each with a target. Two marks on every board pay extra, every cracked vault adds a gadget, and the third alarm ends the job.
- How to try it: press **The Job**, then **To work**. The middle scale is chosen for you; Apprentice is there for people new to the game. Tap anywhere under a chute to pick it. **Park the job** keeps it for later.
- Pay attention to: whether you pick other chutes than you would in the ordinary game, whether a gadget changes your aim, and whether the odds on the doors help you choose one.

**The readable drop**

- What it is: the same drop with two aids. An aim line shows each chute’s first bounces, and two saves a heist push a ball from its cup into the one next door.
- How to try it: press **The readable drop** and play the vault. On the result, press **Same vault, other feel** to play it again as it drops today.
- Pay attention to: how often the ball did what you meant, and whether the wait over the cups is exciting or slow.

**The Lab**

- What it is: twelve heists, each with one rule of the house bent.
- How to try it: press **The Lab** and pick one. **Again** deals the same twist on a new vault.
- Pay attention to: which twist makes you aim somewhere new, and which one you would play twice.

**Drop feel**, the switch on the card, sets the drop for the Job and the Lab: today’s drop, the aim line, or the line and the save. It starts on the aim line and is remembered. The save is for the Lab only: in the Job that setting shows the line. Today’s Vault always has today’s drop, because its odds and its chalk go by it.

**Two people on one computer** can share a vault. Look round, press **Sign without a crew** and then **Play with friends**. That starts a crew, and the card shows what to send: a sentence, a link and **Copy the invitation**. Open the link in a private window, which is a second player with a name of their own. Once both have looked round, each reads the other’s chalk. Whoever sits in the Night Shift already can leave it at the bottom of the paper (**Paper** on the table opens it), and start a crew there.

Stop it with Ctrl+C. The same command picks everything up again, crews and nights included, from `data.nosync/pb3.json`. `npm run pb3 -- --fresh` starts those over. For another port: `npm run pb3 -- --port 4191`. For phones on your own Wi-Fi: `HOST=0.0.0.0 npm run pb3`, which prints the address to open there. Your progress is kept by the browser, so a private window is a new player.

## Play

| Step     | What happens                                                                              |
| -------- | ----------------------------------------------------------------------------------------- |
| Buy in   | Pick 50 chips or more. The first drop takes them.                                         |
| Aim      | Tap a chute or press **1–5**. Tilt the rail with the arrows. Press **Drop** or **Space**. |
| Nudge    | Time slows once per drop. Knock the ball left or right, or let it ride.                   |
| Tag      | Every new symbol pays 20 and helps open a bonus.                                          |
| Choose   | After four drops pick one open door. **Double down** first if you like the look of it.    |
| Get paid | Your score sets the payout, from nothing up to ×75.                                       |

| Bonus           | Key                             | What you do                                                                             |
| --------------- | ------------------------------- | --------------------------------------------------------------------------------------- |
| Getaway         | Always open                     | Launch three balls, take six careful shots in Quiet Crack, or steer the Police Pursuit. |
| The Vault Reels | Three moons                     | Free spins with tumbling wins, wilds and one reel to hold.                              |
| Dynamite        | Three bolts                     | Blow the hall open, then choose a tunnel.                                               |
| Diamond Lock    | Three stars                     | Lock gems and pick tools that grow the tray.                                            |
| The Big Score   | One of each symbol              | Spin inward through three rings.                                                        |
| The Motherlode  | Seven pins including every type | Wild reels, a pour of gold and five golden balls.                                       |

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

| Command                                      | Does                                                                                                                                                                                           |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`                              | Unit tests, type check, build and Chromium journeys                                                                                                                                            |
| `npm run test:party`                         | Party and league server tests                                                                                                                                                                  |
| `npm run smoke -- --browser=all --workers=3` | Browser journeys in Chromium, Firefox and WebKit                                                                                                                                               |
| `npm run physics`                            | Every possible shot, twice. See [PHYSICS.md](PHYSICS.md)                                                                                                                                       |
| `npm run balance`                            | Every bonus on 30 boards. See [BALANCE.md](BALANCE.md)                                                                                                                                         |
| `npm run economy`                            | Simulated bankrolls. See [ECONOMY.md](ECONOMY.md)                                                                                                                                              |
| `npm run twists`                             | What each rule twist does to scores, doors and aim                                                                                                                                             |
| `npm run job`                                | Whether the Job meets its goals: how it plays for a newcomer, a regular and a sharp player, and how much of each gadget’s pay comes by accident                                                |
| `npm run doors`                              | How often each bonus room pays what, for the doors of the Job. `-- --write` rebuilds `src/games/odds.json`                                                                                     |
| `npm run feel`                               | How one drop handles: today’s nudge against the save, on all 30 boards                                                                                                                         |
| `npm run today`                              | Today’s Vault with a stand-in crew, to try alone. See below                                                                                                                                    |
| `npm run locks`                              | Which locks are fair on which board, for `server/locks.json`. Add `-- odds 42` to see how six weeks of nights play, or `-- own 60` to set 60 nights with a ball 1 of your own beside 60 others |
| `npm run standins`                           | Stand-in players for the league. See the top of `scripts/standins.ts`                                                                                                                          |
| `npm run shots`                              | Rebuild the hosted server’s shot table. See [HOSTING.md](HOSTING.md)                                                                                                                           |
| `npm run portable`                           | One offline HTML file in `portable/`                                                                                                                                                           |

Rapier runs the balls at 120 fixed steps per second. A replay depends on the physics version, board geometry, draws and scoring, so change the rules version in `src/challenge.ts` with any of them. Rules live in `src/rules.ts` and `src/games`. Chips live only in `src/bank.ts` and never reach the rules.

A twist is one heist’s house rules: what the cups, tags, machines and doors pay, how many drops and nudges there are, and one job on the side. The physics never changes. `start(seed, practice, twist)` takes one, a twisted heist replays from its seed, twist and inputs, and it has no challenge code. The catalogue and `checkTwist`, which every twist from outside must pass, are in `src/games/twist.ts`. A twist earns its place by spoiling the setup a regular already knows by heart; `scripts/aim.ts` measures that with perfect play. Inside a boosted door the rooms and the board show every prize at tonight’s rate, so what they show is what the score adds. A frame (`src/frame.ts`) puts a heist on the table outside the bank: no buy-in, no payout, nothing saved. The Lab at the bottom of Settings (`src/lab.ts`) and Today’s Vault (`src/today/`) use one. A frame may also keep the inputs so that a refresh changes nothing, point the next drop, draw on the glass, and take the place of the plate, the controls and the guide.

A heist may also name its physics: `start(seed, practice, twist, physics)`. With none named, nothing changes. The one there is, `'save'`, has no nudge at the gate. A push carries the launched ball from the mouth of its cup into the one next door instead (`saveGate` and `hop` in `src/physics.ts`), twice a heist (`saves` in `src/games/twist.ts`), never into a wall, and not at all in a twist where every cup pays the same. While one is left, a ball hangs over its cup for a second and a half wherever a push could gain something (`hover` in `src/flight.ts`), and the buttons name what each cup pays. Where no cup next door is worth more it draws breath for a third of a second (`breath`) and drops. That is all the board may do because of what a ball is about to pay: no other slowing down, no word, no line. `tests/glass.spec.ts` holds it to that. The neon marker in Vegas waits as well: whichever way the ball goes, it is paid by the marker it would have met left alone. The name is part of the game state, so a seed, its physics and its inputs replay exactly wherever the real physics runs. The hosted shot table holds only the printed game and turns such a heist away, and it has no challenge code. A vault of the Job can be dealt for either physics (`deal` in `src/job.ts`), and its marks are only ones that a drop on that physics can be sure to reach. The Job itself plays the printed one, whatever the drop feel, and so does Today’s Vault: a picture lock and a look round are refused on any other. A frame can also ask for the aim line (`aimLine`; `src/aim.ts`, drawn by `src/chalk.ts`), which shows each chute’s real flight as far as nothing can bend it, rings the symbols the chosen chute will tag and puts every chute’s own on the slip under it. It only draws, and moves no ball. The drop feel is one setting for both (`src/feel.ts`). Its switch is on the preview card and in the Lab. It is kept once a browser has been to `#preview`; without that visit the Lab’s switch lasts as long as the page, and nothing is written down.

Every heist on a frame has a few things in common, whoever supplies it. Between drops a tap anywhere on the glass picks the chute above it, and the other chutes glow until one has been picked (`src/choice.ts`). A frame that prints a goal says through `short` that it has not been reached. Until then the cabinet plays no win sound, shows no banner and lets nobody cheer, however much a ball paid. `tests/frame.spec.ts` holds this. A frame that says `returns` has its heist put aside for another one and gets its table back after it. The card at `#preview` is `src/preview.ts`: another prototype is another line in its list.

Two modes outlast a refresh, each in its own way. The Job writes its inputs down in the browser (`pb-job`) and has `#job` in the address while it is on the table. A run of Today’s Vault is kept in the browser too (`pb-vault`), but only until its league has it, because the league has the last word on every ball. It has `#today` in the address. Neither takes the table from the other: a run that waits is offered in the paper. `tests/together.spec.ts` plays them side by side.

The Job is a run of five vaults, one at each location, on a card in the Lab or at `#job`. Each vault holds what one person of the old night shift is owed, and that is its target. Two marks on each drop pay extra, vaults three and five carry a contract from the twist catalogue, and each cracked vault adds a gadget to the kit. From the second vault on a watchman sits at one chute and shuts it (`watch` in the twist), so that one route does not serve a whole job. From the moment the target falls the player may take it and go. A lost vault can be called off for the alarm it would have cost, and the third alarm ends the job. A vault that held says which alarm rang and who is still owed, and nothing on the card, on the front page or in what a screen reader hears says how much it was short: the next board has nothing to do with it. `tests/job.spec.ts` holds this. What is over the target goes in the tin, and every full tin pays one more person. `src/job.ts` holds the rules and nothing else: a job follows from its seed, its scale and the player’s inputs, so it replays. Raise its `edition` with any change that would deal a saved job differently, and an older save is put away instead of played on. `src/tin.ts` has the people and the tin. Marks and gadgets are two optional fields of a twist (`src/games/kit.ts`), paid inside the rules on ledger lines of their own. `src/jobdesk.ts` has the screens and the save, and keeps every chip out of it. Set targets, the tin and gadget pay with `npm run job`, never by feel. The targets of Apprentice and Journeyman are set without the aim line, for whoever has turned it off, and those of Master with it, as a job starts.

A gadget pays for what the player did and never for where the ball went: which chute, after which other, how the rail stood, whether there was a nudge. That is known before the ball is let go, so the screen can say it: a slip under each chute, one by each nudge, and a token on the plate for each gadget in hand, ringed red when the drop as it is set would end its plan. No gadget pays for standing still. Each one that pays also raises both marks for that ball (`markPay.raise`), so the kit says when to aim and leaves the aiming to the player. `src/games/kit.ts` has the twenty gadgets and the one function that pays them. `src/games/hints.ts` asks that same function what to say, `src/slips.ts` places the slips on the board and `src/tokens.ts` draws the tokens. There is one slip a chute. It has what the kit pays there, on brass, and beside it the symbols the aim line reaches from there. With only symbols it is plain paper, and with neither there is no slip. `tests/slips.test.ts` holds every slip to what a drop pays, and keeps the print off the numbers, the ball and the marks. A gadget belongs in the box only when less than half of what it is worth to somebody who plays for it comes by accident to somebody who does not. `npm run job` prints that figure for each one, plays thousands of jobs with the players in `scripts/crew.ts` and says which goals are met.

The doors of a job say how often each room pays what the vault still needs. That is measured, not guessed: `src/games/odds.json` holds 20,000 plays of every room with random choices. Run `npm run doors -- --write` after any change to what a room pays. The Getaway pays half on a job (`getaway` in the twist), because it is always open and cannot be failed.

The league deals one vault a night to a crew of friends. The party server answers it at `POST /api/league` (`server/league.mjs`), and `src/league.ts` is the browser’s typed client. The screens are in `src/today/`. `#today` opens it, and so does a crew’s link. A browser that has been there, or to `#preview`, finds a ticket for it on the cabinet whenever a league answers. Everybody else plays the game as it was, and no league is asked.

The lock is a picture: three to five of the nine symbols that must be lit (`src/lock.ts`). It opens with the ball that lights the last of them, and that ball’s number is the whole result. Points decide nothing, so the board prints none, and no bonus room follows. A night has two parts. First you look round with two free balls, 1 and 2 or 3 and 4, whichever fewer of your crew have thrown: each ball number plays differently. On some nights ball 1 is everybody’s own, and the two are 2 and 3 or 3 and 4. Then you crack it: four balls, one go, each chute once, with everybody’s shots chalked on the glass. Pencil in a line for each ball and the run plays your plan by itself until you press Hold. A ball without a line is set on the one that lights the most of what is missing, and Drop says which it is. If none does, the ball goes where nobody has been, by lot, and keeps out of the chutes that a sure way through the rest still needs.

Your crew’s chalk is sealed until you have looked, and their results until your own is in. A ball that nobody has looked at stays dark until a friend looks round, or until you throw it in the run that counts. Mabel, at the telephone exchange, stands in for friends where there are none to wait for: she brings each ball you did not look at up to two shots. She rings right after your look or not at all that day. She does on your first night, when nobody else sits in your crews or none of them looked round the day before, and after two vaults in a row that held. Her shots are picked blind, and the glass says so. On a first night, and after three that held, she looks them up instead: one of her two on each ball lies on a way that opens the lock from that glass, the other is picked blind, and the glass says that much and not which. Miss a night and nothing happens: a week goes by a player’s first four, and the last seven stay in the drawer to play late. Its table is led by whoever opened the most beyond what the chalk alone was good for, so that going in last, or only on nights when the glass is full, counts for less. A vault that held can be gone back for from the next day on, as often as it takes, with the shots that opened it on the glass. That pays whoever was waiting for their wages and moves nobody’s table.

Whoever comes back is told what their friends did meanwhile, by name. **See it on the glass** opens on the very ball the news is about, and that ball falls once more. A friend who has been in before you is news as well, and how it went stays sealed. A friend whose vault held is on the glass with their four balls, and the paper says only that they have been. The first paper of a day begins with what came of the last night you were there for. The card of a night that is done asks the league once a minute while it is in view, and the ticket on the cabinet every five minutes. Neither asks while the page is out of sight, and nothing counts as read then.

The game sends no messages. After a look and after a run it has a line to paste into the group chat instead: who has which symbol and what no chalk lights yet, or whose chalk a run went down. While two balls are dark and whoever looks next gets them, it asks for what those may light. It names people, symbols and balls and never a chute, and its link is a plain one. Only the invitation holds a seat in the crew. The words are in `src/today/day.ts`, and `tests/return.spec.ts` plays the second visits.

The dealer (`server/league.mjs`) picks place, picture and house rule from the league’s secret, out of the locks that `npm run locks` found fair on that very board. With their own two balls and Mabel’s on the glass, a casual newcomer opens it at least half the time, and neither they nor a careful player ends one symbol short more often than it opens. On a night she is silent the same newcomer opens it 44 times in 100 with their own two balls alone, 57 with the chalk of one friend and 71 with that of three (`npm run locks -- odds 60`). No picture comes back to the same place within two weeks, and no board while anybody can still open a paper it was in. The model players are in `src/odds.ts`. The same code reads the chalk that is really there: a slip of paper on the glass says in how many balls some of it opens the lock for certain, or what none of it lights yet, and never which lines to take. The figure on the big button is the chance of a third player, who only presses Drop. The page aims by that player’s rule (`button` in `src/odds.ts`), so the figure is the button’s own. The button beside it says what that chance typically comes to with one more friend in and with three, or with as many as can still come today.

On about one night in three, and never two in a row, ball 1 is everybody’s own. No look round shows it, and no line for it, not even one of Mabel’s, leaves the server for a player whose run is not over. A certain way in then lies on the other three balls alone. It works whatever ball 1 lights, as long as that ball leaves its chutes free, and Drop sets it where it does. A plan waits for ball 1 and then plays itself, unless that ball took a chute it needs. Over 60 nights of each kind, with three friends in (`npm run locks -- own 60`):

|                                                      | Ball 1 is your own | Other nights |
| ---------------------------------------------------- | ------------------ | ------------ |
| A casual player opens it                             | 70%                | 71%          |
| A player who plans opens it                          | 99%                | 97%          |
| A certain way in is on the glass before ball 1       | 79%                | 80%          |
| Balls of a planned run that follow no chalk          | 46%                | 19%          |
| Four planners who all open it do so on the same ball | 48%                | 88%          |

The limits for these locks are the same but for one. A careful player’s own two balls may light the whole picture 35 times in 100, and not 20, because a run that starts with an unseen ball is no copy of the look. With 20 only five locks on three of the thirty boards are left, too few for one night in three.

Both runs are replayed on the server, counted once and never replaced. The league’s `play` hears of each ball as it leaves its chute, so a refresh loses nothing and a second tab gets no second try. A run that ends with the league down is told as it was, kept in the browser and handed in later (`src/today/runs.ts`). Names come off a list, for players and for crews, and nothing anybody types is shown to anybody else. The night’s seed is public once the server hands it out, so a determined player can work out the board at home first. A second enrolment can look for the first, though not without a trace: whoever leaves a crew stays on its table for the nights they played there, and a look that calls its paper an old one is on the glass for as long as others have that night before them. It is a crew game with nothing to win.

The league’s record is one file, `data.nosync/league.json`, or the file `LEAGUE_DATA` names. It holds the secret behind every vault to come. `npm run dev` serves the files of this project and refuses that folder, so keep it there or outside the project. The record goes back 35 days that somebody played, and each day keeps its own copy of the house rules it was played under. One process has the file at a time. A server that cannot use it says why and runs its parties without a league. `npm run standins` fills a crew with flagged stand-in players so one person can see a living table, and `npm run standins -- --remove` takes them away. Stop the server first.

To live a few nights of it alone:

```sh
npm run today
```

Open the address it prints. Add `-- --port 5241` for another port. A crew of stand-ins has played the last six nights, and one of them has looked at tonight’s balls 3 and 4. After your own look the others come in over the next four minutes, the first after half a minute and one of them down your chalk. “Skip to this evening” brings them at once, and “Skip to tomorrow” turns the night. Both are under the paper, and only here. Mabel rings on the first evening. After that the crew is in every night, so she only does when two vaults in a row have held. On the second or the third night ball 1 is everybody’s own. The demo is kept in `data.nosync/demo.json`; add `-- --fresh` to start it over. The wiring is in `server/demo.mjs`, outside the league.

Each stand-in has a way of playing that holds over the nights (`scripts/cast.ts`). Nell pencils in all four balls. Otis takes the biggest chalk. Pearl goes down a friend’s, and yours before anybody else’s. Gus goes in the moment the look is over, on next to no chalk. Dot throws where nobody has been, for as long as the chalk leaves a way in after it. Lefty saves it for the last ball. Three in ten of other people’s lines go past them, none of them knows what a shot does before somebody has thrown it, and the league replays their runs like anybody’s. Beside a player who follows the chalk, Nell opens about nine vaults in ten and Gus six, somebody’s vault holds on three nights in four, and on about one night in ten all who open it finish on the same ball.

## Host it

[HOSTING.md](HOSTING.md) puts everything on Cloudflare’s free plan behind one shared password. Anywhere else, `dist` is a plain static site and party mode needs `npm run party` on a machine that stays on, with HTTPS in front. A private GitHub project does not hide a published site.

[Playtest guide](PLAYTEST.md) · [Artwork and sound](ART.md) · [Third-party notices](public/notices.txt)
