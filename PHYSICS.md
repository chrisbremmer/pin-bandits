# Testing the vault

Everything up to the browser section is the output of `node --import tsx scripts/physics.ts`. The same rules run as tests in `tests/boards.ts`.

Node v25.2.1 on arm64, Rapier 2D 0.21.0. A shot is a fresh world stepped at 120 Hz. It depends only on the venue (seed mod 5), deflector schedule (seed mod 6), step, chute, rail and nudge, so seeds 0 to 29 hold every shot the game can make.

## All shots

5,100 distinct shots were simulated twice and matched on every tick, contact, trigger and award. None was left unresolved. Counting the last split ball and the last eruption, flights took 0.82 / 3.10 / 5.05 / 6.61 simulated seconds at minimum, median, 95th percentile and maximum. The display runs 1.35× faster than that, apart from the nudge window. In 0 of them a ball rested for three quarters of a second and needed the cabinet shake.

## Venues

Setup shots, with and without a nudge. *Rail* and *nudge* give the share of otherwise identical drops whose cup, symbols or trick points change. Machine columns are events per drop; *chip* counts casino chips and broken scenery.

| Venue | Cups, left to right | Rail | Nudge | Balls | split | blast | chip | cannon | vortex | portal | Trick points p50 / p90 / max |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Midnight Bank | 177 108 145 50 125 96 201 | 53% | 88% | 1.25 | 0.25 | 0.68 | 2.77 | 0.00 | 0.00 | 0.00 | 20 / 90 / 170 |
| Neon Vegas | 146 115 158 65 158 121 114 | 67% | 94% | 1.22 | 0.22 | 0.00 | 1.96 | 0.00 | 0.00 | 0.00 | 15 / 65 / 175 |
| Pirate’s Cove | 263 66 109 131 109 61 191 | 60% | 92% | 1.29 | 0.29 | 0.00 | 0.00 | 0.23 | 0.34 | 0.00 | 10 / 100 / 125 |
| Area 51 | 164 201 143 110 136 146 154 | 58% | 95% | 1.46 | 0.46 | 0.00 | 0.00 | 0.00 | 0.00 | 0.47 | 10 / 100 / 120 |
| The Underworld | 104 128 48 186 82 162 173 | 48% | 83% | 1.23 | 0.23 | 1.02 | 1.53 | 0.00 | 0.00 | 0.00 | 10 / 80 / 170 |

## Setup boards

Every ordered set of four unnudged drops, 10,000 a board. *Symbols / cups* are reachable without a nudge. Door columns count the setups that open each one; Getaway is always open. *Repeat* is the best score from playing one chute and rail four times. *Best nudged* allows a nudge on each drop.

Across all boards the setup score is 280 / 370 / 440 / 510 / 630 at the 5th, 25th, 50th, 75th and 95th percentiles, with a mean of 445 and a maximum of 900.

The best shot to repeat changes with the board. Counts of boards by chute and rail (1 left, 1 right, 2 left …): 2 3 3 5 2 6 7 2 0 0.

| Seed | Venue | Symbols / cups | Reels | Dynamite | Diamond | Wheel | Motherlode | Score p10 / p50 / p90 | Best | Repeat | Best nudged |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | Midnight Bank | 9 / 7 | 2160 | 2720 | 4776 | 6861 | 2763 | 495 / 615 / 720 | 870 | 640 | 955 |
| 1 | Neon Vegas | 9 / 7 | 1616 | 740 | 1804 | 4224 | 356 | 305 / 415 / 555 | 760 | 605 | 800 |
| 2 | Pirate’s Cove | 9 / 7 | 1936 | 1144 | 5456 | 6120 | 1498 | 285 / 425 / 560 | 715 | 545 | 945 |
| 3 | Area 51 | 9 / 7 | 400 | 2304 | 1660 | 7278 | 554 | 270 / 380 / 500 | 680 | 480 | 730 |
| 4 | The Underworld | 9 / 7 | 3200 | 2832 | 2980 | 7012 | 2456 | 370 / 460 / 600 | 900 | 640 | 970 |
| 5 | Midnight Bank | 9 / 7 | 2760 | 2426 | 3152 | 7180 | 2168 | 375 / 490 / 610 | 800 | 590 | 860 |
| 6 | Neon Vegas | 9 / 7 | 992 | 380 | 846 | 4444 | 120 | 295 / 395 / 500 | 625 | 470 | 835 |
| 7 | Pirate’s Cove | 9 / 7 | 1092 | 4468 | 4776 | 6904 | 2766 | 280 / 435 / 595 | 785 | 575 | 890 |
| 8 | Area 51 | 9 / 7 | 400 | 656 | 1712 | 8196 | 666 | 320 / 430 / 550 | 700 | 530 | 700 |
| 9 | The Underworld | 9 / 7 | 4392 | 4346 | 396 | 5680 | 2224 | 340 / 425 / 530 | 690 | 520 | 760 |
| 10 | Midnight Bank | 9 / 7 | 3920 | 2484 | 3224 | 6600 | 2705 | 425 / 515 / 600 | 750 | 555 | 935 |
| 11 | Neon Vegas | 9 / 7 | 1737 | 1458 | 3488 | 5856 | 1195 | 330 / 410 / 515 | 695 | 500 | 895 |
| 12 | Pirate’s Cove | 9 / 7 | 2340 | 2480 | 4258 | 6798 | 2449 | 305 / 475 / 650 | 875 | 675 | 950 |
| 13 | Area 51 | 9 / 7 | 344 | 2064 | 4168 | 8299 | 2066 | 340 / 440 / 550 | 720 | 510 | 720 |
| 14 | The Underworld | 9 / 7 | 4020 | 2000 | 3203 | 7554 | 2861 | 390 / 480 / 590 | 780 | 500 | 890 |
| 15 | Midnight Bank | 9 / 7 | 4978 | 1584 | 2928 | 6224 | 1901 | 390 / 500 / 645 | 820 | 585 | 910 |
| 16 | Neon Vegas | 9 / 7 | 2176 | 560 | 3076 | 5414 | 775 | 245 / 365 / 490 | 670 | 445 | 765 |
| 17 | Pirate’s Cove | 9 / 7 | 400 | 1440 | 6251 | 7055 | 2108 | 270 / 380 / 495 | 660 | 480 | 835 |
| 18 | Area 51 | 9 / 7 | 2000 | 2000 | 2512 | 6656 | 980 | 300 / 400 / 520 | 710 | 510 | 730 |
| 19 | The Underworld | 9 / 7 | 1040 | 4354 | 4392 | 7518 | 2679 | 380 / 470 / 610 | 830 | 610 | 940 |
| 20 | Midnight Bank | 9 / 7 | 2228 | 2508 | 672 | 6276 | 1046 | 360 / 470 / 610 | 810 | 575 | 970 |
| 21 | Neon Vegas | 9 / 7 | 4752 | 1760 | 5464 | 5328 | 2426 | 310 / 415 / 525 | 705 | 470 | 745 |
| 22 | Pirate’s Cove | 9 / 7 | 2344 | 2704 | 2416 | 5756 | 1810 | 290 / 420 / 570 | 735 | 560 | 850 |
| 23 | Area 51 | 9 / 7 | 800 | 2424 | 2584 | 7700 | 1108 | 320 / 420 / 560 | 730 | 550 | 780 |
| 24 | The Underworld | 9 / 7 | 3600 | 1872 | 3536 | 6676 | 1864 | 400 / 490 / 630 | 870 | 670 | 970 |
| 25 | Midnight Bank | 9 / 7 | 2204 | 3600 | 1280 | 6256 | 1204 | 380 / 485 / 595 | 715 | 535 | 795 |
| 26 | Neon Vegas | 9 / 7 | 1266 | 1559 | 2224 | 5968 | 760 | 325 / 415 / 505 | 620 | 480 | 795 |
| 27 | Pirate’s Cove | 9 / 7 | 1552 | 176 | 6904 | 5659 | 1077 | 220 / 325 / 430 | 620 | 385 | 830 |
| 28 | Area 51 | 9 / 7 | 400 | 356 | 2032 | 7756 | 352 | 290 / 390 / 510 | 660 | 510 | 700 |
| 29 | The Underworld | 9 / 7 | 3696 | 4688 | 628 | 7692 | 2174 | 390 / 480 / 575 | 740 | 545 | 940 |

## Bonus rounds

Mean / best points on the sample tag pattern used by practice (five tags). Quiet Crack covers all 1,000 sequences, the Getaway volley its four launches, and the golden volley five balls with every rail and gilded cup.

| Seed | Venue | Quiet Crack | Getaway volley | Golden volley |
|---:|---|---:|---:|---:|
| 0 | Midnight Bank | 395 / 675 | 415 / 460 | 814 / 1120 |
| 1 | Neon Vegas | 377 / 740 | 439 / 545 | 759 / 995 |
| 2 | Pirate’s Cove | 360 / 550 | 465 / 535 | 896 / 1155 |
| 3 | Area 51 | 317 / 520 | 353 / 450 | 730 / 810 |
| 4 | The Underworld | 471 / 690 | 620 / 710 | 862 / 1150 |
| 5 | Midnight Bank | 399 / 505 | 325 / 390 | 880 / 1180 |
| 6 | Neon Vegas | 451 / 695 | 461 / 575 | 759 / 995 |
| 7 | Pirate’s Cove | 362 / 585 | 370 / 450 | 881 / 1110 |
| 8 | Area 51 | 267 / 540 | 253 / 300 | 730 / 810 |
| 9 | The Underworld | 397 / 590 | 380 / 420 | 862 / 1150 |
| 10 | Midnight Bank | 396 / 585 | 348 / 370 | 874 / 1140 |
| 11 | Neon Vegas | 426 / 670 | 575 / 640 | 740 / 965 |
| 12 | Pirate’s Cove | 390 / 565 | 410 / 520 | 881 / 1110 |
| 13 | Area 51 | 343 / 540 | 448 / 500 | 881 / 1390 |
| 14 | The Underworld | 400 / 550 | 445 / 510 | 862 / 1150 |
| 15 | Midnight Bank | 431 / 670 | 425 / 470 | 874 / 1140 |
| 16 | Neon Vegas | 360 / 575 | 491 / 575 | 911 / 1225 |
| 17 | Pirate’s Cove | 407 / 570 | 518 / 570 | 871 / 1290 |
| 18 | Area 51 | 322 / 580 | 343 / 410 | 881 / 1390 |
| 19 | The Underworld | 388 / 580 | 490 / 590 | 864 / 1290 |
| 20 | Midnight Bank | 385 / 605 | 405 / 490 | 874 / 1140 |
| 21 | Neon Vegas | 392 / 685 | 380 / 415 | 911 / 1225 |
| 22 | Pirate’s Cove | 377 / 500 | 395 / 525 | 896 / 1155 |
| 23 | Area 51 | 330 / 490 | 368 / 440 | 767 / 1070 |
| 24 | The Underworld | 436 / 660 | 395 / 470 | 864 / 1290 |
| 25 | Midnight Bank | 423 / 595 | 495 / 530 | 814 / 1120 |
| 26 | Neon Vegas | 410 / 795 | 508 / 650 | 911 / 1225 |
| 27 | Pirate’s Cove | 400 / 615 | 458 / 620 | 896 / 1155 |
| 28 | Area 51 | 240 / 380 | 288 / 390 | 730 / 810 |
| 29 | The Underworld | 477 / 710 | 595 / 670 | 890 / 1370 |

## Browser measurements

One golden volley per venue (five launched balls plus their split balls) on a 390×468 board at device pixel ratio 3, in headless Playwright browsers on the development Mac. Intervals are between animation callbacks from launch to the last cup. The longest interval is the launch itself, when the static layer is painted.

| Browser | Venue | Balls | Callback rate | 95th percentile interval | Longest |
|---|---|---:|---:|---:|---:|
| Chromium | Area 51 | 7 | 57.7 Hz | 16.8 ms | 133 ms |
| Chromium | The Underworld | 5 | 58.3 Hz | 16.7 ms | 133 ms |
| Chromium | Neon Vegas | 6 | 58.3 Hz | 16.7 ms | 117 ms |
| WebKit | Area 51 | 7 | 57.9 Hz | 18.0 ms | 136 ms |
| WebKit | The Underworld | 5 | 60.1 Hz | 17.0 ms | 18 ms |
| WebKit | Neon Vegas | 6 | 60.2 Hz | 17.0 ms | 25 ms |

A callback is not proof that the display presented the frame. No physical phone has been measured.
