import { builtinWords } from '../server/spy-words.js'
import { randomInt } from './random.js'

export class LibraryError extends Error {}

// Mirror the normal built-in catalog and theme filtering, without SQLite,
// custom packs or any user history. Clues come from the same bundled packs.
export function openSpyLibrary() {
  const themes = [...new Set(builtinWords.map(row => row.theme))]
  const groups = new Map(themes.map(theme => [theme, builtinWords.filter(row => row.theme === theme)]))
  return {
    catalog() {
      return { themes, words: themes.map(theme => ({theme, count: groups.get(theme).length})), packs: [] }
    },
    draw({settings}) {
      const rows = settings.theme ? groups.get(settings.theme) : builtinWords
      if (!rows?.length || settings.packId) throw new LibraryError('请选择内置词库')
      const {a,b} = rows[randomInt(rows.length)]
      return [a,b]
    },
    close() {},
  }
}
