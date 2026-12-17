import { TRUNK_PATH, TRUNK_HIGHLIGHT, TRUNK_SHADE } from '../../lib/treeLayout';

/** 主干：身份。下粗上细，右上来光，根部扎进土壤 */
export function TreeTrunk() {
  return (
    <g aria-hidden>
      {/* 根际膨大处 */}
      <ellipse cx={706} cy={614} rx={128} ry={34} fill="#7A5636" />
      <ellipse cx={698} cy={604} rx={100} ry={25} fill="#8C6540" opacity={0.85} />

      <path d={TRUNK_PATH} fill="url(#trunkGrad)" />
      {/* 树皮纹理：右缘受光、左缘入影 */}
      <path d={TRUNK_HIGHLIGHT} fill="none" stroke="#B38A60" strokeWidth={6} strokeLinecap="round" opacity={0.65} />
      <path d={TRUNK_SHADE} fill="none" stroke="#54371F" strokeWidth={5} strokeLinecap="round" opacity={0.45} />
      <path
        d="M648,470 C640,430 642,386 650,348 M700,420 C708,380 706,340 700,300 M660,380 C656,344 658,312 666,282 M722,470 C730,428 728,386 722,350"
        fill="none"
        stroke="#6B4A2E"
        strokeWidth={2.4}
        strokeLinecap="round"
        opacity={0.35}
      />
      {/* 树节 */}
      <ellipse cx={668} cy={408} rx={7} ry={10} fill="#5E4026" opacity={0.5} />
      <ellipse cx={720} cy={330} rx={5} ry={8} fill="#5E4026" opacity={0.4} />

      {/* 沿干攀爬的常春藤 */}
      <g>
        <path
          d="M752,556 C770,496 754,440 764,386 C772,340 758,292 752,246"
          fill="none"
          stroke="#4E7A40"
          strokeWidth={3}
          strokeLinecap="round"
        />
        {[
          [748, 536, -18], [740, 500, 16], [752, 456, -20], [742, 414, 14],
          [750, 372, -16], [742, 330, 18], [746, 286, -14], [738, 250, 12],
        ].map(([x, y, r], i) => (
          <g key={i} transform={`translate(${x},${y}) rotate(${r})`}>
            <path d="M0,0 C-8,-4 -10,-14 -3,-21 C6,-16 10,-7 3,0 Z" fill={i % 2 ? '#69A957' : '#447A45'} />
          </g>
        ))}
      </g>

      {/* 顶部小分叉 + 顶梢叶簇：让树干长进树冠而不是木桩收口 */}
      <g>
        <path d="M676,206 C668,184 660,172 646,162" fill="none" stroke="#7A5636" strokeWidth={8} strokeLinecap="round" />
        <path d="M726,204 C738,182 750,170 766,162" fill="none" stroke="#7A5636" strokeWidth={8} strokeLinecap="round" />
        <g>
          {/* 冠与冠之间的暗部缝 + 亮色过渡，连成一片有体积的树冠 */}
          <ellipse cx={548} cy={210} rx={58} ry={50} fill="#315C3A" opacity={0.88} />
          <ellipse cx={600} cy={168} rx={48} ry={42} fill="#8BCB67" opacity={0.8} />
          <ellipse cx={852} cy={208} rx={58} ry={50} fill="#315C3A" opacity={0.88} />
          <ellipse cx={800} cy={166} rx={48} ry={42} fill="#8BCB67" opacity={0.8} />
          <ellipse cx={700} cy={172} rx={78} ry={58} fill="#447A45" opacity={0.92} />
          <ellipse cx={666} cy={184} rx={46} ry={38} fill="#315C3A" opacity={0.85} />
          <ellipse cx={682} cy={150} rx={52} ry={44} fill="#69A957" opacity={0.9} />
          <ellipse cx={722} cy={156} rx={44} ry={38} fill="#69A957" opacity={0.85} />
          <ellipse cx={724} cy={190} rx={42} ry={32} fill="#447A45" opacity={0.9} />
          <ellipse cx={696} cy={128} rx={38} ry={28} fill="#8BCB67" opacity={0.85} />
          {[
            [652, 168, -14], [672, 140, 8], [702, 132, -6], [732, 142, 14],
            [746, 176, 6], [690, 196, -10], [712, 186, 12],
          ].map(([x, y, r], i) => (
            <g key={i} transform={`translate(${x},${y}) rotate(${r})`} opacity={0.6}>
              <path d="M0,0 C-7,-5 -7,-14 0,-19 C7,-14 7,-5 0,0 Z" fill={i % 2 ? '#447A45' : '#315C3A'} />
            </g>
          ))}
        </g>
      </g>

      {/* 根际苔藓与小草 */}
      <g>
        {[582, 616, 656, 752, 792, 828].map((x, i) => (
          <ellipse key={x} cx={x} cy={616 - (i % 2) * 3} rx={15} ry={5} fill="#5E9B4D" opacity={0.75} />
        ))}
        <path
          d="M604,612 C602,600 606,592 610,586 M782,612 C784,600 780,592 776,586"
          fill="none"
          stroke="#4E8A45"
          strokeWidth={2.4}
          strokeLinecap="round"
        />
      </g>
    </g>
  );
}
