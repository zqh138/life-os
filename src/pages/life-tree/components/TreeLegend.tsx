
const ROWS: { swatch: string; text: string }[] = [
  { swatch: '#69A957', text: '叶子 = 待办行动' },
  { swatch: '#F3C9D2', text: '花 = 完成的行动' },
  { swatch: '#D9533C', text: '果实 = 结出的成果' },
  { swatch: '#F4B942', text: '金果 = 被验证的实验' },
  { swatch: '#BCB960', text: '微黄 = 该浇水了' },
  { swatch: '#8A7C66', text: '枯枝 = 剪枝 / 休眠' },
];

export function TreeLegend() {
  return (
    <div className="glass hidden rounded-2xl px-4 py-3 lg:block">
      <ul className="grid grid-cols-2 gap-x-5 gap-y-1.5">
        {ROWS.map((r) => (
          <li key={r.text} className="flex items-center gap-2">
            <span
              className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ background: r.swatch }}
              aria-hidden
            />
            <span className="whitespace-nowrap text-[12px] text-tree-sub">{r.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
