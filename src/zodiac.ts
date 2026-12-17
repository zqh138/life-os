/**
 * 十二生肖性格定义。
 * 性格文案与闪卡的 card-config.json（technique / tagline）一一对应，
 * 既用于 AI 分析的 prompt，也用于画像页的展示。
 * 编号同时是闪卡路由 /cards/NN/ 的目录序号。
 */

export interface ZodiacMeta {
  /** 1-12，对应闪卡目录编号 01-12 */
  number: number
  name: string
  technique: string
  tagline: string
  /** 性格定义：AI 选生肖的依据 */
  personality: string
}

export const ZODIACS: ZodiacMeta[] = [
  {
    number: 1,
    name: '子鼠',
    technique: '灵机夜行',
    tagline: '微光引路，机敏破局',
    personality: '机敏应变。善于在资源有限、局面不明时发现突破口；靠巧劲而非蛮力，小步快跑，常在安静的时段头脑最清醒。',
  },
  {
    number: 2,
    name: '丑牛',
    technique: '镇岳之力',
    tagline: '厚土无声，负重前行',
    personality: '沉稳负重。做事一步一个脚印，扛得住压力与枯燥，不喊累不抢功，认准的事就默默做到底。',
  },
  {
    number: 3,
    name: '寅虎',
    technique: '啸风破阵',
    tagline: '山林震响，锐意开锋',
    personality: '锐意突破。敢于正面硬刚难题，决定快、出手果断，遇强更强，今天就是要撕开一道口子。',
  },
  {
    number: 4,
    name: '卯兔',
    technique: '月影流光',
    tagline: '月华入梦，轻跃无痕',
    personality: '轻盈巧劲。细腻敏感、以柔克刚，善用迂回避开消耗，动作轻但落得准，懂得照顾自己的情绪。',
  },
  {
    number: 5,
    name: '辰龙',
    technique: '云海御雷',
    tagline: '腾云化境，驭势而升',
    personality: '驭势格局。着眼大局而非一城一池，善借势、抓时机，在变化与混乱中反而能掌舵上升。',
  },
  {
    number: 6,
    name: '巳蛇',
    technique: '玄鳞幻舞',
    tagline: '静观万象，一念蜕变',
    personality: '静观蜕变。先静观万象再一击中的；舍得推翻旧我，在安静中完成一次想法或习惯的重构。',
  },
  {
    number: 7,
    name: '午马',
    technique: '天驰逐日',
    tagline: '长风为路，一骑凌空',
    personality: '奔放执行。说干就干、热力十足，用行动量碾压犹豫，是长途奔袭型的执行者，停不下来。',
  },
  {
    number: 8,
    name: '未羊',
    technique: '瑞云守心',
    tagline: '温柔有锋，祥瑞自来',
    personality: '温润有锋。待人体贴、善于凝聚气氛；但触及底线时温柔里也带着锋芒，守得住自己的心。',
  },
  {
    number: 9,
    name: '申猴',
    technique: '灵跃千山',
    tagline: '百变随心，慧眼识机',
    personality: '机变多谋。学得快、转得快，多点开花、慧眼识机，计划变了也不慌，在变化里玩得转。',
  },
  {
    number: 10,
    name: '酉鸡',
    technique: '金羽破晓',
    tagline: '长鸣唤日，华彩凌霄',
    personality: '自律司晨。守时自律、仪式感强，用规律开启一天；也敢于表达与亮剑，该出声时就出声。',
  },
  {
    number: 11,
    name: '戌狗',
    technique: '忠魂镇门',
    tagline: '守信如山，护佑长明',
    personality: '守信守护。可靠忠诚、守得住承诺与边界，答应别人的事一定办到，是身边人最安心的后盾。',
  },
  {
    number: 12,
    name: '亥猪',
    technique: '福泽盈门',
    tagline: '心宽纳福，丰岁安宁',
    personality: '心宽纳福。心宽体健、懂得休息与享受，张弛有度；不为难自己，也不亏待生活，知足里自有福气。',
  },
]

/** 按编号（1-12）取生肖；编号非法时返回 undefined */
export function zodiacByNumber(n: number): ZodiacMeta | undefined {
  return ZODIACS.find((z) => z.number === n)
}

/** 闪卡页面地址：由本机后端托管（见 server/index.ts 的 /cards 路由） */
export function zodiacCardUrl(n: number): string {
  return `/cards/${String(n).padStart(2, '0')}/`
}

/** 闪卡定妆照：历史列表的缩略图 */
export function zodiacThumbUrl(n: number): string {
  return `/cards/${String(n).padStart(2, '0')}/hero.png`
}
