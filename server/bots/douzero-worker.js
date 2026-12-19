import { loadDouzero } from './douzero-model.js'

// Keep native inference off the game loop. Only this worker loads the runtime.
process.on('disconnect', () => process.exit(0))
try {
  const decide = await loadDouzero()
  process.on('message', async ({ key, view, id }) => {
    try {
      const { action } = await decide(view, id)
      process.send({ key, action })
    } catch (error) {
      process.send({ key, error: error.message })
    }
  })
  process.send({ ready: true })
} catch (error) {
  process.send({ error: error.message })
  process.disconnect()
}
