// Browser randomness for shuffled decks, bot timing and temporary in-game
// identifiers. There is no authentication, key material or hashing here.
export function randomInt(min, max) {
  if (max === undefined) { max = min; min = 0 }
  const span = max - min
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || span <= 0 || span > 2 ** 48)
    throw new RangeError('无效的随机数范围')
  // The engines also use 40-bit initial move numbers. Sample exactly six
  // bytes and discard a partial last bucket to keep every index equiprobable.
  const limit = 2 ** 48 - (2 ** 48 % span)
  const bytes = new Uint8Array(6)
  let n
  do {
    crypto.getRandomValues(bytes)
    n = 0
    for (const b of bytes) n = n * 256 + b
  } while (n >= limit)
  return min + n % span
}

export function randomBytes(length) {
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  return {
    toString(format) {
      if (format === 'hex') return Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('')
      if (format === 'base64url') return btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
      throw Error('未知的临时编号格式')
    },
  }
}

export const randomUUID = () => crypto.randomUUID()
