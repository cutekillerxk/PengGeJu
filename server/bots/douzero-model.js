// DouZero WP, ICML 2021 (kwai/DouZero). ONNX mirror and provenance in docs/douzero.md.
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { encodeDouzero } from './douzero-encode.js'

export const modelDir = new URL('../../.models/douzero/', import.meta.url)
export const revision = '57b3914046c2a0877016b8b8830fd07cf5b0ba08'
export const weights = {
  landlord: '5ba2f1bb414483a3ecdf0d000159c1322b02e2d096e6d83be8a18765b56d6d32',
  landlord_up: '244ec62a549a0141c6532dffd02bee7675621d095cb194362b47c8a923c95883',
  landlord_down: '9b816457615f8007dd3a657dde1f78dac4fec7c3b0041f6f89321a1c6335cbd1',
}

export function validWeight(role, data) {
  return data?.length === (role === 'landlord' ? 5834135 : 6061463) &&
    createHash('sha256').update(data).digest('hex') === weights[role]
}

// Bounded batches also cover rare hands with hundreds of different kickers.
async function evaluate(ort, session, { role, actions, x, z }, handSize) {
  const width = role === 'landlord' ? 373 : 484
  let best = -Infinity, chosen, finish
  for (let base = 0; base < actions.length; base += 64) {
    const count = Math.min(64, actions.length - base)
    const history = new Float32Array(count * z.length)
    for (let i = 0; i < count; i++) history.set(z, i * z.length)
    const { values } = await session.run({
      z: new ort.Tensor('float32', history, [count, 5, 162]),
      x: new ort.Tensor('float32', x.subarray(base * width, (base + count) * width), [count, width])
    })
    if (values.data.length !== count) throw Error('DouZero 输出维度异常')
    for (let i = 0; i < count; i++) {
      const value = values.data[i]
      if (!Number.isFinite(value)) throw Error('DouZero 分数异常')
      const ids = actions[base + i]
      if (handSize && ids.length === handSize) finish = { chosen: ids, value }
      if (value > best) {
        chosen = ids
        best = value
      }
    }
  }
  if (!chosen) throw Error('没有合法候选动作')
  // WP scores are estimates, not probabilities. Even a pass can score above
  // 1. A legal move using the whole hand is an exact win under our rules.
  // Attribute only actual overrides to the rule, keeping the chosen row's score.
  if (finish && chosen.length !== handSize) return { ...finish, corrected: true }
  return { chosen, value: best }
}

export async function loadDouzero() {
  const ort = createRequire(new URL('package.json', modelDir))('onnxruntime-node')
  const sessions = new Map()
  for (const role of Object.keys(weights)) {
    const data = await readFile(new URL(role + '.onnx', modelDir))
    if (!validWeight(role, data)) throw Error(role + ' 权重校验失败')
    const session = await ort.InferenceSession.create(data, {
      executionProviders: ['cpu'], executionMode: 'sequential',
      intraOpNumThreads: 1, interOpNumThreads: 1, enableCpuMemArena: false
    })
    // Exercise both dynamic inputs before announcing availability to players.
    const width = role === 'landlord' ? 373 : 484
    await evaluate(ort, session, { role, actions: [[], []], x: new Float32Array(width * 2), z: new Float32Array(810) })
    sessions.set(role, session)
  }
  return async (g, id) => {
    if (g.phase !== 'play' || g.turnId !== id) throw Error('非当前出牌回合')
    const input = encodeDouzero(g, id)
    const { chosen, value, corrected } = await evaluate(ort, sessions.get(input.role), input, g.hand.length)
    const action = chosen.length ? { type: 'play', ids: chosen, seq: g.seq } : { type: 'pass', seq: g.seq }
    if (corrected) action.source = 'finish'
    return { action, role: input.role, value, choices: input.actions.length }
  }
}
