// The actual room engine, bot scheduler, scoring, poker stacks and party
// reports stay in the build. No account rows or retry files exist offline.
export const MAINTENANCE_MS = 250
export const hasDouzero = () => false
export const requestDouzero = async () => null
export const loadFullhouse = () => null
export function policy() { throw Error('单机试玩不加载外部模型') }
export function createRuntime() { throw Error('单机试玩不提供管理功能') }

export function settlementQueue(accounts) {
  if (accounts) throw Error('单机试玩不写入账号')
  return { submit() {}, tick() {}, has: () => false, size: () => 0 }
}
