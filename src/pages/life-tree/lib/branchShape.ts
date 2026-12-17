/**
 * 把中心线 path（M/C/L 绝对坐标）转成「根部粗、梢部细」的闭合带状多边形，
 * 让枝条像真实树枝而不是等粗吸管。纯数学采样，SSR 安全。
 */

type Pt = { x: number; y: number };

interface Seg {
  type: 'C' | 'L';
  c1?: Pt;
  c2?: Pt;
  end: Pt;
}

function parsePath(d: string): { start: Pt; segs: Seg[] } {
  const re = /([MLC])\s*([^MLC]*)/g;
  let start: Pt = { x: 0, y: 0 };
  const segs: Seg[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(d)) !== null) {
    const nums = (m[2] ?? '').trim().split(/[\s,]+/).map(Number);
    if (m[1] === 'M') {
      start = { x: nums[0]!, y: nums[1]! };
    } else if (m[1] === 'L') {
      segs.push({ type: 'L', end: { x: nums[0]!, y: nums[1]! } });
    } else {
      segs.push({
        type: 'C',
        c1: { x: nums[0]!, y: nums[1]! },
        c2: { x: nums[2]!, y: nums[3]! },
        end: { x: nums[4]!, y: nums[5]! },
      });
    }
  }
  return { start, segs };
}

function cubic(p0: Pt, c1: Pt, c2: Pt, p1: Pt, t: number): { p: Pt; tan: Pt } {
  const u = 1 - t;
  const p = {
    x: u ** 3 * p0.x + 3 * u ** 2 * t * c1.x + 3 * u * t ** 2 * c2.x + t ** 3 * p1.x,
    y: u ** 3 * p0.y + 3 * u ** 2 * t * c1.y + 3 * u * t ** 2 * c2.y + t ** 3 * p1.y,
  };
  const tan = {
    x: 3 * u ** 2 * (c1.x - p0.x) + 6 * u * t * (c2.x - c1.x) + 3 * t ** 2 * (p1.x - c2.x),
    y: 3 * u ** 2 * (c1.y - p0.y) + 6 * u * t * (c2.y - c1.y) + 3 * t ** 2 * (p1.y - c2.y),
  };
  return { p, tan };
}

/** 采样整条路径的点（均匀 t，视觉上足够平滑） */
function sample(d: string, perSeg = 14): Pt[] {
  const { start, segs } = parsePath(d);
  const out: Pt[] = [start];
  let cur = start;
  for (const seg of segs) {
    for (let i = 1; i <= perSeg; i++) {
      const t = i / perSeg;
      if (seg.type === 'L') {
        out.push({ x: cur.x + (seg.end.x - cur.x) * t, y: cur.y + (seg.end.y - cur.y) * t });
      } else {
        out.push(cubic(cur, seg.c1!, seg.c2!, seg.end, t).p);
      }
    }
    cur = seg.end;
  }
  return out;
}

function sampleWithTangent(d: string, perSeg = 14): { p: Pt; tan: Pt }[] {
  const { start, segs } = parsePath(d);
  const out: { p: Pt; tan: Pt }[] = [{ p: start, tan: { x: 1, y: 0 } }];
  let cur = start;
  for (const seg of segs) {
    for (let i = 1; i <= perSeg; i++) {
      const t = i / perSeg;
      if (seg.type === 'L') {
        out.push({ p: { x: cur.x + (seg.end.x - cur.x) * t, y: cur.y + (seg.end.y - cur.y) * t }, tan: { x: seg.end.x - cur.x, y: seg.end.y - cur.y } });
      } else {
        out.push(cubic(cur, seg.c1!, seg.c2!, seg.end, t));
      }
    }
    cur = seg.end;
  }
  return out;
}

/** 根宽 w0 → 梢宽 w1 的锥形闭合 path */
export function taperBand(d: string, w0: number, w1: number, perSeg = 14): string {
  const samples = sampleWithTangent(d, perSeg);
  const n = samples.length;
  const left: Pt[] = [];
  const right: Pt[] = [];
  samples.forEach(({ p, tan }, i) => {
    const t = n <= 1 ? 0 : i / (n - 1);
    const hw = (w0 + (w1 - w0) * t) / 2;
    const len = Math.hypot(tan.x, tan.y) || 1;
    const nx = -tan.y / len;
    const ny = tan.x / len;
    left.push({ x: p.x + nx * hw, y: p.y + ny * hw });
    right.push({ x: p.x - nx * hw, y: p.y - ny * hw });
  });
  const fmt = (p: Pt) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  return `M${fmt(left[0]!)} ${left.slice(1).map((p) => `L${fmt(p)}`).join(' ')} ${right
    .reverse()
    .map((p) => `L${fmt(p)}`)
    .join(' ')} Z`;
}

export { sample as samplePath };
