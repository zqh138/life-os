
import { motion } from 'framer-motion';

interface TreeLeafProps {
  x: number;
  y: number;
  /** 固定角度，避免每次渲染抖动 */
  angle: number;
  dim?: boolean;
  onActivate: () => void;
  label: string;
}

/** 待办行动：一片舒展的小尖叶。静态定位与动画分层（framer 的 CSS transform 会覆盖 SVG attr） */
export function TreeLeaf({ x, y, angle, dim, onActivate, label }: TreeLeafProps) {
  return (
    <g transform={`translate(${x},${y}) rotate(${angle})`}>
      <motion.g
        initial={{ scale: 0, y: 6 }}
        animate={{ scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 320, damping: 18 }}
        whileHover={{ scale: 1.14 }}
        whileTap={{ scale: 0.95 }}
        role="button"
        tabIndex={0}
        aria-label={`行动：${label}`}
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
        <path d="M0,0 C-9,-7 -9,-17 0,-23 C9,-17 9,-7 0,0 Z" fill="url(#leafGrad)" opacity={dim ? 0.72 : 1} />
        <path d="M0,-3 L0,-19" stroke="#D8EFC8" strokeWidth={1.2} strokeLinecap="round" opacity={0.75} />
      </motion.g>
    </g>
  );
}
