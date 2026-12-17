/**
 * SVG 树坐标系统 —— 所有几何数字集中在此，组件里不允许散落随机坐标。
 * 画布逻辑尺寸 1440 × 810，桌面铺满，移动端可横向拖动 / 缩放。
 */

export const VIEW_W = 1440;
export const VIEW_H = 810;

export interface Point {
  x: number;
  y: number;
}

export interface CanopyBlob {
  dx: number;
  dy: number;
  rx: number;
  ry: number;
  /** LEAF_TONES / WILT_TONES 索引：0 最深，3 最亮 */
  tone: number;
  opacity?: number;
}

export interface BranchSlot {
  id: string;
  /** 与树干的接合点 */
  joint: Point;
  /** 主枝中心线路径 */
  path: string;
  /** 小枝（伸入叶团的短枝） */
  twigs: string[];
  /** 锥形枝：根宽 → 梢宽 */
  w0: number;
  w1: number;
  /** 树冠团块椭圆 */
  canopy: { cx: number; cy: number; rx: number; ry: number };
  /** 多层近圆球瓣，堆叠出蓬松体积感 */
  canopyBlobs: CanopyBlob[];
  /** 数据叶片 / 花朵位置 */
  leafSpots: Point[];
  /** 果实挂点 */
  fruitSpots: Point[];
  /** 标签锚点 */
  label: Point;
  tip: Point;
}

const LEFT_TOP_BLOBS: CanopyBlob[] = [
  { dx: 0, dy: 38, rx: 122, ry: 72, tone: 0, opacity: 0.85 },
  { dx: -12, dy: 4, rx: 110, ry: 88, tone: 1 },
  { dx: -86, dy: 26, rx: 68, ry: 60, tone: 1 },
  { dx: -58, dy: -54, rx: 74, ry: 64, tone: 2 },
  { dx: 16, dy: -68, rx: 70, ry: 60, tone: 2 },
  { dx: 74, dy: -46, rx: 66, ry: 58, tone: 3 },
  { dx: 88, dy: 18, rx: 62, ry: 54, tone: 1 },
  { dx: -52, dy: 66, rx: 62, ry: 40, tone: 0, opacity: 0.8 },
  { dx: 22, dy: -86, rx: 46, ry: 32, tone: 3, opacity: 0.9 },
];

const RIGHT_TOP_BLOBS: CanopyBlob[] = [
  { dx: 0, dy: 40, rx: 124, ry: 74, tone: 0, opacity: 0.85 },
  { dx: 12, dy: 2, rx: 112, ry: 90, tone: 1 },
  { dx: 88, dy: 24, rx: 68, ry: 60, tone: 1 },
  { dx: 60, dy: -56, rx: 74, ry: 64, tone: 2 },
  { dx: -16, dy: -68, rx: 70, ry: 60, tone: 2 },
  { dx: -76, dy: -44, rx: 66, ry: 58, tone: 3 },
  { dx: -90, dy: 16, rx: 62, ry: 54, tone: 1 },
  { dx: 54, dy: 66, rx: 62, ry: 40, tone: 0, opacity: 0.8 },
  { dx: -24, dy: -86, rx: 46, ry: 32, tone: 3, opacity: 0.9 },
];

const LEFT_MID_BLOBS: CanopyBlob[] = [
  { dx: 2, dy: 30, rx: 86, ry: 52, tone: 0, opacity: 0.8 },
  { dx: -52, dy: 16, rx: 58, ry: 48, tone: 1 },
  { dx: -8, dy: -14, rx: 66, ry: 56, tone: 2 },
  { dx: 40, dy: -24, rx: 52, ry: 44, tone: 3 },
  { dx: 52, dy: 12, rx: 48, ry: 38, tone: 1 },
];

const CROWN_LEFT_BLOBS: CanopyBlob[] = [
  { dx: 0, dy: 26, rx: 84, ry: 50, tone: 0, opacity: 0.85 },
  { dx: -44, dy: 16, rx: 52, ry: 46, tone: 1 },
  { dx: -6, dy: -14, rx: 60, ry: 54, tone: 2 },
  { dx: 36, dy: -22, rx: 48, ry: 42, tone: 3 },
  { dx: 44, dy: 12, rx: 44, ry: 34, tone: 2 },
];

const CROWN_RIGHT_BLOBS: CanopyBlob[] = [
  { dx: 0, dy: 26, rx: 84, ry: 50, tone: 0, opacity: 0.85 },
  { dx: 44, dy: 16, rx: 52, ry: 46, tone: 1 },
  { dx: 6, dy: -14, rx: 60, ry: 54, tone: 2 },
  { dx: -36, dy: -22, rx: 48, ry: 42, tone: 3 },
  { dx: -44, dy: 12, rx: 44, ry: 34, tone: 2 },
];

/**
 * 前四槽复刻参考图构图：左上花簇、右上果枝、左中停滞枝、右中枯枝；
 * 后续槽位向树冠上方两侧生长。joint 全部贴合树干轮廓。
 */
export const BRANCH_SLOTS: BranchSlot[] = [
  {
    id: 'left-top',
    joint: { x: 622, y: 322 },
    path: 'M622,322 C540,280 470,246 380,222 C340,212 300,212 262,224',
    twigs: [
      'M486,252 C452,228 420,216 390,214',
      'M420,226 C410,198 398,182 380,172',
      'M330,232 C300,252 276,256 250,252',
    ],
    w0: 23,
    w1: 8,
    canopy: { cx: 360, cy: 200, rx: 150, ry: 120 },
    canopyBlobs: LEFT_TOP_BLOBS,
    leafSpots: [
      { x: 286, y: 182 }, { x: 322, y: 146 }, { x: 368, y: 138 }, { x: 416, y: 150 },
      { x: 452, y: 184 }, { x: 272, y: 224 }, { x: 312, y: 236 }, { x: 366, y: 244 },
      { x: 420, y: 232 }, { x: 452, y: 210 }, { x: 340, y: 108 }, { x: 398, y: 106 },
    ],
    fruitSpots: [
      { x: 300, y: 300 }, { x: 404, y: 306 }, { x: 356, y: 318 },
    ],
    label: { x: 256, y: 300 },
    tip: { x: 262, y: 224 },
  },
  {
    id: 'right-top',
    joint: { x: 756, y: 322 },
    path: 'M756,322 C844,276 920,238 1004,218 C1056,206 1110,208 1152,224',
    twigs: [
      'M902,250 C940,224 976,212 1010,210',
      'M972,224 C984,196 998,180 1018,170',
      'M1078,226 C1110,248 1142,252 1170,250',
    ],
    w0: 23,
    w1: 8,
    canopy: { cx: 1060, cy: 196, rx: 152, ry: 122 },
    canopyBlobs: RIGHT_TOP_BLOBS,
    leafSpots: [
      { x: 996, y: 172 }, { x: 1036, y: 140 }, { x: 1084, y: 132 }, { x: 1130, y: 144 },
      { x: 1164, y: 178 }, { x: 988, y: 214 }, { x: 1030, y: 228 }, { x: 1084, y: 236 },
      { x: 1136, y: 224 }, { x: 1168, y: 204 }, { x: 1056, y: 102 }, { x: 1114, y: 100 },
    ],
    fruitSpots: [
      { x: 1006, y: 298 }, { x: 1108, y: 306 }, { x: 1058, y: 318 },
    ],
    label: { x: 1150, y: 300 },
    tip: { x: 1152, y: 224 },
  },
  {
    id: 'left-mid',
    joint: { x: 608, y: 468 },
    path: 'M608,468 C520,470 440,478 360,486 C320,490 286,492 256,494',
    twigs: [
      'M430,478 C408,456 380,444 350,438',
      'M352,486 C330,512 300,524 270,524',
    ],
    w0: 15,
    w1: 7,
    canopy: { cx: 340, cy: 462, rx: 116, ry: 86 },
    canopyBlobs: LEFT_MID_BLOBS,
    leafSpots: [
      { x: 262, y: 444 }, { x: 298, y: 418 }, { x: 342, y: 410 }, { x: 388, y: 426 },
      { x: 420, y: 452 }, { x: 268, y: 480 }, { x: 318, y: 494 }, { x: 380, y: 486 },
    ],
    fruitSpots: [
      { x: 300, y: 492 }, { x: 372, y: 500 },
    ],
    label: { x: 262, y: 412 },
    tip: { x: 256, y: 494 },
  },
  {
    id: 'right-mid',
    joint: { x: 776, y: 478 },
    path: 'M776,478 C850,486 920,506 982,522 C1020,532 1052,536 1084,534',
    twigs: [
      'M872,496 C892,478 918,468 948,466',
      'M930,510 C952,534 982,546 1016,548',
      'M1000,526 C1020,508 1046,500 1076,500',
    ],
    w0: 12,
    w1: 5,
    canopy: { cx: 1030, cy: 512, rx: 90, ry: 54 },
    canopyBlobs: [],
    leafSpots: [],
    fruitSpots: [],
    label: { x: 1042, y: 580 },
    tip: { x: 1084, y: 534 },
  },
  {
    id: 'crown-left',
    joint: { x: 652, y: 246 },
    path: 'M652,246 C620,190 566,150 500,128 C470,118 442,118 414,124',
    twigs: [
      'M572,186 C552,164 524,152 494,148',
      'M498,126 C482,100 458,86 428,84',
    ],
    w0: 14,
    w1: 6,
    canopy: { cx: 468, cy: 112, rx: 104, ry: 82 },
    canopyBlobs: CROWN_LEFT_BLOBS,
    leafSpots: [
      { x: 408, y: 98 }, { x: 448, y: 76 }, { x: 492, y: 84 }, { x: 528, y: 108 },
      { x: 534, y: 138 }, { x: 406, y: 136 }, { x: 450, y: 150 }, { x: 500, y: 146 },
    ],
    fruitSpots: [{ x: 436, y: 132 }, { x: 500, y: 142 }],
    label: { x: 420, y: 188 },
    tip: { x: 414, y: 124 },
  },
  {
    id: 'crown-right',
    joint: { x: 744, y: 246 },
    path: 'M744,246 C776,188 832,148 900,126 C932,116 962,114 990,120',
    twigs: [
      'M826,184 C848,160 878,148 910,144',
      'M902,122 C920,96 946,80 978,78',
    ],
    w0: 14,
    w1: 6,
    canopy: { cx: 948, cy: 110, rx: 104, ry: 82 },
    canopyBlobs: CROWN_RIGHT_BLOBS,
    leafSpots: [
      { x: 890, y: 94 }, { x: 930, y: 72 }, { x: 976, y: 80 }, { x: 1014, y: 104 },
      { x: 1020, y: 134 }, { x: 886, y: 132 }, { x: 932, y: 148 }, { x: 982, y: 144 },
    ],
    fruitSpots: [{ x: 918, y: 130 }, { x: 982, y: 140 }],
    label: { x: 940, y: 184 },
    tip: { x: 990, y: 120 },
  },
];

export function getSlot(id: string): BranchSlot {
  return BRANCH_SLOTS.find((s) => s.id === id) ?? BRANCH_SLOTS[0]!;
}

/** 新分枝领取第一个空闲槽位，满了循环到树冠槽 */
export function nextFreeSlot(usedIds: string[]): BranchSlot {
  const free = BRANCH_SLOTS.find((s) => !usedIds.includes(s.id));
  return free ?? BRANCH_SLOTS[4]!;
}

/* ---------------- 树干（下粗上细，右上光） ---------------- */

export const TRUNK_PATH =
  'M600,612 ' +
  'C590,522 600,432 628,344 ' +
  'C644,292 648,238 668,202 ' +
  'C680,180 716,176 728,196 ' +
  'C744,236 746,296 752,360 ' +
  'C760,450 786,540 812,608 ' +
  'C762,632 650,634 600,612 Z';

export const TRUNK_HIGHLIGHT = 'M738,560 C752,470 748,390 738,320 C732,272 732,232 722,206';
export const TRUNK_SHADE = 'M628,560 C618,470 622,380 638,310 C646,264 652,228 666,202';

/* ---------------- 根系 ---------------- */

/** 装饰性主根（永远存在的底盘） */
export const ROOT_DECOR: string[] = [
  'M690,596 C640,628 560,646 470,652',
  'M702,606 C672,650 632,682 584,700',
  'M708,612 C698,660 692,700 686,728',
  'M728,596 C790,628 872,644 962,650',
  'M722,606 C756,650 796,680 842,698',
  'M714,612 C722,662 726,700 732,730',
];

/** 数据根锚点：每条根从树干底部向土壤中发散 */
export const ROOT_ANCHORS: Point[] = [
  { x: 628, y: 610 }, { x: 660, y: 640 }, { x: 600, y: 648 }, { x: 716, y: 648 },
  { x: 772, y: 616 }, { x: 800, y: 650 }, { x: 680, y: 688 }, { x: 744, y: 692 },
  { x: 572, y: 608 },
];

/** 数据根曲线（与 ROOT_ANCHORS 一一对应，向土壤两侧发散） */
export const ROOT_DATA_PATHS: string[] = [
  'M628,610 C566,628 502,636 432,648',
  'M660,640 C612,668 572,682 512,702',
  'M600,648 C532,660 480,690 430,716',
  'M716,648 C710,690 712,722 710,750',
  'M772,616 C832,630 892,640 962,648',
  'M800,650 C848,678 896,692 952,706',
  'M680,688 C648,712 622,730 592,750',
  'M744,692 C778,714 806,732 836,750',
  'M572,608 C512,622 460,630 392,636',
];

/* ---------------- 风景 ---------------- */

export const SCENERY = {
  sun: { cx: 1330, cy: 96, r: 54 },
  clouds: [
    { x: 150, y: 110, s: 1 },
    { x: 1180, y: 330, s: 0.85 },
    { x: 250, y: 330, s: 0.7 },
  ],
  ridgesFar: 'M0,470 C180,418 320,452 480,430 C660,406 800,452 960,428 C1100,408 1180,430 1440,418 L1440,560 L0,560 Z',
  ridgesMid: 'M0,520 C200,472 380,508 580,490 C760,474 940,512 1140,492 C1280,478 1380,496 1440,492 L1440,600 L0,600 Z',
  lake: 'M120,560 C420,548 720,560 1320,548 L1320,600 C900,612 520,606 120,612 Z',
  ground: 'M0,614 C360,598 760,612 1440,602 L1440,810 L0,810 Z',
  soilTop: 608,
};

/** 叶团四层绿色调（0 最深） */
export const LEAF_TONES = ['#315C3A', '#447A45', '#69A957', '#8BCB67'] as const;

/** 停滞色系（绿 → 橄榄黄） */
export const WILT_TONES = ['#7A7A3A', '#9AA04A', '#BCB960', '#D3CE7E'] as const;
