// Shared, public arithmetic. A bid sets a floor for each of the six faces.
export const perCup = 5
export const diceTotal = g => g.players.length * perCup
export const minimum = (g, face) => g.bid
  ? g.bid.count + Number(face <= g.bid.face)
  : g.players.length + 1
export const matches = (value, face, wild) => value === face || (wild && value === 1)
