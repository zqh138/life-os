
import { motion } from 'framer-motion';

interface TreeFruitProps {
  x: number;
  y: number;
  golden?: boolean;
  delay?: number;
  label: string;
  onActivate: () => void;
}

/** 结出的成果：果实 / 金果 */
export function TreeFruit({ x, y, golden, delay = 0, label, onActivate }: TreeFruitProps) {
  return (
    <g transform={`translate(${x},${y})`}>
      <motion.g
        initial={{ scale: 0 }}
        animate={{ scale: [0, 1.28, 1] }}
        transition={{ duration: 0.55, times: [0, 0.6, 1], delay, ease: 'easeOut' }}
        whileHover={{ scale: 1.15 }}
        role="button"
        tabIndex={0}
        aria-label={`果实：${label}`}
        onClick={(e) => {
          e.stopPropagation();
          onActivate();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onActivate();
          }
        }}
        style={{ cursor: 'pointer' }}
      >
        {golden && <circle r={26} fill="#F4B942" opacity={0.32} />}
        {/* 果柄 */}
        <path d="M0,-16 C1,-20 3,-24 8,-25" fill="none" stroke="#6B4A2E" strokeWidth={2.4} strokeLinecap="round" />
        {/* 顶叶 */}
        <path d="M8,-25 C16,-29 20,-25 19,-19 C13,-18 10,-20 8,-25 Z" fill="#5E9B4D" />
        <circle r={16.5} fill={golden ? 'url(#goldGrad)' : 'url(#appleGrad)'} />
        <ellipse cx={-5.5} cy={-6.5} rx={4.4} ry={6.4} fill="#FFFFFF" opacity={golden ? 0.55 : 0.42} />
      </motion.g>
    </g>
  );
}
