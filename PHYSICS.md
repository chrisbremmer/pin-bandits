# Testing the vault

Run `node --import tsx --test tests/physics.test.ts` to exercise all 540 scheduled shots, or `node --import tsx scripts/physics.ts` for the full sweep. These measurements use Node 25.2.1 and Rapier 2D 0.21.0. Each simulation creates a fresh world, ticks at 120 Hz and ends at the first downward crossing inside the cup dividers. Presentation interpolates those samples and can be skipped. The game caches each distinct shot in memory after its first simulation.

## Release sweep

10,000 fresh simulations cycled over the six schedules, nine steps, five chutes and two rail directions. Every simulation matched the corresponding cached trajectory at every tick, including its scored pins and cup. The test suite also checked exactly one crossing for each shot. No unresolved drops or invalid positions occurred. Flight times in simulation seconds ranged from 0.90 to 4.51 with a mean of 2.73. The normal display plays this at 1.35× speed. Cup counts from left to right were 2,051 / 1,523 / 1,441 / 912 / 1,057 / 737 / 2,279. The distribution varies by schedule and player input. This finite set of tests does not estimate how often friends will choose those shots.

Each board reached all nine targets and all seven cups within the four setup positions. The table counts unlocked bonuses across **all 10,000 ordered setups per board**. An unlock can overlap any other. The final column compares the best possible setup score with the best setup that repeats the same chute and rail every time.

| Seed mod 6 | Reels | Dynamite | Diamond | Getaway | Wheel | Motherlode | Best / repeat |
|---|---:|---:|---:|---:|---:|---:|---:|
| 0 | 1,408 | 2,080 | 2,440 | 10,000 | 5,616 | 4,228 | 520 / 440 |
| 1 | 1,688 | 1,808 | 1,518 | 10,000 | 6,486 | 5,224 | 540 / 440 |
| 2 | 1,870 | 1,808 | 2,528 | 10,000 | 6,761 | 5,629 | 540 / 430 |
| 3 | 1,888 | 3,484 | 1,848 | 10,000 | 7,228 | 6,305 | 540 / 490 |
| 4 | 1,088 | 3,216 | 2,804 | 10,000 | 6,434 | 5,142 | 540 / 440 |
| 5 | 1,936 | 540 | 2,184 | 10,000 | 4,732 | 3,652 | 480 / 440 |

## Getaway tuning

Initially, the best multiball volley never beat the best Quiet Crack sequence. I changed the upper deflector schedule on bonus shots before release. For each distinct reachable setup tag pattern, the sweep now compares all 1,000 precision sequences with all four volley choices. Each route has opportunities to win on every board.

| Seed mod 6 | Quiet better | Equal | Volley better |
|---|---:|---:|---:|
| 0 | 106 | 22 | 120 |
| 1 | 144 | 0 | 138 |
| 2 | 117 | 0 | 110 |
| 3 | 99 | 0 | 122 |
| 4 | 115 | 15 | 88 |
| 5 | 74 | 6 | 92 |

These are perfect-information comparisons. Human players still need to test how well the visible deflector and rail explain their options. Any change to the physical layout, step schedule, engine or scoring requires a fresh sweep and a new replay version.

## Browser measurements

A local Vite smoke test opened the cabinet at 390×844 CSS pixels with touch enabled and a device pixel ratio of 1. On headless Chromium and WebKit, selecting a chute by touch updated its accessible pressed state. Chute hit regions were at least 44×44 in all the tested viewports (360×640, 390×844, 844×390 and 1366×768).

One wide Practice Getaway volley on each engine, measured from just before Launch until the receipt appeared, gave the following requestAnimationFrame intervals. These measurements used the adaptive framebuffer, normal motion and no frame capture during the shot. To repeat, collect successive animation callback timestamps in the page, compute 1,000 times the interval count divided by total elapsed milliseconds, and take the 95th percentile interval.

| Local browser | Intervals | Callback rate | 95th percentile interval |
|---|---:|---:|---:|
| Chromium with software WebGL | 199 | 57.7 Hz | 16.8 ms |
| WebKit | 204 | 58.6 Hz | 23 ms |

A browser callback is not proof that the display presented the frame. Physical phone performance, especially on high-density screens, remains unverified.
