
import { useState } from 'react';
import { ROOT_ANCHORS, ROOT_DATA_PATHS, ROOT_DECOR } from '../../lib/treeLayout';
import { useTreeStore } from '../../store/treeStore';

/** 根系：装饰主根 + 数据根（粗细 = 根基 strength，不是雷达图） */
export function TreeRoots() {
  const roots = useTreeStore((s) => s.data.roots);
  const setRootsOpen = useTreeStore((s) => s.setRootsOpen);
  const [hover, setHover] = useState<number | null>(null);

  return (
    <g>
      {/* 装饰主根 */}
      {ROOT_DECOR.map((d, i) => (
        <path
          key={`decor-${i}`}
          d={d}
          fill="none"
          stroke="url(#rootGrad)"
          strokeWidth={10 - i * 1.1}
          strokeLinecap="round"
          opacity={0.85}
        />
      ))}

      {/* 数据根 */}
      {roots.map((root, i) => {
        const d = ROOT_DATA_PATHS[i];
        const anchor = ROOT_ANCHORS[i];
        if (!d || !anchor) return null;
        const width = 2 + (root.strength / 100) * 7;
        const active = hover === i;
        return (
          <g key={root.id}>
            <path
              d={d}
              fill="none"
              stroke={active ? '#8C6540' : '#7A5636'}
              strokeWidth={width + (active ? 2 : 0)}
              strokeLinecap="round"
              opacity={active ? 1 : 0.82}
              style={{ cursor: 'pointer', transition: 'stroke-width .2s' }}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onClick={() => setRootsOpen(true)}
              role="button"
              tabIndex={0}
              aria-label={`根系：${root.name}，扎实度 ${root.strength}`}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setRootsOpen(true);
              }}
            />
            {/* 根须 */}
            <path
              d={`M${anchor.x - 8},${anchor.y + 26} q-14,12 -30,14 M${anchor.x + 6},${anchor.y + 34} q12,10 24,12`}
              fill="none"
              stroke="#7A5636"
              strokeWidth={1.6}
              strokeLinecap="round"
              opacity={0.6}
            />
            {active && (
              <g
                transform={`translate(${Math.min(Math.max(anchor.x - 60, 20), 1320)},${anchor.y + 58})`}
                pointerEvents="none"
              >
                <rect width={120} height={28} rx={14} fill="rgba(255,255,255,0.94)" stroke="rgba(255,255,255,0.7)" />
                <text
                  x={60}
                  y={19}
                  textAnchor="middle"
                  fill="#6B4A2E"
                  style={{ font: '600 13px "PingFang SC", sans-serif' }}
                >
                  {root.name} · {root.strength}
                </text>
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
}
