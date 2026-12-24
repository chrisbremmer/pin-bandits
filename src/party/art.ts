import {
  createElement,
  Copy,
  Crown,
  Eye,
  LogOut,
  Play,
  RotateCcw,
  Share2,
  SkipForward,
  Users,
  X,
} from 'lucide'

const shapes = { Copy, Crown, Eye, LogOut, Play, RotateCcw, Share2, SkipForward, Users, X }
export const icon = (name: keyof typeof shapes) => {
  const svg = createElement(shapes[name])
  svg.setAttribute('aria-hidden', 'true')
  return svg.outerHTML
}

// Five inked stamps for reactions: heavy outline, flat colour, a halftone bite.
const ink = '#1c0c07'
const coon = (eyes: string, mouth: string) => `
  <path d="M13 27 10 8q12 1 18 10M59 27 62 8q-12 1-18 10" fill="#6f6860"/>
  <path d="M15 19l-1-6q5 1 8 5M57 19l1-6q-5 1-8 5" fill="#f3b98c" stroke-width="2"/>
  <path d="M36 14c15 0 26 9 26 24 0 8 4 9 4 12-6 0-9 5-14 8-5 5-10 7-16 7s-11-2-16-7c-5-3-8-8-14-8 0-3 4-4 4-12 0-15 11-24 26-24Z" fill="#8d867c"/>
  <path d="M36 25c9-5 20-2 24 8-1 8-8 14-17 13l-7-4-7 4c-9 1-16-5-17-13 4-10 15-13 24-8Z" fill="#fff1cd" stroke-width="2"/>
  <path d="M36 29c8-4 17-2 21 6-3 7-10 10-16 8l-5-4-5 4c-6 2-13-1-16-8 4-8 13-10 21-6Z" fill="#33251f" stroke="none"/>
  ${eyes}
  <path d="M22 47q14-9 28 0-1 15-14 16-13-1-14-16Z" fill="#fff1cd" stroke-width="2"/>
  ${mouth}
  <path d="M31 44q5-3 10 0-1 6-5 6t-5-6Z" fill="${ink}" stroke="none"/>`
const stamps = [
  // A white cartoon glove, thumb up.
  `<path d="M5 41h15v24H5Z" fill="#d2371c"/><path d="M10 47v12" stroke="#ffcf7d"/>
   <path d="M20 42c7-3 11-10 12-19 1-9 2-14 7-14 7 0 8 9 5 20h14c8 0 9 9 3 10 7 1 6 10 0 10 5 2 3 10-2 10 3 3 1 8-5 8H38c-8 0-11-3-18-4Z" fill="#fff6dc"/>
   <path d="M47 39h14M47 49h13M45 59h13" stroke-width="2.6"/>`,
  // A round bomb with a lit fuse.
  `<path d="M40 22q3-13 13-11" fill="none" stroke-width="7"/><path d="M40 22q3-13 13-11" fill="none" stroke="#f0c179" stroke-width="2.6"/>
   <path d="M57 1l2 7 7-3-3 7 7 3-7 3 3 7-8-3-3 6-2-7-6-1 5-5-4-6 7 0Z" fill="#ffd23f" stroke-width="2.6"/>
   <path d="M31 22l12-4 5 10-13 5Z" fill="#d59142"/>
   <circle cx="31" cy="46" r="22" fill="#1d3a4a"/><path d="M15 44q2-13 14-15" stroke="#d9f3ee" stroke-width="4.5" fill="none"/>
   <path d="M23 47l6-4 1 7 7-6-1 8 7-1-5 5" stroke="#ffcf7d" stroke-width="2.6" fill="none"/>`,
  // A bulging loot bag.
  `<path d="M24 18 17 7q8 3 11 0 8 4 13 0 5 3 13-1l-7 13Z" fill="#e9bf7b"/>
   <path d="M24 20c-14 9-20 22-17 34 2 10 14 13 29 13s27-3 29-13c3-12-4-26-18-34Z" fill="#e0a24c"/>
   <path d="M22 17h27v6H22Z" fill="#b8301a"/><path d="M14 45q1-9 8-15" stroke="#fff1cd" fill="none"/>
   <path d="M37 31l4 9 10 1-8 7 3 10-9-6-9 6 3-10-8-7 10-1Z" fill="#fff1cd" stroke-width="2.6"/>`,
  // Laughing until it cries.
  coon(
    '<path d="M18 37q5-7 10 0M44 37q5-7 10 0" stroke="#fff6dc" stroke-width="3.2" fill="none"/>',
    '<path d="M25 51q11 4 22 0-2 13-11 13T25 51Z" fill="#8c1410" stroke-width="2.4"/><path d="M30 60q6-5 12 0-3 4-6 4t-6-4Z" fill="#f06a4a" stroke="none"/><path d="M12 38q-8 8-4 12 6 1 6-10ZM60 38q8 8 4 12-6 1-6-10Z" fill="#7fe3ef" stroke-width="2"/>',
  ),
  // Caught in the searchlight.
  coon(
    '<circle cx="24" cy="35" r="8" fill="#fff6dc" stroke-width="2.4"/><circle cx="48" cy="35" r="8" fill="#fff6dc" stroke-width="2.4"/><circle cx="25" cy="36" r="2.6" fill="#1c0c07" stroke="none"/><circle cx="47" cy="36" r="2.6" fill="#1c0c07" stroke="none"/>',
    '<path d="M29 56q3-4 7 0 4 4 7 0" stroke-width="2.8" fill="none"/><path d="M63 10q8 11 1 14-8 0-1-14Z" fill="#7fe3ef" stroke-width="2.2"/>',
  ),
]
export const reactions = ['Nice', 'Boom', 'Loot', 'Ha', 'Yikes']
let serial = 0
export function stamp(index: number) {
  const id = 'pp-dots-' + serial++
  return `<svg class="pp-stamp" viewBox="0 0 72 72" aria-hidden="true"><defs><pattern id="${id}" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(32)"><circle cx="2" cy="2" r=".95" fill="${ink}"/></pattern><clipPath id="${id}-c"><path d="M36 40h36v32H0V60Z"/></clipPath></defs>
  <g fill="none" stroke="${ink}" stroke-width="3.4" stroke-linejoin="round" stroke-linecap="round">${stamps[index]}</g>
  <circle cx="38" cy="48" r="19" fill="url(#${id})" opacity=".22" clip-path="url(#${id}-c)"/></svg>`
}
export const medal = (place: number) =>
  `<svg class="pp-medal" viewBox="0 0 48 48" aria-hidden="true"><g stroke="${ink}" stroke-width="2.6" stroke-linejoin="round"><path d="M13 3h9l5 16-9 4ZM35 3h-9l-5 16 9 4Z" fill="#c4321a"/><path d="M24 15l4 3 5-1 2 5 4 3-1 5 1 5-5 2-3 4h-5l-5 3-4-4-5-1-1-5-3-4 2-5 0-5 5-2 3-3Z" fill="${['#ffc93f', '#d6dee0', '#dc8a4b'][place - 1] ?? '#a9967a'}"/></g><text x="24" y="37" text-anchor="middle" font-family="Rye" font-size="17" fill="${ink}">${place}</text></svg>`
