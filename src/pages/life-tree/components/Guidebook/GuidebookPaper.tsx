import { useMemo, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { isAiConfigured } from '../../../../ai';
import { normalizeBranchName, useTreeStore } from '../../store/treeStore';
import type { Guidebook, GuidebookBranchTip } from '../../lib/types';

/** 卷轴内一节：编号 + 标题 + 正文，仪式中逐节浮现 */
function Section({
  n,
  title,
  delay,
  children,
}: {
  n: number;
  title: string;
  delay: number;
  children: ReactNode;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.5, ease: 'easeOut' }}
      className="mt-6"
    >
      <div className="flex items-center gap-2">
        <span className="guide-num" aria-hidden>
          {n}
        </span>
        <h3 className="guide-section-title">{title}</h3>
      </div>
      <div className="mt-2.5 pl-1">{children}</div>
    </motion.section>
  );
}

function LineList({ text }: { text: string }) {
  const lines = text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  return (
    <div className="space-y-1.5">
      {lines.map((line, i) => (
        <p key={i} className="guide-line">
          {line}
        </p>
      ))}
    </div>
  );
}

/**
 * 指导书卷轴正文（仪式全屏 & 回看弹层共用）。
 * onAdapt 存在时第五节分枝卡显示「采纳」；采纳=装订并打开预填的建枝弹窗。
 */
export function GuidebookPaper({ book, onAdopt }: { book: Guidebook; onAdopt?: (tip: GuidebookBranchTip) => void }) {
  const branches = useTreeStore((s) => s.data.branches);
  const grownNames = useMemo(
    () => new Set(branches.filter((b) => b.status !== 'pruned').map((b) => normalizeBranchName(b.name))),
    [branches],
  );
  const aiReady = isAiConfigured();

  return (
    <div>
      {/* 卷轴头：品种名 + 徽标 */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="text-center"
      >
        <p className="text-[11.5px] font-semibold uppercase tracking-[0.32em] text-[#8a7142]">
          树苗种植指导书
        </p>
        <h2 className="mt-2 text-[26px] font-black tracking-wide text-[#3f3214]">{book.species}</h2>
        <p className="mt-2 text-[12.5px] font-medium text-[#7a6338]">
          🌱 为种子「{book.seedTitle}」而写
        </p>
        <span
          className="mt-2 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
          style={
            book.source === 'ai'
              ? { background: 'rgba(93,138,60,0.14)', color: '#4d6b2c' }
              : { background: 'rgba(150,116,56,0.14)', color: '#8a6a2c' }
          }
        >
          {book.source === 'ai' ? '✦ 围绕你的愿望与原则专属撰写' : '通用种苗版 · 未接 AI'}
        </span>
      </motion.div>

      <Section n={1} title="品种鉴定" delay={0.25}>
        <p className="guide-prose">{book.identity}</p>
      </Section>

      <Section n={2} title="土壤与根系" delay={0.55}>
        <p className="guide-prose">{book.soil}</p>
      </Section>

      <Section n={3} title="浇水日历" delay={0.85}>
        <LineList text={book.watering} />
      </Section>

      <Section n={4} title="花期与枯兆" delay={1.15}>
        <LineList text={book.bloom} />
      </Section>

      <Section n={5} title={book.branchTips.length ? '头三根分枝' : '找枝三问'} delay={1.45}>
        {book.branchTips.length ? (
          <div className="space-y-2.5">
            {book.branchTips.map((tip) => {
              const grown = grownNames.has(normalizeBranchName(tip.name));
              return (
                <div key={tip.name} className="guide-tip p-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[14.5px] font-bold text-[#3f3214]">🌿 {tip.name}</p>
                      {tip.description && (
                        <p className="mt-1 text-[12.5px] leading-relaxed text-[#6b5a36]">{tip.description}</p>
                      )}
                      {tip.why && (
                        <p className="mt-1 text-[12px] leading-relaxed text-[#7a6a45]">
                          <span className="font-semibold">为何而种：</span>
                          {tip.why}
                        </p>
                      )}
                      {tip.expectedFruit && (
                        <p className="mt-1 text-[12px] leading-relaxed text-[#7a6a45]">
                          <span className="font-semibold">期待果实：</span>
                          {tip.expectedFruit}
                        </p>
                      )}
                      {tip.firstLeaf && (
                        <p className="mt-1 text-[12px] leading-relaxed text-[#5c7a3e]">
                          <span className="font-semibold">第一片叶：</span>
                          {tip.firstLeaf}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center pt-0.5">
                      {grown ? (
                        <span className="guide-grown">已长出</span>
                      ) : (
                        onAdopt && (
                          <button type="button" className="guide-adopt" onClick={() => onAdopt(tip)}>
                            采纳
                          </button>
                        )
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-2">
            {book.questions.map((q, i) => (
              <div key={i} className="guide-question">
                <b>{['一', '二', '三'][i]}问</b>
                <span>{q}</span>
              </div>
            ))}
            <div className="pt-2 text-center">
              {aiReady ? (
                <p className="text-[12px] text-[#8a7142]">AI 方才没连上，可稍后点「重新生成」再试一次。</p>
              ) : (
                <button
                  type="button"
                  className="guide-adopt"
                  onClick={() =>
                    window.dispatchEvent(new CustomEvent('life-os-nav', { detail: { page: 'settings' } }))
                  }
                >
                  去设置接入 AI，重生专属指导书
                </button>
              )}
            </div>
          </div>
        )}
      </Section>
    </div>
  );
}
