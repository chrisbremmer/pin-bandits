import { motherlodeTags, type Mode } from './setup'
import { chain, freeSpins, lampsPerSpin, maxExtra, pays, strip } from './reels'
import { boom, detonator, fuseMin, hallCharges, hallTiles, tunnels } from './dynamite'
import { carats, fullBonus, lives, maxRespins, milestones, odds, sweepOdds, tools } from './diamond'
import { districts, escapePay, riskOf, startGap, styles } from './chase'
import { rings } from './wheel'
import { gildPay, goldenBalls } from './gild'
import { often, spin } from './odds'

export interface Help {
  /** How the door opens. */
  key: string
  /** One or two sentences. */
  text: string
  /** Pay table rows, label then value. */
  lines: [string, string][]
}

const either = (all: readonly number[]) => all.slice(0, -1).join(', ') + ' or ' + all.at(-1)
const cash = (tiles: readonly number[]) => either(tiles.filter((n) => n > detonator))
/** How many of a reel's places hold a symbol. Every stop is as likely as the next. */
const places = (symbol: string) => strip.split(symbol).length - 1
const chances = (risk: number) => (risk ? `1 in ${riskOf / risk} crash` : 'no risk')
const ring = (i: number) =>
  rings[i].map((w) => (w.child ? w.label : w.label + (w.key ? ' + key' : ''))).join(', ')

/** The three ways through the Getaway, at the share of its prices that it pays tonight. */
export function getaways(percent = 100): Record<'getaway' | 'quiet' | 'chase', Help> {
  const pay = (points: number) => String(Math.floor((points * percent) / 100))
  return {
    getaway: {
      key: 'Always open',
      text: 'Launch three balls at once, wide or tight. Each new symbol pays once per volley.',
      lines: [
        ['Symbol you already tagged', pay(50)],
        ['Any other symbol', pay(20)],
        ['Moon, star and bolt all hit', '+' + pay(100)],
      ],
    },
    quiet: {
      key: 'Always open, inside Getaway',
      text: 'Three single drops instead of a volley. Lock all three of one symbol.',
      lines: [
        ['Symbol you already tagged', pay(50)],
        ['Any other symbol', pay(20)],
        ['Three of one kind', '+' + pay(100)],
      ],
    },
    chase: {
      key: 'Always open, inside Getaway',
      text: `Outrun the police through three forks. A crash scores nothing and costs one car length, and at zero the chase ends. You keep all your loot. Crashes are drawn at the odds below, and nothing else decides them.`,
      lines: [
        ['Easy road', `${pay(styles.cruise.points)}, ${chances(styles.cruise.risk)}, fills your turbo`],
        ['Tight road', `${pay(styles.squeeze.points)}, ${chances(styles.squeeze.risk)}`],
        ['Stunt road', `${pay(styles.stunt.points)}, ${chances(styles.stunt.risk)}`],
        ['First district', `1 in ${districts.length} each. After that your road picks it`],
        ['Turbo', 'Next road cannot crash, +1 length'],
        ...districts.map((d): [string, string] => [
          d.name,
          `${{ cruise: 'Easy', squeeze: 'Tight', stunt: 'Stunt' }[d.likes]} roads +${pay(d.extra)}`,
        ]),
        ['Escape', `${pay(escapePay)} per car length left, from ${startGap}`],
      ],
    },
  }
}

/** Built from the live rule tables, so the guide cannot drift from the game. */
export const helpText: Record<Mode | 'quiet' | 'chase', Help> = {
  ...getaways(),
  reels: {
    key: '3 moons',
    text: `${freeSpins} free spins. Winning symbols clear and new ones fall for a bigger multiplier. After the first spin you may hold one reel exactly as it stands.`,
    lines: [
      ['3 / 4 / 5 in a row, from either end', pays.slice(3).join(' / ')],
      [
        'Moon / star / bolt / wild',
        ['M', 'S', 'B', 'W'].map(places).join(' / ') + ` in ${strip.length}, in every place`,
      ],
      ['A spin with no reel held pays', often(spin)],
      ['Cascade multipliers', chain.map((n) => '×' + n).join(' ')],
      ['Wild', 'Matches anything, doubles its run once'],
      ['Wild on the centre line', 'Fills its whole reel'],
      [`${lampsPerSpin} cascades`, `+1 free spin, up to ${maxExtra}`],
    ],
  },
  dynamite: {
    key: '3 bolts',
    text: `Blow ${hallCharges} safes to bring the wall down, then choose one of three rooms behind it. Every room is shuffled, so no safe is likelier than the next.`,
    lines: [
      ['Front hall safes', cash(hallTiles) + ', and one powder keg'],
      ['Powder keg', 'Also blows every safe beside it'],
      [tunnels[0].name, `Open ${tunnels[0].charges} of 6, each ${cash(tunnels[0].tiles)}`],
      [
        tunnels[1].name,
        `Open ${tunnels[1].charges} of 6. Five gems, ${cash(tunnels[1].tiles)}, and a detonator that pays ×${boom} on everything`,
      ],
      [
        tunnels[2].name,
        `One match burns ${fuseMin} to 6 safes, each number as likely. They hold ${cash(tunnels[2].tiles)}`,
      ],
    ],
  },
  diamond: {
    key: '3 stars',
    text: `Diamonds lock where they land and reset you to ${lives} respins. Pick an upgrade at the start, then at ${milestones[1]} and ${milestones[2]} diamonds.`,
    lines: [
      ['Each diamond', either(carats) + ', each as likely'],
      ['Chance per empty socket', `1 in ${odds}`],
      ['Collector diamond', `1 in ${sweepOdds}. Adds a copy of every other value`],
      ...tools.map((t): [string, string] => [t.name, t.text]),
      ['Full tray', `+${fullBonus[0]}, or +${fullBonus[1]} with Side Wings`],
      ['Longest game', `${maxRespins} respins`],
    ],
  },
  wheel: {
    key: 'One of each symbol',
    text: 'Every wedge pays. Land on a key to open the next ring inside. Wedges on a ring are equally likely.',
    lines: [
      ['Outer wheel', ring(0)],
      ['Brass ring', ring(1)],
      ['Ruby heart', ring(2)],
      [
        'Reels / Safes',
        `+${rings[0].find((w) => w.child)!.add}, then one spin or two safes, at the odds of their own rooms`,
      ],
      ['× wedges', 'Multiply everything the wheel has paid'],
    ],
  },
  motherlode: {
    key: `Any ${motherlodeTags} of the 9 symbols`,
    text: `Three acts. Spin with a solid gold centre reel, pour molten gold into one cup, then launch ${goldenBalls} golden balls.`,
    lines: [
      ['Act I', 'One spin on the Vault Reels. Gold matches anything and never clears'],
      ['Act II, cups 1 to 7', 'All of them pay. Each golden ball adds ' + gildPay.join(' / ')],
      ['Act III', `${goldenBalls} balls, Getaway rules, plus your golden cup`],
      ['Ball from a splitter', 'Pays its cup, but no gold'],
    ],
  },
}
