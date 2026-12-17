
import { motion } from 'framer-motion';
import { Apple, Flower2, GitBranch, Network } from 'lucide-react';
import { calculateStats } from '../lib/treeUtils';
import { useTreeStore } from '../store/treeStore';
import { useMemo } from 'react';

const ITEMS = [
  { key: 'branches', label: '分枝', icon: GitBranch, color: 'text-tree-green' },
  { key: 'flowers', label: '花', icon: Flower2, color: 'text-[#D98AA0]' },
  { key: 'fruits', label: '果实', icon: Apple, color: 'text-tree-red' },
  { key: 'roots', label: '根系', icon: Network, color: 'text-[#8C6540]' },
] as const;

export function StatsBar() {
  const data = useTreeStore((s) => s.data);
  const stats = useMemo(() => calculateStats(data), [data]);

  return (
    <div className="glass flex items-center gap-1 rounded-full p-1.5 sm:gap-2 sm:px-2">
      {ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <div key={item.key} className="flex items-center gap-1.5 px-2 py-1" title={item.label}>
            <Icon size={15} className={item.color} strokeWidth={2.2} />
            <motion.span
              key={stats[item.key]}
              initial={{ y: -6, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              className="text-[13px] font-bold tabular-nums text-tree-ink"
            >
              {stats[item.key]}
            </motion.span>
            <span className="hidden text-[12px] text-tree-sub md:inline">{item.label}</span>
          </div>
        );
      })}
    </div>
  );
}
