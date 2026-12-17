
import { useEffect, useState } from 'react';
import { ModalShell, Field, inputCls } from './ModalShell';
import { useTreeStore } from '../../store/treeStore';

export function CreateBranchModal() {
  const modal = useTreeStore((s) => s.modal);
  const addBranch = useTreeStore((s) => s.addBranch);
  const addLeaf = useTreeStore((s) => s.addLeaf);
  const closeModal = useTreeStore((s) => s.closeModal);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [why, setWhy] = useState('');
  const [expectedFruit, setExpectedFruit] = useState('');
  const [firstLeaf, setFirstLeaf] = useState('');

  useEffect(() => {
    setError('');
    setBusy(false);
    if (modal?.type === 'createLeaf') setFirstLeaf('');
    if (modal?.type === 'createBranch') {
      // 指导书「采纳」时带入预填；普通新建则全空
      const p = modal.prefill ?? {};
      setName(p.name ?? '');
      setDescription(p.description ?? '');
      setWhy(p.why ?? '');
      setExpectedFruit(p.expectedFruit ?? '');
      setFirstLeaf(p.firstLeaf ?? '');
    }
  }, [modal]);

  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true); setError('');
    try { await addBranch({ name, description, why, expectedFruit, firstLeaf }); }
    catch (e) { setError(e instanceof Error ? e.message : '种枝失败，请重试'); }
    finally { setBusy(false); }
  };

  if (modal?.type === 'createLeaf') return (
    <ModalShell open title="挂一片新叶子" emoji="">
      <form onSubmit={(e) => {
        e.preventDefault();
        if (!firstLeaf.trim() || busy) return;
        setBusy(true); setError('');
        void addLeaf(modal.branchId, firstLeaf).then(closeModal).catch((e: unknown) => setError(e instanceof Error ? e.message : '挂叶失败，请重试')).finally(() => setBusy(false));
      }}>
        <Field label="下一步行动" hint="一件可以具体开始的小事"><input autoFocus value={firstLeaf} onChange={(e) => setFirstLeaf(e.target.value)} maxLength={100} className={inputCls} placeholder="例如：读完一章，写下三个要点" /></Field>
        {error && <p className="garden-error" role="alert">{error}</p>}
        <button className="garden-button primary garden-modal-submit" disabled={busy || !firstLeaf.trim()} type="submit">{busy ? '保存中…' : '挂到这根枝上'}</button>
      </form>
    </ModalShell>
  );

  return (
    <ModalShell open={modal?.type === 'createBranch'} title="种一根新分枝" emoji="🌿">
      <p className="mt-1 text-[12.5px] leading-relaxed text-tree-sub">
        分枝 = 你愿意投入一段时间的项目。它会从树干长出去，先长叶，再开花、结果。
      </p>

      <Field label="分枝名称" hint="比如：创作 / 考研 / 一个产品">
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
          maxLength={20}
          placeholder="这根枝条叫什么？"
          className={inputCls}
        />
      </Field>

      <Field label="它在做什么" hint="一句话描述，可选">
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={60}
          placeholder="这根枝条具体在生长的东西"
          className={inputCls}
        />
      </Field>

      <Field label="为什么种它" hint="它和你的种子有什么关系？">
        <textarea
          value={why}
          onChange={(e) => setWhy(e.target.value)}
          rows={2}
          maxLength={120}
          className={`${inputCls} scroll-soft resize-none`}
          placeholder="想清楚 why，枝条才不容易枯"
        />
      </Field>

      <Field label="期待的果实" hint="做成那天，它具体是什么？">
        <input
          value={expectedFruit}
          onChange={(e) => setExpectedFruit(e.target.value)}
          maxLength={40}
          placeholder="例如：一篇被 1000 人读到的文章"
          className={inputCls}
        />
      </Field>

      <Field label="第一步行动" hint="小到 15 分钟就能开始">
        <input
          value={firstLeaf}
          onChange={(e) => setFirstLeaf(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
          maxLength={40}
          placeholder="长出第一片叶子…"
          className={inputCls}
        />
      </Field>

      <button
        onClick={submit}
        disabled={!name.trim() || busy}
        className="mt-6 w-full rounded-xl bg-tree-btn py-3 text-[14.5px] font-bold text-white shadow-[0_8px_20px_rgba(63,145,66,0.3)] transition hover:brightness-105 active:scale-[0.99] disabled:opacity-40"
      >
        {busy ? '保存中…' : '种下这根枝'}
      </button>
      {error && <p className="garden-error" role="alert">{error}</p>}
    </ModalShell>
  );
}
