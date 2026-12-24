# PIN BANDITS balance report

Run `node --import tsx scripts/balance.ts > BALANCE.md` from the project root. Rules version pb2.

120000 legal setups across 6 schedules. Every ordered combination of four drops was tested twice per schedule with different challenge seeds. For every setup, all unlocked routes played against the same starting score and tags. 447146 bonus runs terminated and reconciled with their receipts. 4474 sampled URL round trips reproduced identical award ledgers.

Selections use independent seeded draws across legal choices. Reels can hold any one reel or none after the first spin. Volley and gold use identical rail and formation choices for the same seed. The gold cup is picked independently. Results describe this neutral policy, not optimal play or human preferences.

| Route | Plays | Open | Bonus p10 / p50 / p90 | Mean setup | Mean bonus | Mean inputs | Beat 500 | Beat 750 | Best alone | Tied best |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Getaway volley | 120000 | 100.0% | 310 / 420 / 560 | 343.8 | 426.4 | 1.00 | 98.9% | 55.3% | 52.8% | 2.2% |
| The Vault Reels | 19756 | 16.5% | 0 / 200 / 620 | 347.6 | 260.8 | 3.22 | 58.7% | 23.8% | 15.3% | 0.8% |
| Dynamite | 25872 | 21.6% | 190 / 240 / 340 | 360.3 | 253.7 | 3.00 | 89.2% | 6.2% | 1.7% | 0.4% |
| Diamond Lock | 26644 | 22.2% | 130 / 250 / 360 | 336.4 | 249.8 | 5.71 | 77.1% | 5.7% | 2.0% | 0.4% |
| The Big Score | 74514 | 62.1% | 150 / 230 / 300 | 348.5 | 230.5 | 1.37 | 77.4% | 2.9% | 0.9% | 0.1% |
| The Motherlode | 60360 | 50.3% | 310 / 520 / 840 | 350.4 | 549.8 | 2.00 | 99.1% | 72.6% | 61.1% | 1.9% |
| Quiet Crack | 120000 | 100.0% | 210 / 310 / 430 | 343.8 | 318.7 | 4.00 | 93.0% | 19.5% | 10.0% | 1.6% |

Open measures eligibility across all setups. The two Getaway routes share one door. Inputs exclude the four setup drops and door selection. Beat rates include setup points. Best and tied best compare only with the routes available on the same setup.

Wheel counts in display order (+50, +100, +150, +200, 2×, 3×, Reels, Safes) were 9234, 9308, 9294, 9289, 9147, 9648, 9358, 9236. Both child stages ran to completion.

No route won every matchup. The original golden volley shared the Getaway deflector and could never trail an identical Getaway volley. It won outright in 85.2% of the matched comparisons where it was open. The golden board now has its own visible deflector position per layout, independent of player score and spin results. Where a high-score target favors a volatile outcome, compare medians with the upper tail. Unlock rates depend on board geometry, and repeated challenges can reward learning hidden tiles.
