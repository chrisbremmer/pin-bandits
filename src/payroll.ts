// The Payroll: the night shift of the Pin Vault Works, what each of them is still owed, and the one line they send when it
// arrives. Today's Vault and the Job pay from the same list, so the two are one story. Nobody is ever lost: a vault that
// holds leaves its worker owed, and they wait.
export interface Worker {
  name: string
  /** Where they worked, as it reads after a comma: "Ottoline Brack, foundry". */
  shop: string
  /** Weeks of wages the works kept. */
  weeks: number
  /** Their telegram, in full. */
  says: string
}
const w = (name: string, shop: string, weeks: number, says: string): Worker => ({ name, shop, weeks, says })

/** One a night in Today's Vault, the same for everybody. */
export const nightly: Worker[] = [
  w('Ottoline Brack', 'foundry', 11, 'Says you hung the door crooked. Says thank you.'),
  w('Barnaby Tull', 'foundry', 14, 'Poured every door in this city. First time he has seen one open.'),
  w('Pernella Quoit', 'pin shop', 12, 'Set four thousand pins by hand. Asks how they are.'),
  w('Gertrude Ladle', 'canteen', 20, 'Soup is at six. You are expected.'),
  w('Magnus Hasp', 'door shop', 18, 'Says it was marked PULL.'),
  w('Lavinia Stipple', 'paint shop', 11, 'Painted the stars. Never cared for the moons.'),
  w('Edmund Blott', 'night desk', 12, 'Has found your form. It was in the right place all along.'),
  w('Clementine Coyle', 'spring room', 15, 'Has slept until nine. Recommends it.'),
  w('Elias Wick', 'lamp room', 15, 'Is reading in bed. With two lamps.'),
  w('Cordelia Plumb', 'drawing office', 13, 'Drew this vault. Is a little sorry.'),
  w('Wilfred Twine', 'packing', 10, 'Has tied the money in a very good knot. Send scissors.'),
  w('Agatha Clinker', 'boiler house', 19, 'Has bought a fan.'),
  w('Millicent Dent', 'test bench', 13, 'Dropped nine hundred balls for the works. Kept one.'),
  w('Reginald Spoke', 'dispatch', 12, 'Is on his way. Was always on his way.'),
  w('Prudence Tock', 'time office', 21, 'Kept count of every hour. The sum is correct.'),
  w('Josephine Tracer', 'pattern loft', 14, 'Has cut the money a pattern. It fits.'),
  w('Ambrose Blank', 'key room', 17, 'Had a spare key to that one. Forgot to say.'),
  w('Cecily Clapper', 'bell room', 10, 'Rang the bell for you. Quietly.'),
  w('Eleanora Buff', 'polishing shop', 11, 'Can see her face in it. Smiling, this time.'),
  w('Hortense Bin', 'stores', 16, 'Has it in writing. Has it in a tin.'),
  w('Gideon Yawn', 'night watch', 18, 'Saw you go in. Saw nothing, officially.'),
  w('Wilhelmina Plugg', 'telephone exchange', 12, 'Could not get through for months. Is through now.'),
  w('Evander Serif', 'sign shop', 9, 'Has painted you a sign. It says THANK YOU. It is large.'),
  w('Thaddeus Nibb', 'pin shop', 10, 'Counted it twice. Then once more, for pleasure.'),
  w('Dorothea Latch', 'door shop', 10, 'Has left a light on at number six.'),
  w('Bartholomew Crust', 'canteen', 9, 'Has kept your plate warm since March.'),
  w('Rosalind Quill', 'night desk', 17, 'Regrets to inform you that she is delighted.'),
  w('Percival Rule', 'drawing office', 16, 'Has measured the money. It is the right size.'),
  w('Harriet Axle', 'dispatch', 15, 'New tyres. Old van. Will wave.'),
  w('Marguerite Dusk', 'night watch', 10, 'Says the third stair creaks. Meant to mention it.'),
]

/** Five to a Job. */
export const shift: Worker[] = [
  w('Winnifred Sloe', 'foundry', 9, 'Has bought a chair. Intends to sit in it.'),
  w('Augustin Peck', 'foundry', 16, 'Says the money smells of pins. Is keeping it that way.'),
  w('Isolde Tack', 'pin shop', 13, 'Says the third pin from the left was hers.'),
  w('Osgood Pym', 'pin shop', 8, 'Bought his mother a hat. She has bought him one back.'),
  w('Rufus Twang', 'spring room', 7, 'Jumped for joy. Was a spring man. Is still up there.'),
  w('Hesper Lilt', 'spring room', 12, 'Encloses her best spring. Nobody knows what it fits.'),
  w('Cuthbert Jamb', 'door shop', 9, 'Is out. Has left the door open on principle.'),
  w('Philippa Strake', 'door shop', 14, 'Says a good door never holds a grudge.'),
  w('Ignatius Daub', 'paint shop', 13, 'Has painted his front step. Then stepped on it.'),
  w('Fenella Wash', 'paint shop', 6, 'Says mind the red one. It is still wet.'),
  w('Horace Smudge', 'night desk', 8, 'Has stamped this telegram twice. Old habits.'),
  w('Nettie Crumb', 'canteen', 10, 'Says you look thin. Has never met you.'),
  w('Aurelia Glim', 'lamp room', 11, 'Can afford the good bulbs now.'),
  w('Jasper Gutter', 'lamp room', 7, 'Has turned everything on. The street is grateful.'),
  w('Beatrix Vellum', 'drawing office', 9, 'Says you held the plans upside down. Says well done.'),
  w('Constance Crate', 'packing', 14, 'Is sending half to her sister. This way up.'),
  w('Humbert Straw', 'packing', 8, 'Has taken a day off. It took him three days.'),
  w('Solomon Grate', 'boiler house', 12, 'Is at the seaside. Finds it cold. Is delighted.'),
  w('Tobias Damper', 'boiler house', 11, 'Says the pressure is off.'),
  w('Leopold Thud', 'test bench', 7, 'Says it was never meant to make that noise.'),
  w('Araminta Knock', 'test bench', 10, 'Has tested you. Result: adequate. She means it kindly.'),
  w('Montague Cobble', 'dispatch', 9, 'Delivered this himself. Would like a biscuit.'),
  w('Algernon Punch', 'time office', 10, 'Is late. Is enjoying it enormously.'),
  w('Eudora Slate', 'time office', 8, 'Has wiped the board. You are square.'),
  w('Ferdinand Offcut', 'pattern loft', 11, 'Says nothing is ever wasted. Not even April.'),
  w('Theodosia Bitt', 'key room', 12, 'Never lost a key. Lost the door once.'),
  w('Rupert Clang', 'bell room', 13, 'Pardon? Says thank you. Quite loudly.'),
  w('Desmond Chamois', 'polishing shop', 8, 'Polished the coins before spending them.'),
  w('Silas Shelf', 'stores', 12, 'Third aisle, second shelf, first wages.'),
  w('Blanche Gilding', 'sign shop', 13, 'Added a little gold leaf. Her own.'),
]

/** "Eleven weeks", the way a newspaper writes it. */
const words =
  'no one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty twenty-one'.split(
    ' ',
  )
export const owed = (p: Worker) => `${words[p.weeks]} weeks owed to ${p.name}, ${p.shop}`
