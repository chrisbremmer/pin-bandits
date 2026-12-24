import { shoot, type Path } from '../src/physics'

/** A spread of setup drops in the two venues with throwing machines. */
export function* arcs(): Generator<{ p: Path; venue: number }> {
  for (const venue of [2, 4])
    for (const seed of [venue, venue + 5, venue + 10])
      for (let step = 0; step < 4; step++)
        for (let lane = 0; lane < 5; lane++) yield { p: shoot(seed, step, lane, 1), venue }
}
