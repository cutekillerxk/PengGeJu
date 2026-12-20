// Portraits keep the same temperaments across practice tables. Timing of
// real moves (including the UNO catch window) is independent of expression.
const traits=[
  {style:'careful',label:'稳健派',delay:1590,thanks:'clap',tease:'sweat'},
  {style:'bold',label:'进攻派',delay:1130,thanks:'cheer',tease:'brave'},
  {style:'playful',label:'活跃派',delay:1250,thanks:'wow',tease:'laugh'},
  {style:'calm',label:'冷静派',delay:1410,thanks:'nice',tease:'think'},
]
export function persona(player){
  return traits[player?.avatar%traits.length]||traits[3]
}
