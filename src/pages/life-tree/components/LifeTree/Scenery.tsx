
import { motion, useReducedMotion } from 'framer-motion';
import { SCENERY } from '../../lib/treeLayout';

const POEM_STYLE = {
  font: '500 17px "PingFang SC", sans-serif',
  letterSpacing: 6,
  paintOrder: 'stroke',
} as const;

/** 远山、湖泊、晨光、土壤与空气 —— 全部弱存在感，主视觉永远是树 */
export function Scenery() {
  const reduced = useReducedMotion();

  return (
    <g aria-hidden>
      {/* 右上方晨光 */}
      <circle cx={SCENERY.sun.cx} cy={SCENERY.sun.cy} r={170} fill="url(#sunHalo)" />
      <circle cx={SCENERY.sun.cx} cy={SCENERY.sun.cy} r={SCENERY.sun.r} fill="#FFF6D8" />

      {/* 云 */}
      {SCENERY.clouds.map((c, i) => (
        <g key={i} transform={`translate(${c.x},${c.y}) scale(${c.s})`} opacity={0.72}>
          <ellipse cx={0} cy={0} rx={46} ry={15} fill="#FFFFFF" />
          <ellipse cx={-24} cy={6} rx={30} ry={11} fill="#FFFFFF" />
          <ellipse cx={26} cy={6} rx={34} ry={12} fill="#FFFFFF" />
          <ellipse cx={4} cy={-8} rx={26} ry={12} fill="#FFFFFF" />
        </g>
      ))}

      {/* 两只飞鸟 */}
      <path d="M1080,148 q9,-9 18,0 q9,-9 18,0" fill="none" stroke="#6E8C8A" strokeWidth={2} strokeLinecap="round" opacity={0.7} />
      <path d="M1138,178 q6,-6 13,0 q6,-6 13,0" fill="none" stroke="#7E9C98" strokeWidth={1.6} strokeLinecap="round" opacity={0.6} />

      {/* 远山雾层 */}
      <path d={SCENERY.ridgesFar} fill="#C4DCE3" opacity={0.7} />
      <path d={SCENERY.ridgesMid} fill="#AFCDC4" opacity={0.62} />

      {/* 湖 */}
      <path d={SCENERY.lake} fill="url(#lakeGrad)" />
      <path d="M180,584 C480,576 760,586 1240,576" fill="none" stroke="#FFFFFF" strokeWidth={2} opacity={0.5} />

      {/* 土壤剖面 */}
      <path d={SCENERY.ground} fill="url(#soilGrad)" />
      {/* 土壤层理线 */}
      <path d="M120,668 C420,650 760,668 1320,654" fill="none" stroke="#5E4528" strokeWidth={3} opacity={0.22} />
      <path d="M60,718 C380,700 760,720 1380,706" fill="none" stroke="#5E4528" strokeWidth={3} opacity={0.18} />
      <path d="M160,766 C460,752 820,770 1280,758" fill="none" stroke="#5E4528" strokeWidth={3} opacity={0.14} />

      {/* 草皮层 */}
      <path
        d="M0,612 C240,600 480,612 720,606 C960,600 1200,612 1440,600 L1440,632 C1200,642 960,630 720,636 C480,642 240,630 0,632 Z"
        fill="#5E9B4D"
      />
      <path
        d="M0,612 C240,600 480,612 720,606 C960,600 1200,612 1440,600"
        fill="none"
        stroke="#8BCB67"
        strokeWidth={3}
        opacity={0.8}
      />

      {/* 石子 */}
      <ellipse cx={300} cy={668} rx={18} ry={9} fill="#9B7B52" opacity={0.55} />
      <ellipse cx={1080} cy={694} rx={24} ry={11} fill="#8C6E48" opacity={0.5} />
      <ellipse cx={520} cy={724} rx={14} ry={7} fill="#A08258" opacity={0.5} />
      <ellipse cx={920} cy={744} rx={16} ry={8} fill="#8C6E48" opacity={0.45} />

      {/* 前景草叶与白花，营造景深 */}
      <g opacity={0.9}>
        {[
          [40, 616, -16], [78, 622, -10], [116, 616, -18], [1330, 618, 14], [1370, 622, 20], [1410, 618, 12],
        ].map(([x, y, r], i) => (
          <g key={i} transform={`translate(${x},${y}) rotate(${r})`}>
            <path d="M0,0 C-4,-22 2,-38 10,-52" fill="none" stroke="#4E8A45" strokeWidth={7} strokeLinecap="round" opacity={0.85} />
            <path d="M6,0 C10,-20 16,-32 26,-42" fill="none" stroke="#69A957" strokeWidth={5} strokeLinecap="round" opacity={0.8} />
          </g>
        ))}
        {[120, 1320, 1390].map((x, i) => (
          <g key={`fw${i}`} transform={`translate(${x},646)`}>
            {[0, 72, 144, 216, 288].map((a) => (
              <ellipse key={a} cx={0} cy={-7} rx={4.5} ry={7} fill="#FFFFFF" opacity={0.92} transform={`rotate(${a})`} />
            ))}
            <circle r={3.2} fill="#F4C95D" />
          </g>
        ))}
      </g>

      {/* 诗句：左侧（白描边保证落在深色叶团前也可读） */}
      <g fill="#6E9A82" stroke="rgba(255,255,255,0.6)" strokeWidth={3.5} style={POEM_STYLE}>
        <text x={48} y={108}>种下热爱的生活</text>
        <text x={48} y={138}>时间会让它长成</text>
        <text x={48} y={168}>你想要的样子</text>
      </g>

      {/* 诗句：右侧，微微倾斜 */}
      <g
        transform="rotate(-5 1280,360)"
        fill="#5E9481"
        stroke="rgba(255,255,255,0.55)"
        strokeWidth={4}
        style={{ font: '600 22px "Songti SC","STSong",serif', letterSpacing: 8, paintOrder: 'stroke' }}
      >
        <text x={1230} y={346}>向下扎根</text>
        <text x={1252} y={380}>向上生长</text>
        <text x={1222} y={414}>做更好的自己</text>
        <path d="M1218,426 C1270,420 1320,422 1366,412" fill="none" stroke="#5E9481" strokeWidth={2} opacity={0.5} />
      </g>

      {/* 飘落的叶子（外层定位、内层动画，避免 CSS transform 覆盖 SVG attr） */}
      {!reduced && (
        <>
          <g transform="translate(1260,300)">
            <motion.g
              animate={{ y: [0, 90, 180], x: [0, 36, 10], rotate: [0, 120, 240] }}
              transition={{ duration: 16, repeat: Infinity, ease: 'linear' }}
              style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
            >
              <path d="M0,0 C-6,-5 -6,-13 0,-17 C6,-13 6,-5 0,0 Z" fill="#8BCB67" />
            </motion.g>
          </g>
          <g transform="translate(1180,260)">
            <motion.g
              animate={{ y: [0, 70, 150], x: [0, -30, -8], rotate: [0, -100, -200] }}
              transition={{ duration: 19, repeat: Infinity, ease: 'linear', delay: 4 }}
              style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
            >
              <path d="M0,0 C-5,-4 -5,-11 0,-14 C5,-11 5,-4 0,0 Z" fill="#69A957" />
            </motion.g>
          </g>
        </>
      )}
    </g>
  );
}
