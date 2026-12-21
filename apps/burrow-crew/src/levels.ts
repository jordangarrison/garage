const width = 19
type Enemy = { at: number; delta: number; kind: 'regular' | 'tough' | 'swift' }
export type Level = {
  name: string
  tunnels: Array<number>
  enemies: Array<Enemy>
  animal: 'panda' | 'lion' | 'elephant' | 'goat' | 'cheetah'
  rescueAt: number
  powerAt: number
  gems: Array<number>
}

// The maps show columns 1–17 below the shared starting tunnel.
// Dots are dirt, dashes are tunnels. Dig for gems (*) and a power-up (+).
// @ marks the rescue tunnel. Tough (t) and swift (s) patrols move right,
// or down when uppercase. Arrows mark the regular patrols.
function mine(name: string, animal: Level['animal'], rows: Array<string>): Level {
  const tunnels: Array<number> = []
  const enemies: Array<Enemy> = []
  const gems: Array<number> = []
  let powerAt = -1
  let rescueAt = -1
  for (let x = 1; x < width - 1; x++) {
    tunnels.push(width + x)
  }
  let y = 2
  for (const row of rows) {
    let at = y * width
    for (const cell of row) {
      at++
      if (cell === '.') {
        continue
      }
      if (cell === '*') {
        gems.push(at)
        continue
      }
      if (cell === '+') {
        powerAt = at
        continue
      }
      tunnels.push(at)
      if (cell === '@') {
        rescueAt = at
      }
      if (cell === 'v') {
        enemies.push({ at, delta: width, kind: 'regular' })
      }
      if (cell === '>' || cell === '<') {
        enemies.push({ at, delta: cell === '>' ? 1 : -1, kind: 'regular' })
      }
      if (cell === 't' || cell === 'T') {
        enemies.push({ at, delta: cell === 'T' ? width : 1, kind: 'tough' })
      }
      if (cell === 's' || cell === 'S') {
        enemies.push({ at, delta: cell === 'S' ? width : 1, kind: 'swift' })
      }
    }
    y++
  }
  return { name, animal, tunnels, enemies, gems, powerAt, rescueAt }
}

export const levels: [Level, ...Array<Level>] = [
  mine('Copper Creek', 'panda', [
    '.*.............*.',
    '-->---........-..',
    '.....*........T.*',
    '.......+......-..',
    '.........*....-..',
    '.---<----.....-..',
    '..*..............',
    '....--t----....*.',
    '.................',
    '.......*...---<@-',
  ]),
  mine('Sunstone Steps', 'lion', [
    '.....*......*....',
    '->---.......----<',
    '....-..*....-....',
    '.*..----.----..*.',
    '.......-+-.......',
    '..*..--t----..*..',
    '.....-.....-.....',
    '..----..*..----..',
    '..v...........T..',
    '.@---.......----.',
  ]),
  mine('Blue Lagoon', 'elephant', [
    '..*.....+.....*..',
    '.---<---.-->----.',
    '.-.....*.......-.',
    '.T..*..---..*..v.',
    '.-.....-.-.....-.',
    '.-..---t-----..-.',
    '.-.....-.-.....-.',
    '.-..*..-@-..*..-.',
    '.-......*......-.',
    '.-->----.----<--.',
  ]),
  mine('Mossy Peaks', 'goat', [
    '...*.........*...',
    '..---...+...---..',
    '..v.-..*-*..-.T..',
    '.--.--.-v-.--.--.',
    '.-...-.---.-...-.',
    '.-.*.---.---.*.-.',
    '.-.....-.-.....-.',
    '.--s--.-.-.--<--.',
    '......*-.-*......',
    '---->-----t----@-',
  ]),
  mine('Ember Run', 'cheetah', [
    '.*......*......*.',
    '---s--------.....',
    '...........-..*..',
    '....----<---...-.',
    '.+..T..........S.',
    '....-...*..-----.',
    '..---......-.....',
    '..-..--t----..*..',
    '..-..-..*........',
    '-@->--.....---<--',
  ]),
  mine('Moonlit Grove', 'panda', [
    '....*...+...*....',
    '.-v-...---...-T-.',
    '..-.....S.....-..',
    '*---*..---..*---*',
    '..-.....-.....-..',
    '.---..--t--..---.',
    '..-.....-.....-..',
    '.-->----.----<--.',
    '.......*.*.......',
    '....--s-@----....',
  ]),
  mine('Golden Crown', 'lion', [
    '.*......*......*.',
    '.--....---....--.',
    '.T-....-v-....-S.',
    '.--..*.---.*..--.',
    '..-->---.---<--..',
    '..-.....+.....-..',
    '..---s--.---t--..',
    '....-...*...-....',
    '.*..-.......-..*.',
    '....--->---@-....',
  ]),
  mine('Coral Cove', 'elephant', [
    '....*.......*....',
    '---<--..-..---t--',
    '-.......S.......-',
    '-..-*...-...*-..-',
    'v..T..--+--..v..-',
    '-..-..-...-..-..-',
    '---s---.*.----<--',
    '......-...-......',
    '..*...-.@.-...*..',
    '....--->-----....',
  ]),
  mine('Frostfall', 'goat', [
    '*...*...+...*...*',
    '.-..---s-----..-.',
    '.S..-.......-..T.',
    '.-..v..---..S..-.',
    '.-..-..-.-..-..-.',
    '.-.*-..T.-..-.*-.',
    '.-..-..-.-..-..-.',
    '.-..--->-----..-.',
    '.-....*...*....-.',
    '.---t--...--s-@-.',
  ]),
  mine('Star Chasm', 'cheetah', [
    '.*......*......*.',
    '.--s--..-..--t--.',
    '.....-..T..-.....',
    '..*..-..-..-..*..',
    '---<---.+.---s---',
    '..S..-..-..-..v..',
    '..-..---t---..-..',
    '..-.....-.....-..',
    '..-..*..-..*..-..',
    '.--->---@----<--.',
  ]),
]
