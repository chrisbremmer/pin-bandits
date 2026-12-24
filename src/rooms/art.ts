// Palette shared by the embossed token art, locks and prize wheel.
const gradient = (name: string, colors: string[]) =>
  `<linearGradient id="pb-${name}" x1="20%" y1="0%" x2="70%" y2="100%">${colors
    .map((color, i) => `<stop offset="${i / (colors.length - 1)}" stop-color="${color}"/>`)
    .join('')}</linearGradient>`

export function palette() {
  return `<svg width="0" height="0" aria-hidden="true" style="position:absolute">
  <defs>
    ${gradient('brass', ['#ac5313', '#ffe6a2', '#fffacf', '#ffc75a', '#a45314', '#75300f', '#ffb740', '#ffeda5', '#9a4615'])}
    ${gradient('star-shade', ['#fff6c3', '#ffc33d', '#f19815', '#b14a00'])}
    ${gradient('bolt-shade', ['#ffb450', '#ff4e22', '#e62319', '#8f0b15'])}
    ${gradient('moon-shade', ['#dafff8', '#6cead1', '#11bc9b', '#007468'])}
    ${gradient('ice', ['#eefaff', '#8ef7ff', '#418cf6', '#14208d'])}
    ${gradient('gold', ['#fff8cf', '#ffd64a', '#f7a417', '#b45a06', '#ffcf4d'])}
    ${gradient('ruby', ['#ffd3c2', '#ff5a4b', '#c5132a', '#5a0420'])}
    ${gradient('steel', ['#f3f7f5', '#9fb2b4', '#4c5f66', '#1c2830'])}
    ${gradient('dial', ['#fff', '#8e9293', '#383640', '#141620'])}
    <pattern id="pb-seal" width="5" height="5" patternUnits="userSpaceOnUse">
      <circle fill="#080011" r="1" cx="2" cy="2" opacity=".19"/>
    </pattern>
    <path id="pb-moon" d="M65 8C27 17 38 70 75 62Q86 60 92 53A42 42 0 1 1 65 8Z"/>
    <path id="pb-star" d="M50 5L63 34 96 38 72 60 79 92 50 76 21 92 28 60 4 38 37 34Z"/>
    <path id="pb-bolt" d="M40 6H86L62 40H84L22 96 36 58H15Z"/>
  </defs></svg>`
}

export const tokenNames: Record<string, string> = { M: 'Moon', S: 'Star', B: 'Bolt', W: 'Wild', G: 'Gold' }
const shapes: Record<string, string> = { M: 'moon', S: 'star', B: 'bolt' }
export function token(key: string) {
  const shape = shapes[key]
  const symbol =
    key === 'G'
      ? `
    <path d="M10 34L30 12H94L80 38V84H6Z" fill="#4a1a08"/>
    <path d="M10 36L30 13H92L78 36Z" fill="#fff0a8" stroke="#4a1a08" stroke-width="4"/>
    <path d="M78 36L92 13V60L78 84Z" fill="#c26a0c" stroke="#4a1a08" stroke-width="4"/>
    <path d="M9 36H78V85H9Z" fill="url(#pb-gold)" stroke="#4a1a08" stroke-width="4"/>
    <path d="M9 36H78V85H9Z" fill="url(#pb-seal)"/>
    <path d="M16 43H71V78H16Z" fill="none" stroke="#fff6c4" stroke-width="2.5"/>
    <text x="44" y="70" font-size="27" fill="#5a1c06" text-anchor="middle" font-family="Lilita One" style="text-shadow:none">GOLD</text>
    <path d="M34 19H60" stroke="#fff" stroke-width="4" opacity=".8"/>`
      : key === 'W'
        ? `
    <path d="M6 19L31 30 50 9 70 29 94 18 84 52 90 80 50 90 10 80 16 51Z" fill="url(#pb-brass)" stroke="#4d1919" stroke-width="5"/>
    <path d="M12 42L88 32 94 70 8 77Z" fill="#bb1925" stroke="#541019" stroke-width="4"/>
    <g transform="rotate(-6 50 50)" fill="#fff2b4" text-anchor="middle" font-family="Lilita One">
      <text x="50" y="64" font-size="31">WILD</text>
    </g>
    <path d="M50 15l5 9-5 8-5-8z" fill="#b01c12"/>`
        : `<use href="#pb-${shape}" stroke="#271625" stroke-width="9" transform="translate(0 3)" />
    <use href="#pb-${shape}" fill="url(#pb-${shape}-shade)" stroke="#271625" stroke-width="6" />
    <use href="#pb-${shape}" fill="url(#pb-seal)" stroke="#fff1bd" stroke-width="2.4" />
    ${
      key === 'S'
        ? '<path fill="#fff" opacity=".48" d="M50 5L50 52L37 34ZM7 39L50 52 28 60ZM79 91L50 52 72 60Z"/>'
        : key === 'M'
          ? '<path d="M19 54Q15 30 41 16" fill="none" stroke="#fff" stroke-linecap="round" stroke-width="4"/><path fill="#fff" d="M71 14Q72 35 89 37Q73 38 71 57Q70 38 53 37Q70 35 71 14" stroke="#004548" stroke-width="2"/>'
          : '<path fill="#fff" opacity=".5" d="M41 8H75L31 32ZM48 47L72 45 36 75Z"/>'
    }`
  return `<svg viewBox="-3 -3 106 110" aria-hidden="true"><g stroke-linejoin="round">${symbol}</g></svg>`
}

export const jewel = `<svg viewBox="0 0 110 86" aria-hidden="true">
  <path d="M5 28 25 5H85L105 28 55 81Z" fill="url(#pb-ice)" stroke="#132d6a" stroke-width="7" stroke-linejoin="round"/>
  <path d="M5 28 25 5H85L105 28 55 81Z M5 28H105 M25 5L35 28 55 5 75 28 85 5 M35 28L55 81 75 28" fill="none" stroke="#c2ffff" stroke-width="2" stroke-linejoin="round"/>
  <path d="M25 7L8 27H33ZM55 7L38 27H72ZM76 30H100L57 77Z" fill="#fff" opacity=".65"/>
  <path d="M55 78L37 30H73ZM25 6L35 26 53 6Z" fill="#073389" opacity=".6"/>
  <path d="M80 0Q82 17 101 18Q82 19 80 39Q79 19 61 18Q79 17 80 0" fill="#fff"/>
</svg>`

export const ray = `<svg viewBox="0 0 100 26" aria-hidden="true">
  <path d="M0 1H88L80 7H16ZM18 11H77L71 16H29ZM36 20H68L62 25H46Z" fill="currentColor"/>
  <path d="M95 9L100 14 95 19 90 14Z" fill="currentColor"/>
</svg>`
