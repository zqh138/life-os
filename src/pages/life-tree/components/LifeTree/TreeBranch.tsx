
import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { Branch } from '../../lib/types';
import { getSlot, LEAF_TONES, WILT_TONES, type Point } from '../../lib/treeLayout';
import { taperBand } from '../../lib/branchShape';
import { getBranchVisualState, calculateIdleDays, branchStats } from '../../lib/treeUtils';
import { useTreeStore } from '../../store/treeStore';
import { TreeLeaf } from './TreeLeaf';
import { TreeFlower } from './TreeFlower';
import { TreeFruit } from './TreeFruit';
import { LeafTaskCard } from '../LeafTaskCard';

const TASK_CARD_W = 246;
const TASK_CARD_H = 176;

/** 文字胶囊（SVG 版，用于 hover 名称与停滞提示） */
function SvgPill({
  x,
  y,
  text,
  tone = 'glass',
}: {
  x: number;
  y: number;
  text: string;
  tone?: 'glass' | 'stagnant' | 'dead';
}) {
  const padX = 14;
  const w = text.length * 15 + padX * 2;
  const h = 30;
  const fills = {
    glass: { bg: 'rgba(255,255,255,0.92)', text: '#3F6B49' },
    stagnant: { bg: 'rgba(255,255,255,0.94)', text: '#9A8134' },
    dead: { bg: 'rgba(255,255,255,0.85)', text: '#8A8270' },
  }[tone];
  return (
    <g transform={`translate(${x - w / 2},${y - h})`}>
      <rect width={w} height={h} rx={15} fill={fills.bg} stroke="rgba(255,255,255,0.7)" />
      <text
        x={w / 2}
        y={20}
        textAnchor="middle"
        fill={fills.text}
        style={{ font: '600 14px "PingFang SC", sans-serif', letterSpacing: 1 }}
      >
        {text}
      </text>
    </g>
  );
}

export function TreeBranch({ branch }: { branch: Branch }) {
  const slot = getSlot(branch.slotId);
  const [hover, setHover] = useState(false);
  const selectedBranchId = useTreeStore((s) => s.selectedBranchId);
  const selectedLeafId = useTreeStore((s) => s.selectedLeafId);
  const newBranchId = useTreeStore((s) => s.newBranchId);
  const setSelectedBranch = useTreeStore((s) => s.setSelectedBranch);
  const setSelectedLeaf = useTreeStore((s) => s.setSelectedLeaf);

  const visual = getBranchVisualState(branch);
  const stats = branchStats(branch);
  const idle = calculateIdleDays(branch.lastActivityAt);
  const dead = visual === 'dead';
  const wilt = visual === 'stagnant';
  const thirsty = visual === 'thirsty' || visual === 'wilting';
  const isNew = newBranchId === branch.id;
  const active = selectedBranchId === branch.id;

  const tones = wilt ? WILT_TONES : LEAF_TONES;
  const canopyScale = dead ? 0 : 0.84 + Math.min(stats.totalLeaves / 8, 1) * 0.16;

  const w0 = dead ? Math.min(slot.w0, 13) : slot.w0;
  const w1 = dead ? 5 : slot.w1;
  const band = taperBand(slot.path, w0, w1);
  const hoverBand = taperBand(slot.path, w0 + 12, w1 + 8);
  const clipId = `growclip-${branch.id}`;

  const select = () => {
    setSelectedLeaf(null);
    setSelectedBranch(branch.id);
  };

  /** 环绕取点，超出槽位数时加确定性抖动，避免重叠 */
  const spotFor = (i: number, salt: number, spots: Point[]): Point => {
    const base = spots[(i + salt) % spots.length]!;
    const lap = Math.floor((i + salt) / spots.length);
    if (lap === 0) return base;
    return { x: base.x + ((i * 13 + salt * 7) % 26) - 13, y: base.y + ((i * 17 + salt * 5) % 20) - 10 };
  };

  const angleFor = (i: number) => [-12, 6, 18, -4, 10, -18, 2, 14][i % 8]!;

  return (
    <g onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} style={{ cursor: 'pointer' }}>
      {isNew && (
        <defs>
          <clipPath id={clipId}>
            <motion.path
              d={slot.path}
              stroke="#000"
              strokeWidth={70}
              fill="none"
              strokeLinecap="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.95, ease: 'easeInOut' }}
            />
          </clipPath>
        </defs>
      )}

      {/* ---- 装饰层：叶团 ---- */}
      {!dead && (
        <motion.g
          initial={isNew ? { opacity: 0, scale: 0.5 } : false}
          animate={{ opacity: 1, scale: canopyScale }}
          transition={isNew ? { delay: 0.8, duration: 0.7, ease: [0.22, 1, 0.36, 1] } : { duration: 0.4 }}
          style={{ transformOrigin: `${slot.canopy.cx}px ${slot.canopy.cy}px` }}
        >
          <ellipse
            cx={slot.canopy.cx}
            cy={slot.canopy.cy}
            rx={slot.canopy.rx}
            ry={slot.canopy.ry}
            fill={tones[1]}
            opacity={0.92}
          />
          {slot.canopyBlobs.map((b, i) => (
            <ellipse
              key={i}
              cx={slot.canopy.cx + b.dx}
              cy={slot.canopy.cy + b.dy}
              rx={b.rx}
              ry={b.ry}
              fill={tones[b.tone] ?? tones[1]}
              opacity={b.opacity ?? 0.9}
            />
          ))}
          {/* 表面散落小叶：让团块是「叶」而不是纯色球 */}
          {slot.leafSpots.slice(0, 10).map((p, i) => (
            <g key={`d${i}`} transform={`translate(${p.x},${p.y}) rotate(${angleFor(i)})`} opacity={0.55}>
              <path
                d="M0,0 C-8,-6 -8,-16 0,-22 C8,-16 8,-6 0,0 Z"
                fill={thirsty && i % 3 === 0 ? WILT_TONES[2] : tones[0]}
              />
            </g>
          ))}
          <ellipse cx={slot.canopy.cx} cy={604} rx={slot.canopy.rx * 0.5} ry={11} fill="#3F6B40" opacity={0.1} />
        </motion.g>
      )}

      {/* ---- 锥形枝干（clipPath 实现新枝生长） ---- */}
      <g clipPath={isNew ? `url(#${clipId})` : undefined}>
        <path d={band} transform="translate(3,4)" fill={dead ? '#6F6354' : '#4E3520'} opacity={0.28} />
        <path d={band} fill={dead ? '#8A7C66' : 'url(#branchGrad)'} />
        {!dead && (
          <path
            d={hoverBand}
            fill="#A8D584"
            opacity={hover ? 0.2 : 0}
            style={{ transition: 'opacity .25s ease' }}
          />
        )}
      </g>
      {/* 接合口收口，与树干融合 */}
      <ellipse
        cx={slot.joint.x}
        cy={slot.joint.y}
        rx={w0 / 2 + 2}
        ry={w0 / 2 + 1}
        fill={dead ? '#8A7C66' : '#7A5636'}
      />

      {/* 小枝 */}
      {slot.twigs.map((d, i) => (
        <motion.path
          key={i}
          d={d}
          fill="none"
          stroke={dead ? '#8A7C66' : 'url(#branchGrad)'}
          strokeWidth={dead ? 4 : 6}
          strokeLinecap="round"
          initial={isNew ? { pathLength: 0 } : false}
          animate={{ pathLength: 1 }}
          transition={isNew ? { duration: 0.6, delay: 0.45 + i * 0.15 } : { duration: 0.01 }}
        />
      ))}

      {/* ---- 热区（数据层之下） ---- */}
      {!dead && (
        <ellipse
          cx={slot.canopy.cx}
          cy={slot.canopy.cy}
          rx={slot.canopy.rx}
          ry={slot.canopy.ry}
          fill="transparent"
          onClick={select}
          aria-hidden
        />
      )}
      <path
        d={slot.path}
        fill="none"
        stroke="transparent"
        strokeWidth={46}
        onClick={select}
        role="button"
        tabIndex={0}
        aria-label={`分枝：${branch.name}，${stats.doneLeaves} 个已完成行动，${branch.fruits.length} 个果实`}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            select();
          }
        }}
      />

      {/* ---- 数据交互层：叶 / 花 / 果 ---- */}
      {!dead && (
        <g>
          {branch.leaves.map((leaf, i) => {
            const p = spotFor(i, 0, slot.leafSpots);
            if (leaf.status === 'done') {
              return <TreeFlower key={leaf.id} x={p.x} y={p.y} delay={isNew ? 1 + i * 0.06 : 0} />;
            }
            return (
              <TreeLeaf
                key={leaf.id}
                x={p.x}
                y={p.y}
                angle={angleFor(i)}
                dim={thirsty}
                label={leaf.title}
                onActivate={() => {
                  setSelectedBranch(branch.id);
                  setSelectedLeaf(leaf.id);
                }}
              />
            );
          })}
          {branch.flowers.map((flower, i) => {
            const p = spotFor(i, 3, slot.leafSpots);
            return <TreeFlower key={flower.id} x={p.x} y={p.y - 4} />;
          })}
          {branch.fruits.map((fruit, i) => {
            const p = spotFor(i, 0, slot.fruitSpots);
            return (
              <TreeFruit
                key={fruit.id}
                x={p.x}
                y={p.y}
                golden={fruit.type === 'golden'}
                delay={isNew ? 1.2 : 0}
                label={fruit.title}
                onActivate={select}
              />
            );
          })}
        </g>
      )}

      {/* ---- 标签 ---- */}
      {dead && (
        <SvgPill
          x={slot.label.x}
          y={slot.label.y}
          text={branch.status === 'pruned' ? `已剪枝 · ${branch.name}` : `休眠中 · ${branch.name}`}
          tone="dead"
        />
      )}
      {wilt && !dead && (
        <motion.g
          animate={{ y: [0, -4, 0] }}
          transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
        >
          <SvgPill
            x={slot.label.x}
            y={slot.label.y}
            text={idle >= 30 ? `💧 休息 ${idle} 天 · 浇水或剪枝` : `💧 休息 ${idle} 天 · 给它一点水`}
            tone="stagnant"
          />
        </motion.g>
      )}
      <AnimatePresence>
        {hover && !dead && (
          <motion.g initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <SvgPill x={slot.label.x} y={slot.label.y + 6} text={`${branch.name} · ${stats.doneLeaves}/${stats.totalLeaves}`} />
          </motion.g>
        )}
      </AnimatePresence>
      {active && (
        <circle cx={slot.joint.x} cy={slot.joint.y} r={8} fill="none" stroke="#3F9142" strokeWidth={2.5} opacity={0.7} />
      )}

      {/* ---- 叶子任务卡 ---- */}
      <AnimatePresence>
        {selectedLeafId &&
          branch.leaves.some((l) => l.id === selectedLeafId) &&
          (() => {
            const idx = branch.leaves.findIndex((l) => l.id === selectedLeafId);
            const leaf = branch.leaves[idx]!;
            const p = spotFor(idx, 0, slot.leafSpots);
            const fx = p.x > 720 ? p.x - TASK_CARD_W - 16 : p.x + 16;
            const fy = Math.min(Math.max(p.y - TASK_CARD_H - 24, 24), 584);
            return (
              <foreignObject key="card" x={fx} y={fy} width={TASK_CARD_W} height={TASK_CARD_H}>
                <LeafTaskCard
                  leafTitle={leaf.title}
                  leafDescription={leaf.description}
                  branchName={branch.name}
                  onComplete={() => {
                    void useTreeStore.getState().completeLeaf(leaf.id);
                    setSelectedLeaf(null);
                  }}
                  onClose={() => setSelectedLeaf(null)}
                />
              </foreignObject>
            );
          })()}
      </AnimatePresence>
    </g>
  );
}
