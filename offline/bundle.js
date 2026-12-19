import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const server = resolve(here, '../server')
const substitutions = new Map([
  ['../client/socket.js', 'adapter.js'],
  ['room-sessions.js', 'guest.js'],
  ['spy-library.js', 'words.js'],
  ['bots/douzero.js', 'local-only.js'],
  ['bots/fullhouse.js', 'local-only.js'],
  ['settlements.js', 'local-only.js'],
  ['runtime.js', 'local-only.js'],
].map(([from, to]) => [resolve(server, from), resolve(here, to)]))

// Used only by the static demo build. Do not polyfill Node APIs generally:
// a new dependency on the real database, account or network should fail the build.
export const offlinePlugin = {
  name: 'penggeju-offline',
  setup(build) {
    build.initialOptions.define = {
      ...build.initialOptions.define, 'process.env.POKER_MODEL': '"off"',
    }
    build.onResolve({filter: /^(ws|node:crypto|\.\/.+\.js)$/}, args => {
      if (args.path === 'ws') return {path: resolve(here, 'transport.js')}
      if (args.path === 'node:crypto') return {path: resolve(here, 'random.js')}
      const path = substitutions.get(resolve(dirname(args.importer), args.path))
      if (path) return {path}
    })
  },
}
