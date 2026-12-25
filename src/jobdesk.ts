// The Job's desk: its cards, its storage and the frame it hands the cabinet.
// src/job.ts decides everything about a job. This file prints it, writes it
// down after every input and puts one vault at a time on the table. Nothing
// here stakes, pays or records a chip.
import './job.css'
import { button, icon } from './panels'
import { burst } from './flair'
import { venues } from './tricks'
import { gadget, gadgets, markPay } from './games/kit'
import type { Game } from './rules'
import type { Cabinet, Frame } from './frame'
import * as job from './job'
import { reader } from '../worker/shots'
import table from '../worker/shots.json'

/** What the desk needs of the game around it. */
export interface Host extends Cabinet {
  /** Put a card in front of the player. */
  show(html: string): void
  close(): void
  /** The frame on the table, if there is one. */
  framed(): Frame | undefined
}
type Card = 'tiers' | 'wire' | 'sheet' | 'vault' | 'result' | 'offer' | 'paper'
interface Desk {
  /** The job in hand, and the card it was left on. */
  sheet?: job.Sheet
  card: Card
  /** The job in hand is told as chapter one: none had been cleared when it opened. */
  story: boolean
  /** Jobs cleared on each tier. */
  cleared: number[]
  /** What each gadget on offer would have paid on the vault just cracked. */
  would: Record<string, number>
}
const store = 'pb-job'
const closed = {
  stake: 'Finish your heist first. Your buy-in is on the table.',
  party: 'Finish the party round first. The table is waiting on you.',
}
// Dealing a vault reads 120 shots. The table has all of them worked out.
const cased = reader(table.shots)
const n = (x: number) => x.toLocaleString('en-US')
const place = (venue: number) => venues[venue].name
const still = () => !!document.querySelector('#app.still')
const chime = (cue: string) => document.dispatchEvent(new CustomEvent('pb-sound', { detail: cue }))

// ─────────────── the story, lightly

/** Dot's line for each location, typed on the sheet of the first job. */
const lines = [
  'You hung that door yourself, the winter Grubb docked the heating.',
  'The casino vault. Grubb billed it twice and paid the shift half.',
  'The cove vault. Six weeks of salt air and not one pay packet.',
  'The Army’s vault. Nobody was to speak of it, so nobody was paid for it.',
  'The deep vault. Dug by lamplight, and the lamps came out of our wages.',
]
const notes = [
  'Same doors, another night.',
  'Grubb changed the locks. He did not change the locksmiths.',
  'Wipe your feet. We built those floors.',
]
const headlines = [
  'Every door on the list, opened',
  'Night shift calls again',
  'Five doors opened by those who hung them',
]

export function jobDesk(host: Host) {
  let desk: Desk | undefined
  let current: Frame | undefined
  /** A vault has just been cracked, and its receipt is still to be counted up. */
  let counting = false

  function load(): Desk {
    const fresh: Desk = { card: 'tiers', story: true, cleared: job.tiers.map(() => 0), would: {} }
    try {
      const saved = JSON.parse(localStorage.getItem(store) ?? 'null')
      if (!saved) return fresh
      const sheet = job.restore(saved.sheet, cased)
      const cleared = job.tiers.map((_, i) => Math.max(0, Math.floor(Number(saved.cleared?.[i]) || 0)))
      // A card only stands if the job is in a state that shows it.
      const cards: Card[] = !sheet
        ? []
        : sheet.state === 'vault'
          ? ['sheet', 'wire', 'vault', ...(sheet.log.length ? (['result'] as const) : [])]
          : sheet.state === 'offer'
            ? ['result', 'offer']
            : sheet.state === 'done'
              ? ['result', 'paper']
              : ['result']
      const would = Object.fromEntries(
        Object.entries(Object(saved.would)).filter(([id, pay]) => gadget(id) && Number.isInteger(pay)),
      ) as Record<string, number>
      return {
        sheet,
        card: cards.includes(saved.card) ? saved.card : (cards[0] ?? 'tiers'),
        story: !!saved.story,
        cleared,
        would,
      }
    } catch {
      return fresh
    }
  }
  function save() {
    try {
      localStorage.setItem(store, JSON.stringify(desk))
    } catch {
      /* private mode: the job lasts as long as the page */
    }
  }
  /** The address names the job while it is in front, so a refresh comes back to it. */
  function address(hash: string) {
    try {
      history.replaceState(null, '', location.pathname + location.search + hash)
    } catch {
      /* local documents may restrict URL updates */
    }
  }
  // Another tab has moved the job on. What it wrote is the job.
  addEventListener('storage', (e) => {
    if (e.key === store) desk = load()
  })
  const mine = () => !!current && host.framed() === current
  const back = () => button('job:home', 'Back to the game', 'minor')

  // ─────────────── the vault on the table

  function frame(): Frame {
    const sheet = desk!.sheet!
    const v = job.vault(sheet, cased)
    // The alarms as they stood when this heist was dealt: a last ball still in
    // the air must not ring the next one before it lands.
    const rung = sheet.alarms
    const reached = (g: Game) => g.setup + g.bonus >= v.target
    // The plate is printed several times over for one input. The line is crossed once.
    let printed = sheet.actions.length
    return (current = {
      seed: v.seed,
      twist: v.twist,
      label: 'Target ' + n(v.target),
      actions: sheet.actions,
      results() {
        if (counting) requestAnimationFrame(reckon)
        counting = false
        return desk!.sheet?.log.length ? result() : tiersCard()
      },
      on: {},
      plate(g) {
        const last = g.events.filter((e) => e.action === g.actions.length - 1)
        const crossed =
          g.actions.length > printed &&
          reached(g) &&
          g.setup + g.bonus - last.reduce((sum, e) => sum + e.points, 0) < v.target
        printed = Math.max(printed, g.actions.length)
        if (crossed) chime('stop')
        return plate(v, g, rung, crossed)
      },
      door: (g) =>
        `<div class="jobdoor">${climb(g.setup, v.target)}<p>${reached(g) ? 'Target reached. The bonus is extra.' : `${n(v.target - g.setup)} more cracks this vault.`}</p></div>`,
      missed: (g) => !reached(g),
      moved(g) {
        const before = desk!.sheet
        // A finished heist settles its vault the first time it is told, as
        // its last ball is launched. The telling once that ball has landed is
        // of a vault already closed.
        if (!before || before.state !== 'vault' || g.seed !== job.vault(before, cased).seed) return
        const after = (desk!.sheet = job.settle(before, g, cased))
        if (after.log.length > before.log.length) {
          desk!.card = 'result'
          counting = job.cracked(after.log.at(-1)!)
          if (after.state === 'done') desk!.cleared[after.tier]++
          desk!.would =
            after.state === 'offer'
              ? Object.fromEntries(job.offer(after).map((id) => [id, job.wouldPay(v, g.actions, id)]))
              : {}
        }
        save()
      },
    })
  }
  function enter() {
    desk!.card = 'vault'
    save()
    address('#job')
    host.play(frame())
  }
  /** The vault of the job is on the table, mid-heist, behind a card. */
  const open = () => mine() && current!.seed === job.vault(desk!.sheet!, cased).seed

  /** The line the score climbs towards. The bar runs a quarter past the target. */
  const width = (score: number, target: number) => Math.min(100, (80 * score) / target) + '%'
  const climb = (score: number, target: number, crossed = false) =>
    `<span class="climb${score >= target ? ' over' : ''}${crossed ? ' flash' : ''}"><u style="width:${width(score, target)}"></u><strong>${n(score)} / ${n(target)}</strong></span>`
  /** The brass plate over a job vault: which stop, its contract, the kit and
   * the target. Tapping it opens the job sheet. */
  function plate(v: job.Vault, g: Game, rung: number, crossed: boolean) {
    const score = g.setup + g.bonus,
      last = v.stop === job.stops - 1
    // The drop just settled: what the kit added, and which gadgets added it.
    const drop = ['setup', 'doors'].includes(g.phase)
      ? g.events.filter((e) => e.action === g.actions.length - 1)
      : []
    const paid = (name: string) => drop.reduce((sum, e) => sum + (e.label === name ? e.points : 0), 0)
    const names = v.twist.kit?.map((id) => gadget(id)!.name) ?? []
    const added = names.reduce((sum, name) => sum + paid(name), 0)
    const kit =
      (added ? `<mark>+${added}</mark> ` : '') +
      names.map((name) => (paid(name) ? `<em>${name}</em>` : name)).join(' · ')
    const rule = v.contract
      ? `<span><em>${v.contract.name}</em>. ${v.contract.blurb}</span>`
      : kit
        ? ''
        : `<span>Ringed symbol +${markPay.symbol}. Framed cup +${markPay.cup}.</span>`
    return `<button type="button" class="twist jobplate${v.contract && kit ? ' tall' : ''}${last ? ' last' : ''}" data-cmd="job" aria-label="Vault ${v.stop + 1} of ${job.stops}. ${n(score)} of ${n(v.target)} points. Open the job sheet">
    <b>${last ? 'The last vault' : `Vault ${v.stop + 1} of ${job.stops}`}</b><i>Alarms ${rung} / ${job.alarms}</i>${rule}${kit ? `<span class="kitline">${kit}</span>` : ''}
    ${climb(score, v.target, crossed)}</button>`
  }

  // ─────────────── cards

  const stamp = (tier: number) =>
    `<span class="stamp s${tier}"><b>${job.tiers[tier].stamp}</b><small>${job.tiers[tier].name}</small></span>`

  function tiersCard() {
    const d = desk!
    return `<h2>The Job</h2>
    <p>Five vaults in a row, one at each location. Reach a vault’s target and it is cracked: pick a gadget and move on. Miss it and an alarm trips. The third alarm ends the job.</p>
    <div class="tiers">${job.tiers
      .map((t, i) =>
        button(
          'job:tier:' + i,
          `<b>${t.name}</b><small>${t.blurb}</small><small class="nums">First vault near ${n(t.targets[0])}, last near ${n(t.targets[job.stops - 1])}</small>${d.cleared[i] ? `<span class="stamp s${i}" aria-label="Cleared ${d.cleared[i]} times"><b>${t.stamp}</b><small>×${d.cleared[i]}</small></span>` : icon('Play')}`,
          'tier',
        ),
      )
      .join('')}</div>
    <p class="fine">Each location and contract moves its vault’s target. The job sheet prints all five before the first drop.</p>
    <p class="fine">No chips in, no chips out, no clock. A job waits as long as you like and a new one is always free.</p>${back()}`
  }

  /** The telegram before the first vault. Its tip is worked out from the
   * rules, so it is true: no first drop on that board pays more. */
  function wireCard() {
    const d = desk!,
      v = job.vault(d.sheet!, cased),
      best = job.tip(v)
    const shot = `CHUTE ${best.lane + 1} RAIL ${best.rail < 0 ? 'LEFT' : 'RIGHT'} ${best.nudge ? 'NUDGE ' + (best.nudge < 0 ? 'LEFT' : 'RIGHT') : 'NO NUDGE'}`
    const story = d.story
      ? 'GRUBB SHUT THE WORKS AND KEPT OUR WAGES STOP WE BUILT HIS FIVE VAULTS STOP TONIGHT WE COLLECT WHAT IS OWED AND NOT A CENT MORE STOP'
      : 'FIVE MORE DOORS ON THE LIST STOP SAME TERMS STOP WHAT IS OWED AND NOT A CENT MORE STOP'
    return `<div class="paper wire"><header><h2>Telegram</h2><small>Harbour &amp; Central Telegraph · night letter${d.story ? '<br>Back Pay, chapter one' : ''}</small></header>
    <p class="to">To the night shift</p>
    <p class="strip">${story}</p>
    <p class="strip tip">FIRST CALL ${place(v.venue).toUpperCase().replace('’', '')} STOP ${shot} PAYS ${best.points} ON THE FIRST DROP STOP NO FIRST DROP THERE PAYS MORE STOP</p>
    <p class="strip">DOT AT THE NIGHT DESK</p></div>
    ${button('job:next', 'To work', 'red')}`
  }

  const kitList = (kit: string[]) =>
    kit
      .map((id) => gadget(id)!)
      .map((g) => `<p class="tool"><b>${g.name}</b>. ${g.text}</p>`)
      .join('')

  function sheetCard() {
    const d = desk!,
      s = d.sheet!,
      plan = job.tour(s.seed, s.tier),
      live = s.state === 'vault',
      at = plan[s.stop],
      mid = live && s.actions.length > 0
    const rows = plan.map((to, i) => {
      const done = s.log.find((e) => e.stop === i && job.cracked(e))
      const rang = s.log.filter((e) => e.stop === i && !job.cracked(e)).length
      const now = live && i === s.stop
      return `<li class="${done ? 'done' : now ? 'now' : ''}"><b>${i + 1}</b><span>${place(to.venue)}</span><em>${n(to.target)}</em><strong>${done ? n(done.score) : now ? '☞' : ''}</strong>${to.contract ? `<small><i>${to.contract.name}</i>. ${to.contract.blurb}</small>` : ''}${rang ? `<small class="rang">Alarms here: ${rang}</small>` : ''}</li>`
    })
    const which = s.stop === job.stops - 1 ? 'the last vault' : 'vault ' + (s.stop + 1)
    const next = mid
      ? 'Back to ' + which
      : (s.attempt ? `Deal ${which} again` : 'Open ' + which) + ' · ' + place(at.venue)
    const note = d.story ? lines[at.venue] : notes[(s.seed + s.stop) % notes.length]
    return `<div class="paper docket"><header><small>Grubb &amp; Sons Vault Works · night shift</small><h2>Job sheet</h2><small>${job.tiers[s.tier].name}${d.story ? ' · Back Pay, chapter one' : ''}</small></header>
    ${live && !mid ? `<p class="note">“${note}” <i>Dot</i></p>` : ''}
    <ol class="stops"><li class="head"><b></b><span>Vault</span><em>Target</em><strong>Scored</strong></li>${rows.join('')}</ol>
    <p class="bells" aria-label="${s.alarms} of ${job.alarms} alarms">Alarms ${Array.from({ length: job.alarms }, (_, i) => `<i class="${i < s.alarms ? 'on' : ''}"></i>`).join('')} <span>${s.alarms} of ${job.alarms}. The third ends the job.</span></p>
    <h3>Kit</h3>${kitList(s.kit) || '<p class="none">Empty. Each cracked vault adds one gadget, up to four.</p>'}
    <p class="sum">Taken so far <strong>${n(job.take(s))}</strong></p></div>
    ${live ? button('job:next', next, 'red') : ''}${
      live
        ? `<details class="quit"><summary>Give up this job</summary><p>It cannot be picked up again. A new job is free.</p>${button('job:new', 'Give it up', 'minor')}</details>`
        : ''
    }${back()}`
  }

  function offerCard() {
    const d = desk!,
      s = d.sheet!,
      next = job.tour(s.seed, s.tier)[s.stop + 1],
      rest = gadgets.length - s.kit.length
    return `<h2>Pick a gadget</h2>
    <p>One joins your kit for the rest of the job. These are ${job.offered} of the ${rest} you do not hold, each as likely to turn up as any other.</p>
    <div class="gadgets">${job
      .offer(s)
      .map((id) => gadget(id)!)
      .map((g) =>
        button(
          'job:take:' + g.id,
          `<b>${g.name}</b><span>${g.text}</span>${g.id in d.would ? `<small>On the vault you just cracked: +${n(d.would[g.id])}</small>` : ''}`,
          'gadget',
        ),
      )
      .join('')}</div>
    <p class="ahead">${s.stop + 2 === job.stops ? 'The last vault' : 'Next'}: <b>${place(next.venue)}</b>, target ${n(next.target)}.${next.contract ? ` Contract: <em>${next.contract.name}</em>. ${next.contract.blurb}` : ' No contract.'}</p>
    ${s.kit.length ? `<h3>In your kit</h3>${kitList(s.kit)}` : ''}`
  }

  /** The last heist of the job, stated plainly: the score, the target and the gap. */
  function result() {
    const s = desk!.sheet!,
      e = s.log.at(-1)!,
      at = job.tour(s.seed, s.tier)[e.stop],
      gap = Math.abs(e.score - e.target)
    const where = `Vault ${e.stop + 1} of ${job.stops} · ${place(at.venue)}`
    const sum = (labels: string[]) =>
      e.lines.reduce((x, [label, points]) => x + (labels.includes(label) ? points : 0), 0)
    const marks = sum(['Marked symbol', 'Marked cup']),
      kit = sum(gadgets.map((g) => g.name))
    const part = (name: string, points: number) =>
      `<span data-n="${points}">${name} <b>${n(points)}</b></span>`
    const split = `<p class="split">${part('Board', e.score - marks - kit)}${part('Marks', marks)}${part('Kit', kit)}</p>`
    const ledger = `<details><summary>Score breakdown</summary>${e.lines.map(([label, points]) => `<div class="line">${label}<strong>+${n(points)}</strong></div>`).join('')}</details>`
    const bar = climb(e.score, e.target)
    if (job.cracked(e))
      return `<div class="cracked"><h2>${s.state === 'done' ? 'The last door is open' : 'Vault cracked'}</h2><p class="where">${where}</p><div class="total"><span>${n(e.score)}</span> <small>PTS</small></div>${bar}
      <p class="gap">Target ${n(e.target)}. Cleared by ${n(gap)}.</p>${split}</div>
      <div class="actions">${button('job:next', s.state === 'done' ? 'Read the morning paper' : 'Pick a gadget', 'red')}</div>${ledger}`
    const short = `${n(e.score)} scored, ${n(e.target)} needed, ${n(gap)} short.`
    if (s.state === 'off') {
      const got = s.log.filter(job.cracked).length
      return `<h2>The job is off</h2><p class="where">${where}</p>${bar}
      <p>Third alarm. ${short}</p>${split}
      <p>${got ? `You cracked ${got} of ${job.stops} vaults for ${n(job.take(s))} points.` : 'No vault was cracked this time.'} Nothing was staked and nothing is owed.</p>
      <div class="actions">${button('job:new', 'New job', 'red')}</div><p class="fine">A new job is always free.</p>${back()}${ledger}`
    }
    return `<h2>Alarm</h2><p class="where">${where}</p>${bar}
    <p>${short}</p>${split}
    <p>Alarm ${s.alarms} of ${job.alarms}. The vault is dealt again: a new board, the same target, the same kit.</p>
    <div class="actions">${button('job:next', 'Deal it again', 'red')}</div>
    <div class="actions">${button('job:sheet', 'Job sheet')}</div>${ledger}`
  }

  /** Where the middle of an element falls on its host, from 0 to 1 each way. */
  function spot(el: Element, host: Element, across = 0.5): [number, number] {
    const a = el.getBoundingClientRect(),
      b = host.getBoundingClientRect()
    return [(a.left + a.width * across - b.left) / b.width, (a.top + a.height / 2 - b.top) / b.height]
  }
  /** The receipt of a vault just cracked, added up once across its target
   * line: the board, the marks, then the kit. A tap shows it whole. A miss
   * has no such moment. */
  function reckon() {
    const card = document.querySelector<HTMLElement>('dialog .cracked'),
      e = desk?.sheet?.log.at(-1)
    if (!card || !e || still()) return
    const total = card.querySelector<HTMLElement>('.total span')!,
      bar = card.querySelector<HTMLElement>('.climb')!,
      parts = [...card.querySelectorAll<HTMLElement>('.split span')],
      legs = parts.map((el) => ({ el, points: Number(el.dataset.n) })).filter((leg) => leg.points),
      final = desk!.sheet!.state === 'done'
    let raf = 0
    const at = (score: number) => {
      total.textContent = n(score)
      bar.querySelector('u')!.style.width = width(score, e.target)
      bar.querySelector('strong')!.textContent = `${n(score)} / ${n(e.target)}`
      if (score < e.target || bar.classList.contains('over')) return
      bar.classList.add('over', 'flash')
      chime(final ? 'win' : 'lock')
      burst(card, ...spot(bar, card, 0.8), 'coins', { count: final ? 30 : 14, power: final ? 1.2 : 0.8 })
    }
    const dialog = card.closest('dialog')!
    const done = () => {
      dialog.removeEventListener('pointerdown', done)
      cancelAnimationFrame(raf)
      card.classList.remove('counting')
      at(e.score)
    }
    const began = performance.now() + 350
    const step = (now: number) => {
      if (!card.isConnected) return
      const t = Math.max(0, now - began) / 520,
        leg = Math.floor(t)
      if (leg >= legs.length) return done()
      if (t) legs[leg].el.classList.add('in')
      const behind = legs.slice(0, leg).reduce((sum, x) => sum + x.points, 0)
      at(Math.round(behind + legs[leg].points * (1 - (1 - (t - leg)) ** 3)))
      raf = requestAnimationFrame(step)
    }
    card.classList.add('counting')
    bar.classList.remove('over')
    at(0)
    raf = requestAnimationFrame(step)
    dialog.addEventListener('pointerdown', done)
  }

  /** The front page a cleared job ends on. Every figure on it is from the job's own record. */
  function paperCard() {
    const d = desk!,
      s = d.sheet!,
      plan = job.tour(s.seed, s.tier),
      wins = s.log.filter(job.cracked)
    const top = wins.reduce((a, b) => (b.score > a.score ? b : a))
    const head = d.story ? 'Night shift collects its back pay' : headlines[s.seed % headlines.length]
    let sum = 0
    const rows = wins.map((e) => {
      sum += e.score
      const rang = s.log.filter((m) => m.stop === e.stop && !job.cracked(m)).length
      return `<li data-sum="${sum}"><span>${place(plan[e.stop].venue)}${rang ? ` <small>after ${rang} alarm${rang > 1 ? 's' : ''}</small>` : ''}</span><em>${n(e.target)}</em><strong>${n(e.score)}</strong></li>`
    })
    const edition = d.cleared.reduce((a, b) => a + b, 0)
    return `<div class="paper press"><header><b>The Daily Tumbler</b><small><span>Night extra</span><span>No. ${edition}</span><span>Two cents</span></small></header>
    <h2>${head}</h2>
    <div class="lede"><figure><img src="/lookout.webp" alt=""><figcaption>One of the night shift, listening at a door.</figcaption></figure>
    <p class="deck">“Took what was owed and not a cent more,” reads the note on the Works gate. Mr. Grubb could not be reached.</p></div>
    <div class="swag"><small>The take</small><b data-take="${sum}">${n(sum)}</b></div>
    <ol class="haul"><li class="head"><span>Vault</span><em>Needed</em><strong>Taken</strong></li>${rows.join('')}</ol>
    <p class="facts">Alarms heard: ${s.alarms} of ${job.alarms}. Best vault: ${n(top.score)} at ${place(plan[top.stop].venue)}. Carried: ${s.kit.map((id) => gadget(id)!.name).join(', ')}.</p>
    ${stamp(s.tier)}</div>
    <div class="actions">${button('job:new', 'New job', 'red')}${button('job:home', 'Back to the game')}</div>`
  }
  /** Counts the take up, one vault at a time. A tap, or reduced motion, shows it whole. */
  function tally() {
    const page = document.querySelector<HTMLElement>('dialog .press')
    const take = page?.querySelector<HTMLElement>('[data-take]')
    if (!page || !take || still()) return
    const rows = [...page.querySelectorAll<HTMLElement>('.haul li[data-sum]')]
    const timers: number[] = []
    const done = () => {
      page.removeEventListener('pointerdown', done)
      timers.forEach(clearTimeout)
      page.classList.remove('counting')
      rows.forEach((row) => row.classList.add('in'))
      take.textContent = n(Number(take.dataset.take))
      // The stamp lands last, and on a short screen it lands below the fold.
      const seal = page.querySelector('.stamp')!
      seal.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      chime('fanfare')
      burst(page, ...spot(seal, page), 'tickets', { count: 28, power: 1.4 })
    }
    page.classList.add('counting')
    take.textContent = '0'
    rows.forEach((row, i) =>
      timers.push(
        window.setTimeout(
          () => {
            row.classList.add('in')
            take.textContent = n(Number(row.dataset.sum))
            chime('cup')
          },
          500 + i * 520,
        ),
      ),
    )
    timers.push(window.setTimeout(done, 900 + rows.length * 520))
    page.addEventListener('pointerdown', done)
  }

  function show() {
    const d = desk!
    address('#job')
    if (d.card === 'paper') {
      host.show(paperCard())
      return tally()
    }
    host.show(
      d.card === 'tiers'
        ? tiersCard()
        : d.card === 'wire'
          ? wireCard()
          : d.card === 'offer'
            ? offerCard()
            : d.card === 'result'
              ? result()
              : sheetCard(),
    )
  }
  function turn(card: Card) {
    desk!.card = card
    save()
    show()
  }

  /** One command from a button, the Lab or the address bar. `why` is set
   * while chips are on the table or a party round is running. */
  return function go(verb = '', arg = '', why: keyof typeof closed | '' = '') {
    desk ??= load()
    if (why)
      return host.show(`<h2>The Job</h2><p>${closed[why]}</p>${button('close', 'Back to the heist', 'red')}`)
    const d = desk,
      s = d.sheet
    switch (verb) {
      case 'resume':
        // After a refresh: back to the vault, or the card, exactly as it was left.
        return d.card === 'vault' && s?.state === 'vault' ? enter() : show()
      case 'tier':
        if (s || !job.tiers[Number(arg)]) return show()
        d.sheet = job.open(crypto.getRandomValues(new Uint32Array(1))[0], Number(arg))
        d.story = d.cleared.every((count) => !count)
        d.would = {}
        return turn('wire')
      case 'next':
        if (!s) return show()
        if (s.state === 'offer') return turn('offer')
        if (s.state === 'done') return turn('paper')
        if (s.state !== 'vault') return show()
        if (d.card === 'wire') return turn('sheet')
        // The heist is already on the table behind this card: step back to it.
        return open() ? host.close() : enter()
      case 'take':
        if (s?.state !== 'offer' || !job.offer(s).includes(arg)) return show()
        d.sheet = job.pick(s, arg)
        return turn('sheet')
      case 'sheet':
        return s ? host.show(sheetCard()) : show()
      case 'new':
        d.sheet = undefined
        d.card = 'tiers'
        save()
        // A vault of the job just dropped leaves the table with it.
        if (mine()) host.home()
        return show()
      case 'home':
        address('')
        return mine() ? host.home() : host.close()
      default:
        // Opened from the Lab or the plate: the sheet, wherever the job stands.
        return s && d.card === 'vault' ? host.show(sheetCard()) : show()
    }
  }
}
