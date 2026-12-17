
import { motion } from 'framer-motion';

interface TreeFlowerProps {
  x: number;
  y: number;
  delay?: number;
}

/** 完成的行动：一朵五瓣苹果花（白瓣粉尖） */
export function TreeFlower({ x, y, delay = 0 }: TreeFlowerProps) {
  return (
    <g transform={`translate(${x},${y})`}>
      <motion.g
        initial={{ scale: 0, rotate: -40 }}
        animate={{ scale: 1, rotate: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 15, delay }}
        whileHover={{ scale: 1.18 }}
      >
        {[0, 72, 144, 216, 288].map((a) => (
          <ellipse
            key={a}
            cx={0}
            cy={-7.4}
            rx={5.2}
            ry={8.2}
            transform={`rotate(${a})`}
            fill="#FFFFFF"
            stroke="#EEB8C6"
            strokeWidth={1}
          />
        ))}
        <circle r={4} fill="#F4C95D" />
        <circle r={1.8} cx={-1} cy={-1} fill="#FDE9A8" />
      </motion.g>
    </g>
  );
}
