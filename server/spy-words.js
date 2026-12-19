import { rows as classic } from './spy-packs/classic.js'
import { rows as food } from './spy-packs/food.js'
import { rows as life } from './spy-packs/life.js'
import { rows as outings } from './spy-packs/outings.js'
import { rows as nature } from './spy-packs/nature.js'

// Each server-only row keeps the pair with its clues. The database gets
// the first three fields only. Players never receive this source table.
export const groups = [...classic, ...food, ...life, ...outings, ...nature]
export const builtinWords = groups.map(([theme, level, pair]) => {
  const [a, b] = pair.split(' ')
  return { a, b, theme, level }
})
