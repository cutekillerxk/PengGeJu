import { groups } from '../spy-words.js'

export const spyClues = new Map()
for (const [, , pair, common, ...details] of groups) {
  const shared = common.split(' ')
  pair.split(' ').forEach((word, index) => {
    spyClues.set(word, { shared, details: details[index].split(' ') })
  })
}
