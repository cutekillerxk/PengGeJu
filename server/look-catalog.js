// The wardrobe and the account service share IDs and unlock levels.
// Artwork and colours are local. Never accept CSS or user-supplied titles.
export const appearances = {
  frame: [
    { id: '', label: '无框', level: 1 },
    { id: 'leaf', label: '春芽', level: 1, color: '#269468' },
    { id: 'sun', label: '日冕', level: 2, color: '#ed8327' },
    { id: 'orbit', label: '星轨', level: 5, color: '#7651cf' },
  ],
  theme: [
    { id: '', label: '经典派对', level: 1, paper: '#fffaf0', dots: '#e9e3d9' },
    { id: 'night', label: '深夜牌局', level: 1, paper: '#e9ecfa', dots: '#cdd3ec' },
    { id: 'arcade', label: '复古街机', level: 1, paper: '#f5eaff', dots: '#d6c8ed' },
    { id: 'sea', label: '海盐', level: 1, paper: '#ddf7ff', dots: '#b6dfee' },
    { id: 'peach', label: '蜜桃', level: 3, paper: '#ffebed', dots: '#f0c9d5' },
    { id: 'lilac', label: '紫藤', level: 6, paper: '#f0eaff', dots: '#d7cff0' },
  ],
  back: [
    { id: '', label: '原色', level: 1 },
    { id: 'tide', label: '潮汐', level: 2, color: '#1d8076' },
    { id: 'berry', label: '莓果', level: 3, color: '#b44362' },
    { id: 'aurora', label: '极光', level: 5, color: '#354597' },
  ],
  fx: [
    { id: '', label: '彩纸', level: 1 },
    { id: 'stars', label: '星屑', level: 2 },
    { id: 'bloom', label: '花雨', level: 4 },
  ],
}

export function appearance(slot, id) {
  return appearances[slot].find(item => item.id === id) || appearances[slot][0]
}
