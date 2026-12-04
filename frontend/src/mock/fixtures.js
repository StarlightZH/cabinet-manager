/**
 * 固定装置（fixture）：柜体里「本来就是某个电器」的那一格。
 * 例如电视柜中间放电视、洗衣机柜里那一格是洗衣机本身。
 * 这类格子不收纳物品，渲染成电器剪影，也不进入「放在哪」的候选位置。
 */
export const FIXTURE_GROUPS = ['影音数码', '厨房', '家电', '其他']

export const FIXTURES = [
  { key: 'tv', name: '电视', group: '影音数码' },
  { key: 'monitor', name: '显示器', group: '影音数码' },
  { key: 'speaker', name: '音箱', group: '影音数码' },
  { key: 'console', name: '游戏机', group: '影音数码' },
  { key: 'router', name: '路由器', group: '影音数码' },
  { key: 'printer', name: '打印机', group: '影音数码' },

  { key: 'fridge', name: '冰箱', group: '厨房' },
  { key: 'microwave', name: '微波炉', group: '厨房' },
  { key: 'oven', name: '烤箱', group: '厨房' },
  { key: 'water', name: '饮水机', group: '厨房' },

  { key: 'washer', name: '洗衣机', group: '家电' },
  { key: 'aircon', name: '空调', group: '家电' },
  { key: 'purifier', name: '净化器', group: '家电' },
  { key: 'fan', name: '风扇', group: '家电' },

  { key: 'aquarium', name: '鱼缸', group: '其他' },
  { key: 'safe', name: '保险箱', group: '其他' },
  { key: 'other', name: '其他电器', group: '其他' },
]

export const fixtureOf = (key) => FIXTURES.find((f) => f.key === key)
export const fixtureName = (key) => (fixtureOf(key) || {}).name || '电器'
