import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  Download,
  FileAudio,
  FileImage,
  FileText,
  FolderOpen,
  History,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import ExperiencePdf from "../components/ExperiencePdf";
import ExperienceAudio from "../components/ExperienceAudio";
import ExperienceSteward from "../components/ExperienceSteward";
import ExperienceReview, { ExperienceContextPicker, ExperienceReviewOverview } from "../components/ExperienceReview";
import { useServerState } from "../api";
import {
  analyzeExperience,
  experienceDownload,
  experienceModels,
  experienceRequest,
  getExperience,
} from "../lib/experience-client";
import {
  EXPERIENCE_STATUS,
  experienceFileUrl,
  type ExperienceAnalysisOptions,
  type ExperienceFile,
  type ExperienceRecord,
  type ExperienceReport,
  type ExperienceSource,
} from "../lib/experiences";
import "./experiences.css";

const busyRecord = (r: ExperienceRecord | null) =>
  !!r &&
  ["queued", "extracting", "analyzing", "researching"].includes(r.status);
const icon = (kind: ExperienceFile["kind"], size = 20) =>
  kind === "audio" ? (
    <FileAudio size={size} />
  ) : kind === "image" ? (
    <FileImage size={size} />
  ) : (
    <FileText size={size} />
  );
const size = (bytes: number) =>
  bytes > 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.round(bytes / 1024)} KB`;
const localDay = () => new Date().toLocaleDateString("sv-SE");
interface RestorePreview {
  token: string;
  added: number;
  conflicts: number;
  deleted: number;
  files: number;
  expiresAt: number;
  titles: string[];
}

function Dialog({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className="experience-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button
          className="experience-icon"
          aria-label="关闭对话框"
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export default function Experiences() {
  const state = useServerState() ?? { projects: [], actions: [], decisions: [], principles: [] };
  const [stewardOpen, setStewardOpen] = useState(window.location.hash.startsWith('#experiences/steward'));
  const [contextEvidence, setContextEvidence] = useState<{ label: string; text: string; quote: string } | null>(null);
  const [items, setItems] = useState<ExperienceRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState("");
  const [record, setRecord] = useState<ExperienceRecord | null>(null);
  const [fileId, setFileId] = useState("");
  const [page, setPage] = useState(1);
  const [quote, setQuote] = useState("");
  const [activeSource, setActiveSource] = useState("");
  const [reportId, setReportId] = useState("");
  const [mobileTab, setMobileTab] = useState<"material" | "analysis">(
    "material",
  );
  const [options, setOptions] = useState<ExperienceAnalysisOptions>({
    scope: "current",
    selectedIds: [],
    web: false,
    topic: "",
  });
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [analyzeOpen, setAnalyzeOpen] = useState(false);
  const [edit, setEdit] = useState<{
    source?: ExperienceSource;
    text: string;
    title?: string;
  } | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [draft, setDraft] = useState({
    title: "",
    day: localDay(),
    projectId: "",
    note: "",
    personal: false,
  });
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [newAnalyze, setNewAnalyze] = useState(true);
  const fileInput = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const workspace = useRef<HTMLDivElement>(null);
  const requestId = useRef(0);

  const loadList = useCallback(
    async (search = query, append = false) => {
      const result = await experienceRequest<{
        items: ExperienceRecord[];
        total: number;
      }>(
        `?q=${encodeURIComponent(search)}&offset=${append ? items.length : 0}`,
      );
      setItems((old) => (append ? [...old, ...result.items] : result.items));
      setTotal(result.total);
    },
    [query, items.length],
  );
  const run = async (work: () => Promise<void>) => {
    setLoading(true);
    setError("");
    setNotice("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };
  const open = useCallback(async (id: string) => {
    const ticket = ++requestId.current;
    const value = await getExperience(id);
    if (ticket !== requestId.current) return;
    setRecord(value);
    const firstCitation = value.reports[0]?.findings.flatMap(f => f.citations).find(c => c.recordId === value.id && value.sources.some(s => s.id === c.sourceId));
    const firstSource = value.sources.find(s => s.id === firstCitation?.sourceId);
    setFileId(firstSource ? firstSource.fileId ?? "__note__" : value.files[0]?.id ?? "");
    setPage(firstSource?.page ?? 1);
    setQuote(firstCitation?.quote ?? "");
    setActiveSource(firstSource?.id ?? "");
    setReportId("");
    setMobileTab("material");
    if (window.location.hash !== `#experience/${id}`)
      window.location.hash = `experience/${id}`;
  }, []);
  const back = () => {
    requestId.current++;
    setRecord(null);
    setError("");
    setNotice("");
    window.location.hash = "experiences";
    void loadList().catch((e) => setError(String(e)));
  };
  useEffect(() => {
    const sync = () => {
      setStewardOpen(window.location.hash.startsWith('#experiences/steward'));
      const id = window.location.hash.match(
        /^#experience\/([a-f0-9-]{36})$/,
      )?.[1];
      if (id)
        void open(id).catch((e) =>
          setError(e instanceof Error ? e.message : String(e)),
        );
      else {
        requestId.current++;
        setRecord(null);
      }
    };
    sync();
    void experienceRequest<{ items: ExperienceRecord[]; total: number }>("")
      .then((data) => {
        setItems(data.items);
        setTotal(data.total);
      })
      .catch((e) => setError(String(e)));
    window.addEventListener("hashchange", sync);
    return () => {
      requestId.current++;
      window.removeEventListener("hashchange", sync);
    };
  }, [open]);
  const pollingId = busyRecord(record) ? record?.id : undefined;
  useEffect(() => {
    if (!pollingId) return;
    const id = pollingId;
    const controller = new AbortController();
    const timer = setInterval(() => {
      void getExperience(id, controller.signal)
        .then((r) => setRecord((old) => (old?.id === id ? r : old)))
        .catch((e) => {
          if (!controller.signal.aborted)
            setError(e instanceof Error ? e.message : String(e));
        });
    }, 1000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [pollingId]);
  const file =
    fileId === "__note__"
      ? undefined
      : (record?.files.find((f) => f.id === fileId) ?? record?.files[0]);
  const report =
    record?.reports.find((r) => r.id === reportId) ?? record?.reports[0];
  const sources =
    record?.sources.filter((s) =>
      file ? s.fileId === file.id && (!s.page || s.page === page) : !s.fileId,
    ) ?? [];
  const currentSource =
    sources.find((s) => s.id === activeSource) ?? sources[0];
  const busy = busyRecord(record);

  const upload = async (
    r: ExperienceRecord,
    files: File[],
    personal: boolean,
  ) => {
    if (!files.length) return r;
    const data = new FormData();
    data.append("id", r.id);
    data.append("version", String(r.version));
    data.append("personal", String(personal));
    files.forEach((f) => data.append("files", f));
    return experienceRequest<ExperienceRecord>("/upload", data);
  };
  const triggerAnalysis = async (r: ExperienceRecord) => {
    await analyzeExperience(r, options);
    setRecord(await getExperience(r.id));
    setAnalyzeOpen(false);
    setMobileTab("analysis");
  };
  const create = async () => {
    // Commit the record first. An upload failure must not silently create duplicates on retry.
    const r = await experienceRequest<ExperienceRecord>("/create", {
      ...draft,
      projectId: Number(draft.projectId) || null,
    });
    setNewOpen(false);
    setPendingFiles([]);
    setDraft({
      title: "",
      day: localDay(),
      projectId: "",
      note: "",
      personal: false,
    });
    await open(r.id);
    await loadList();
    const attached = await upload(r, pendingFiles, draft.personal);
    setRecord(attached);
    setFileId(attached.files[0]?.id ?? "");
    if (newAnalyze) await triggerAnalysis(attached);
    else setNotice("经历已本地保存，没有发送到 AI。");
  };
  const cite = async (sourceId: string, recordId: string, excerpt: string) => {
    const snapshot = report?.review?.context.find(c => c.source.id === sourceId)?.source;
    if (snapshot) { setContextEvidence({ label: snapshot.label, text: snapshot.text, quote: excerpt }); return; }
    const target =
      record?.id === recordId ? record : await getExperience(recordId);
    const source = target?.sources.find((s) => s.id === sourceId);
    if (!target || !source) throw new Error("此证据已变化或删除，请更新分析");
    if (record?.id !== target.id) {
      setRecord(target);
      window.history.pushState(null, "", `#experience/${target.id}`);
      setNotice("已进入引用经历；浏览器后退可回到原经历");
    }
    setFileId(source.fileId ?? "__note__");
    setPage(source.page ?? 1);
    setActiveSource(source.id);
    setQuote(excerpt);
    setMobileTab("material");
    if (source.start !== undefined) {
      requestAnimationFrame(() => {
        if (audio.current) {
          const element = audio.current;
          const seek = () => {
            element.currentTime = source.start!;
            void element
              .play()
              .catch(() => setNotice("已定位音频，请点击播放"));
          };
          if (element.readyState) seek();
          else element.addEventListener("loadedmetadata", seek, { once: true });
        }
      });
    }
    const inspector = document.querySelector(".experience-material");
    if (inspector) inspector.scrollTop = 0;
  };
  const citation = (
    c: ExperienceReport["findings"][number]["citations"][number],
    i: number,
  ) => (
    <button
      className="experience-citation"
      key={`${c.sourceId}-${i}`}
      onClick={() => void run(() => cite(c.sourceId, c.recordId, c.quote))}
    >
      <span>{i + 1}</span>
      <span className="experience-citation-label" title={c.label}>{c.label}</span>
      {!c.confirmed && <small>未确认</small>}
      <ArrowUpRight size={14} />
    </button>
  );
  const saveEdit = async () => {
    if (!record || !edit) return;
    const result = await experienceRequest<ExperienceRecord>("/update", {
      id: record.id,
      version: record.version,
      ...(edit.source
        ? { sourceId: edit.source.id, text: edit.text, confirmed: true }
        : { note: edit.text, title: edit.title }),
    });
    setRecord(result);
    setEdit(null);
    setNotice("纠正已保存；旧分析标记为待更新，没有自动重发 AI。");
  };
  const scopeControls = (
    <>
      <label className="experience-scope">
        <span>参考范围</span>
        <select
          aria-label="AI 参考范围"
          value={options.scope}
          onChange={(e) =>
            setOptions((o) => ({
              ...o,
              scope: e.target.value as ExperienceAnalysisOptions["scope"],
            }))
          }
        >
          <option value="current">仅本次</option>
          <option
            value="project"
            disabled={!record?.projectId && !draft.projectId}
          >
            同一项目
          </option>
          <option value="selected">手动选择</option>
          <option value="all">全部经历 · 限量检索</option>
        </select>
      </label>
      <label className="experience-scope">
        <span>联网</span>
        <select
          aria-label="联网检索"
          value={String(options.web)}
          onChange={(e) =>
            setOptions((o) => ({ ...o, web: e.target.value === "true" }))
          }
        >
          <option value="false">关闭</option>
          <option value="true">公开主题</option>
        </select>
      </label>
    </>
  );
  const scopeExtra = (
    <>
      <ExperienceContextPicker state={state} options={options} onChange={setOptions} />
      {options.scope === "selected" && (
        <fieldset className="experience-select-records">
          <legend>仅勾选这些经历作为历史依据</legend>
          {items
            .filter((r) => r.id !== record?.id)
            .map((r) => (
              <label key={r.id}>
                <input
                  type="checkbox"
                  checked={options.selectedIds.includes(r.id)}
                  onChange={(e) =>
                    setOptions((o) => ({
                      ...o,
                      selectedIds: e.target.checked
                        ? [...o.selectedIds, r.id]
                        : o.selectedIds.filter((id) => id !== r.id),
                    }))
                  }
                />
                {r.title}
                <small>{r.day}</small>
              </label>
            ))}
          {items.length < total && (
            <button
              className="btn btn-sm"
              type="button"
              onClick={() => void run(() => loadList(query, true))}
            >
              加载更多经历
            </button>
          )}
        </fieldset>
      )}
      {options.web && (
        <label className="experience-field">
          公开检索主题
          <input
            maxLength={80}
            value={options.topic}
            onChange={(e) =>
              setOptions((o) => ({ ...o, topic: e.target.value }))
            }
            placeholder="例如：英语听力长句分段练习方法"
          />
          <small>只发送此关键词；不要填姓名、电话或其他私人信息。</small>
        </label>
      )}
    </>
  );

  return (
    <div className="experiences">
      <div className="experience-topbar">
        <div className="experience-breadcrumb">
          <button onClick={back}>经历记录</button>
          {record && (
            <>
              <span>/</span>
              <strong>{record.title}</strong>
            </>
          )}
        </div>
        <div className="experience-top-actions">
          <button className="btn" onClick={() => setBackupOpen(true)}>
            <ShieldCheck size={16} />
            备份
          </button>
          <button className={record ? "btn" : "btn btn-primary"} onClick={() => setNewOpen(true)}>
            <Plus size={16} />
            新建经历
          </button>
          {record && <button className="btn btn-primary" disabled={busy || loading} onClick={() => setAnalyzeOpen(true)}><Sparkles size={16} />更新分析</button>}
        </div>
      </div>
      <nav className="experience-views" aria-label="经历记录视图">
        <button aria-current={!stewardOpen ? 'page' : undefined} onClick={() => { setStewardOpen(false); if (!record) window.location.hash = 'experiences'; }}>经历记录</button>
        <button aria-current={stewardOpen ? 'page' : undefined} onClick={() => { setStewardOpen(true); window.location.hash = 'experiences/steward'; }}>AI 管家</button>
      </nav>
      {error && (
        <div className="err experience-message" role="alert">
          {error}
          <button
            className="experience-icon"
            aria-label="关闭错误提示"
            onClick={() => setError("")}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {notice && (
        <div className="ok experience-message" role="status">
          {notice}
          <button
            className="experience-icon"
            aria-label="关闭消息"
            onClick={() => setNotice("")}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {stewardOpen ? <ExperienceSteward state={state}/> : !record ? (
        <>
          <header className="experience-library-title">
            <div>
              <h1>经历记录</h1>
              <p>留下原素材，让每一个发现都有依据。</p>
            </div>
            <span>{total} 条经历 · 本机保存</span>
          </header>
          <form
            className="experience-search"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => loadList());
            }}
          >
            <Search size={18} />
            <input
              aria-label="搜索经历"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索标题、描述或项目"
            />
            <button className="btn" disabled={loading}>
              搜索
            </button>
          </form>
          {items.length ? (
            <div className="experience-library">
              {items.map((r) => (
                <button
                  className="experience-record-row"
                  key={r.id}
                  onClick={() => void run(() => open(r.id))}
                >
                  <div className="experience-record-icon">
                    <FileText size={22} />
                  </div>
                  <div>
                    <h2>{r.title}</h2>
                    <p>{r.note || "尚未填写经历描述"}</p>
                    <div className="experience-row-meta">
                      <span>{r.day}</span>
                      {r.projectName && <span>{r.projectName}</span>}
                      <span>{r.files.length} 个文件</span>
                    </div>
                  </div>
                  <span className="experience-status">
                    {EXPERIENCE_STATUS[r.status]}
                  </span>
                  <ArrowUpRight size={20} />
                </button>
              ))}
              {items.length < total && (
                <button
                  className="btn"
                  disabled={loading}
                  onClick={() => void run(() => loadList(query, true))}
                >
                  加载更多
                </button>
              )}
            </div>
          ) : (
            <section className="experience-library-empty">
              <BookOpen size={42} />
              <h2>{query ? "没有找到这段经历" : "从一段真实经历开始"}</h2>
              <p>
                写下发生了什么，添上照片、练习 PDF 或复盘录音。
                <br />
                左边核对素材，右边看 AI 给出的有据推测。
              </p>
              <button
                className="btn btn-primary"
                onClick={() => setNewOpen(true)}
              >
                <Plus size={18} />
                记录第一段经历
              </button>
              <p className="experience-privacy-note">
                不会读取聊天、推断人生方向，或自动创建行动和原则。
              </p>
            </section>
          )}
        </>
      ) : (
        <>
          <header className="experience-record-header">
            <div>
              <h1>{record.title}</h1>
              <div className="experience-meta">
                <span>
                  <CalendarDays size={17} />
                  {record.day}
                </span>
                <span>
                  <FolderOpen size={17} />
                  {record.projectName || "未关联项目"}
                </span>
                <button
                  onClick={() =>
                    setEdit({ text: record.note, title: record.title })
                  }
                >
                  <Pencil size={16} />
                  <span>{record.note || "补充这次经历的描述"}</span>
                </button>
              </div>
            </div>
            <div className="experience-record-actions">
              <button
                className="experience-icon"
                aria-label="返回经历列表"
                onClick={back}
              >
                <ArrowLeft size={19} />
              </button>
              <button
                className="experience-icon"
                aria-label="删除这条经历"
                onClick={() => setDeleteOpen(true)}
              >
                <Trash2 size={18} />
              </button>
            </div>
          </header>
          <div
            className="experience-mobile-tabs"
            role="group"
            aria-label="经历工作区"
          >
            <button
              aria-pressed={mobileTab === "material"}
              onClick={() => setMobileTab("material")}
            >
              原素材
            </button>
            <button
              aria-pressed={mobileTab === "analysis"}
              onClick={() => setMobileTab("analysis")}
            >
              AI 分析
            </button>
          </div>
          <div
            ref={workspace}
            className={`experience-workspace experience-outline-layout experience-show-${mobileTab}`}
          >
            <section className="experience-panel experience-material">
              <div className="experience-panel-heading">
                <div>
                  <h2>当前引用</h2>
                  <p>点击左侧证据，在这里核对原文。</p>
                </div>
                <button
                  className="btn btn-sm"
                  disabled={loading || busy}
                  onClick={() => fileInput.current?.click()}
                >
                  <Plus size={16} />
                  添加文件
                </button>
                <input
                  hidden
                  ref={fileInput}
                  type="file"
                  multiple
                  accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp,.heic,.heif,.mp3,.m4a,.wav,.webm"
                  onChange={(e) => {
                    const files = [...(e.target.files ?? [])];
                    e.target.value = "";
                    void run(async () => {
                      const r = await upload(record, files, false);
                      setRecord(r);
                      setFileId(r.files.at(-1)?.id ?? "");
                      setPage(1);
                      setQuote("");
                      setActiveSource("");
                      setAnalyzeOpen(true);
                    });
                  }}
                />
              </div>
              <select className="experience-source-select" aria-label="选择当前素材" value={file?.id ?? "__note__"} onChange={e => { setFileId(e.target.value); setPage(1); setActiveSource(""); setQuote(""); }}>
                {record.files.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                <option value="__note__">经历描述</option>
              </select>
              {file ? (
                <>
                  <details className="experience-source-info" open><summary>来源信息与用途 <span>{size(file.bytes)}</span></summary><dl className="experience-source-metadata"><dt>文件名</dt><dd title={file.name}>{file.name}</dd><dt>文件类型</dt><dd>{file.kind === "pdf" ? "PDF" : file.kind === "audio" ? "音频" : file.kind === "image" ? "图片" : "文本"}{file.pages ? ` · ${file.pages} 页` : ""}</dd></dl><div className="experience-file-options">
                    <label>
                      <input
                        type="checkbox"
                        checked={file.personal}
                        disabled={busy || loading}
                        onChange={(e) => {
                          const personal = e.target.checked;
                          void run(async () =>
                            setRecord(
                              await experienceRequest<ExperienceRecord>(
                                "/update",
                                {
                                  id: record.id,
                                  version: record.version,
                                  fileId: file.id,
                                  personal,
                                },
                              ),
                            ),
                          );
                        }}
                      />
                      这是我的个人经历素材
                    </label>
                    <a
                      href={`${experienceFileUrl(record.id, file.id)}&download=1`}
                      download
                    >
                      <Download size={15} />
                      原文件
                    </a>
                  </div>
                  <p className="experience-mini-hint">
                    未勾选时按参考资料处理，其中人物不代表你。
                  </p>
                  </details>
                  {file.kind === "pdf" ? (
                    <ExperiencePdf
                      key={file.id}
                      url={experienceFileUrl(record.id, file.id)}
                      page={page}
                      onPage={(nextPage) => {
                        setQuote("");
                        setActiveSource("");
                        setPage(nextPage);
                      }}
                      quote={quote}
                    />
                  ) : file.kind === "image" ? (
                    <div className="experience-image-preview">
                      {file.mime === "image/heic" && !file.preview ? (
                        <p>HEIC 原文件已保存；分析时生成可读预览。</p>
                      ) : (
                        <img
                          src={experienceFileUrl(
                            record.id,
                            file.id,
                            !!file.preview,
                          )}
                          alt={`${file.name} 原素材预览`}
                        />
                      )}
                    </div>
                  ) : file.kind === "audio" ? (
                    <div className="experience-audio-preview">
                      <FileAudio size={40} />
                      <strong>{file.name}</strong>
                      <ExperienceAudio key={file.id} audioRef={audio} label="原始录音" url={experienceFileUrl(record.id, file.id)} />
                      <p>
                        点击左侧证据定位转录片段；没有时间戳时仅展示全文。
                      </p>
                    </div>
                  ) : (
                    <div className="experience-text-preview">
                      <FileText size={20} />
                      <pre>
                        {record.sources
                          .filter((s) => s.fileId === file.id)
                          .map((s) => s.text)
                          .join("\n\n") ||
                          "素材已保存；请点击更新分析读取文字。"}
                      </pre>
                    </div>
                  )}
                  {file.error && (
                    <div className="experience-file-error" role="status">
                      <strong>{file.name} 尚未读取</strong>
                      <p>{file.error}</p>
                      <button
                        className="btn btn-sm"
                        onClick={() => setAnalyzeOpen(true)}
                      >
                        配置后重试分析
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="experience-text-preview">
                  <FileText size={24} />
                  <p>
                    {record.note ||
                      "还没有素材。添加文件，或补充自己的经历描述。"}
                  </p>
                </div>
              )}
              {quote && <blockquote className="experience-current-quote"><small>当前引用 · {currentSource?.confirmed ? "已核对" : "待核实"}</small><p>{quote}</p></blockquote>}
              {file?.kind !== "audio" && record.files.filter(f => f.kind === "audio").slice(0, 1).map(f => <ExperienceAudio key={f.id} label={f.name} url={experienceFileUrl(record.id, f.id)} />)}
              <details className="experience-extraction">
                <summary>提取内容 <span className="experience-badge">{currentSource?.confirmed ? "已确认" : "待核实"}</span></summary>
                <div className="experience-extraction-heading">
                  <h3>
                    提取内容{" "}
                    <span
                      className={
                        currentSource?.confirmed
                          ? "experience-badge-confirmed"
                          : "experience-badge"
                      }
                    >
                      {currentSource?.confirmed ? "已确认" : "待核实"}
                    </span>
                  </h3>
                  <button
                    className="experience-text-button"
                    disabled={!currentSource || busy}
                    onClick={() =>
                      setEdit({
                        source: currentSource,
                        text: currentSource.text,
                      })
                    }
                  >
                    <Pencil size={15} />
                    纠正文字
                  </button>
                </div>
                {sources.length > 1 && (
                  <select
                    aria-label="选择提取片段"
                    value={currentSource?.id ?? ""}
                    onChange={(e) => setActiveSource(e.target.value)}
                  >
                    {sources.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                )}
                <div
                  className={
                    quote
                      ? "experience-extracted-text highlighted"
                      : "experience-extracted-text"
                  }
                >
                  {currentSource?.text ||
                    "尚无识别文字。分析时会提取；你也可以先补充经历描述。"}
                </div>
                {currentSource && (
                  <p className="experience-mini-hint">
                    {currentSource.method === "user"
                      ? "用户手动记录"
                      : "自动识别内容可能有误"}{" "}
                    ·{" "}
                    {currentSource.confirmed
                      ? "你已核对确认"
                      : "未经确认，引用时会明确标注"}
                  </p>
                )}
              </details>
            </section>
            <section className="experience-panel experience-analysis">
              <details className="experience-material-strip" open><summary><BookOpen size={17} />关联材料 <span>{record.files.length} 个文件</span></summary><div className="experience-file-tabs" role="group" aria-label="原素材文件">{record.files.map(f => <button key={f.id} aria-pressed={file?.id === f.id} className={file?.id === f.id ? "selected" : ""} title={f.name} onClick={() => { setFileId(f.id); setPage(1); setActiveSource(""); setQuote(""); }}>{icon(f.kind, 17)}<span><strong>{f.name}</strong><small>{f.kind === "audio" ? "音频" : f.kind === "pdf" ? "PDF" : f.kind === "image" ? "图片" : "文本"} · {size(f.bytes)}</small></span></button>)}</div></details>
              <details className="experience-analysis-settings">
                <summary>分析设置 <span>参考范围、联网与关联资料</span></summary>
                <div className="experience-analysis-controls">
                  {scopeControls}
                </div>
              <p className="experience-analysis-hint">
                {record.demo
                  ? "演示样例 · 素材、数据与示范分析均为合成，不是你的经历或真实模型结果；不会参与其他经历的 AI 分析。"
                  : "基于所选素材形成推测。请对照原文，不作为诊断或人生定论。"}
              </p>
              {scopeExtra}
              </details>
              {busy && (
                <div className="experience-job" role="status">
                  <LoaderCircle size={20} className="experience-spin" />
                  <div>
                    <strong>{EXPERIENCE_STATUS[record.status]}</strong>
                    <p>{record.progress}</p>
                  </div>
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      void run(async () => {
                        await experienceRequest("/cancel", { id: record.id });
                        setRecord(await getExperience(record.id));
                      })
                    }
                  >
                    <Square size={14} />
                    取消
                  </button>
                </div>
              )}
              {record.error && (
                <div className="experience-file-error" role="alert">
                  <p>{record.error}</p>
                  {record.status === "waiting-config" && (
                    <button
                      className="btn btn-sm"
                      onClick={() =>
                        window.dispatchEvent(
                          new CustomEvent("life-os-nav", {
                            detail: { page: "settings" },
                          }),
                        )
                      }
                    >
                      去设置 AI 接口
                    </button>
                  )}
                  <button
                    className="btn btn-sm"
                    onClick={() => setAnalyzeOpen(true)}
                  >
                    重试
                  </button>
                </div>
              )}
              {report ? (
                <>
                  {(report.stale || report.incomplete) && (
                    <p className="experience-warning">
                      {report.incomplete
                        ? "引用素材已删除，原引用内容已清除，请重新分析。"
                        : "素材或参考经历已变化，此版本仅保留作历史推测，请更新分析。"}
                    </p>
                  )}
                  <ExperienceReviewOverview report={report} />
                  {report.review && <details className="experience-outline-section" open><summary><FileText size={17} />材料中的事实 <span>{report.review.facts.length} 条</span></summary><div className="experience-outline-body">{report.review.facts.map((f, i) => <article className="experience-review-block" key={i}><h4>{f.title}</h4><p>{f.detail}</p><div className="experience-citations">{f.citations.map(citation)}</div></article>)}{!report.review.facts.length && <p>原文依据不足，请补充材料。资料陈述未被独立验证。</p>}</div></details>}
                  <details className="experience-outline-section" open><summary><Sparkles size={17} />AI 推测 <span>{report.findings.length} 条 · 不等于事实</span></summary><div className="experience-outline-body">
                  {report.findings.map((f, index) => (
                    <section className="experience-finding" key={index}>
                      <h3>{f.title} <span className="experience-badge">推测</span></h3>
                      <p>{f.detail}</p>
                      {f.citations[0] && <button className="experience-inline-quote" title={f.citations[0].quote} onClick={() => void run(() => cite(f.citations[0].sourceId, f.citations[0].recordId, f.citations[0].quote))}>{f.citations[0].quote}</button>}
                      <div className="experience-citations">
                        {f.citations.map(citation)}
                      </div>
                    </section>
                  ))}
                  </div></details>
                  <details className="experience-evidence experience-outline-section">
                    <summary>
                      <FileText size={18} />
                      相关证据
                      <span>点击定位原文</span>
                    </summary>
                    {report.findings
                      .flatMap((f) => f.citations)
                      .filter(
                        (c, i, all) =>
                          all.findIndex(
                            (other) =>
                              other.sourceId === c.sourceId &&
                              other.quote === c.quote,
                          ) === i,
                      )
                      .map((c, i) => (
                        <div
                          className="experience-evidence-item"
                          data-source-id={
                            c.recordId === record.id ? c.sourceId : undefined
                          }
                          data-quote={c.quote}
                          key={`${c.sourceId}-${i}`}
                        >
                          {citation(c, i)}
                          <button
                            className="experience-quote"
                            onClick={() =>
                              void run(() =>
                                cite(c.sourceId, c.recordId, c.quote),
                              )
                            }
                          >
                            <span>“</span>
                            {c.quote}
                          </button>
                        </div>
                      ))}
                  </details>
                  <ExperienceReview key={`${record.id}-${report.id}`} record={record} report={report} disabled={busy || loading} citation={citation} onRecord={setRecord} onAnalyze={() => setAnalyzeOpen(true)} />
                  {!!report.external.length && (
                    <details className="experience-external">
                      <summary>
                        公开参考资料 · {report.external.length} 条{" "}
                        <ChevronDown size={16} />
                      </summary>
                      {report.external.map((s, i) => (
                        <div key={i}>
                          <a href={s.url} target="_blank" rel="noreferrer">
                            {s.title}
                            <ArrowUpRight size={14} />
                          </a>
                          <small>
                            {s.mode === "page" ? "已读取网页" : "仅搜索摘要"} ·{" "}
                            {new Date(s.fetchedAt).toLocaleString()}
                          </small>
                          <p>{s.excerpt.slice(0, 400)}</p>
                        </div>
                      ))}
                    </details>
                  )}
                  {!!report.warnings.length && (
                    <details className="experience-external">
                      <summary>
                        本次分析的边界 · {report.warnings.length} 条
                      </summary>
                      {report.warnings.map((w, i) => (
                        <p key={i}>{w}</p>
                      ))}
                    </details>
                  )}
                  <div className="experience-analysis-footer">
                    <label className="experience-history">
                      <History size={15} />
                      <select
                        aria-label="分析版本"
                        value={report.id}
                        onChange={(e) => setReportId(e.target.value)}
                      >
                        {record.reports.map((r, i) => (
                          <option key={r.id} value={r.id}>
                            {i === 0 ? "最新分析" : "历史推测"} ·{" "}
                            {new Date(r.createdAt).toLocaleString("zh-CN", {
                              month: "numeric",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      className="btn btn-primary"
                      disabled={busy || loading}
                      onClick={() => setAnalyzeOpen(true)}
                    >
                      <Sparkles size={17} />
                      更新分析
                    </button>
                    <button
                      className="btn"
                      disabled={loading}
                      onClick={() =>
                        void run(() =>
                          experienceDownload(
                            `/api/experiences/export?id=${record.id}&report=${report.id}`,
                            `${record.title}.md`,
                          ),
                        )
                      }
                    >
                      <Download size={17} />
                      导出 Markdown
                    </button>
                  </div>
                </>
              ) : (
                !busy && (
                  <div className="experience-analysis-empty">
                    <Sparkles size={35} />
                    <h3>让发现回到真实依据</h3>
                    <p>
                      素材和描述已经在本地。AI
                      将区分记录与推测，给出可点击核对的引用，并把不确定的问题留给你确认。
                    </p>
                    <button
                      className="btn btn-primary"
                      disabled={loading}
                      onClick={() => setAnalyzeOpen(true)}
                    >
                      <Sparkles size={18} />
                      分析这次经历
                    </button>
                    <small>
                      点击前确认范围；不会自动写入行动、原则或人格。
                    </small>
                  </div>
                )
              )}
            </section>
          </div>
        </>
      )}
      {newOpen && (
        <Dialog title="记录一段经历" onClose={() => setNewOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(create);
            }}
          >
            <label className="experience-field">
              经历标题
              <input
                autoFocus
                required
                maxLength={100}
                value={draft.title}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, title: e.target.value }))
                }
                placeholder="例如：四级听力复盘"
              />
            </label>
            <div className="experience-form-pair">
              <label className="experience-field">
                日期
                <input
                  type="date"
                  required
                  value={draft.day}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, day: e.target.value }))
                  }
                />
              </label>
              <label className="experience-field">
                关联项目
                <select
                  value={draft.projectId}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, projectId: e.target.value }))
                  }
                >
                  <option value="">不关联项目</option>
                  {state.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="experience-field">
              发生了什么
              <textarea
                value={draft.note}
                maxLength={20000}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, note: e.target.value }))
                }
                placeholder="自己的表现、感受、结果和疑问。资料中的人物不会被当成你。"
              />
            </label>
            <label className="experience-upload">
              <Upload size={24} />
              <strong>添加照片、文档或录音</strong>
              <small>
                每批最多 5 个、合计 50MB；单文件 20MB；PDF 50 页；音频 10 分钟
              </small>
              <input
                type="file"
                multiple
                accept=".pdf,.docx,.txt,.md,.heic,.heif,.png,.jpg,.jpeg,.webp,.mp3,.m4a,.wav,.webm"
                onChange={(e) => setPendingFiles([...(e.target.files ?? [])])}
              />
            </label>
            {pendingFiles.map((f, i) => (
              <p className="experience-pending-file" key={i}>
                {f.name}
                <span>{size(f.size)}</span>
              </p>
            ))}
            {!!pendingFiles.length && (
              <label className="experience-checkbox">
                <input
                  type="checkbox"
                  checked={draft.personal}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, personal: e.target.checked }))
                  }
                />
                这批文件记录的是我的真实经历（否则作为参考资料）
              </label>
            )}
            <div className="experience-new-scope">{scopeControls}</div>
            {scopeExtra}
            <label className="experience-checkbox">
              <input
                type="checkbox"
                checked={newAnalyze}
                onChange={(e) => setNewAnalyze(e.target.checked)}
              />
              上传完成后立即分析一次
            </label>
            <p className="experience-consent">
              {newAnalyze
                ? "所选素材和范围内原文将发给设置中的 AI 服务商。识别能力未配置时，原文件仍会本地保存。"
                : "仅本地保存，不会调用 AI。"}
              不读取聊天或其他人格数据；“联网关闭”仍会调用你配置的云端 AI。
            </p>
            <footer>
              <button
                type="button"
                className="btn"
                onClick={() => setNewOpen(false)}
              >
                取消
              </button>
              <button
                className="btn btn-primary"
                disabled={
                  loading || !draft.title.trim() || pendingFiles.length > 5
                }
              >
                {loading ? (
                  <LoaderCircle size={17} className="experience-spin" />
                ) : (
                  <Check size={17} />
                )}{" "}
                {newAnalyze ? "保存并分析" : "仅保存"}
              </button>
            </footer>
          </form>
        </Dialog>
      )}
      {analyzeOpen && record && (
        <Dialog title="确认这次 AI 分析" onClose={() => setAnalyzeOpen(false)}>
          <p className="experience-consent">
            发送本次素材与所选经历的原文，包括未确认的识别文字（会标注）。只有勾选时才发送关联行动、决策、原则的快照；不发送聊天和历史 AI 结论。经历最多 80 片段 / 6 万字；关联资料最多 20 条，总文字不超过 10 万字。
          </p>
          <div className="experience-new-scope">{scopeControls}</div>
          {scopeExtra}
          <p className="experience-consent">
            “联网关闭”只关闭公开搜索，AI
            仍是云端服务。取消会中止本机请求，但不能撤销服务商已产生的费用。
          </p>
          {!experienceModels().text.apiKey.trim() && (
            <p className="experience-warning">
              尚未配置文字 AI；可先到设置配置，素材不会丢失。
            </p>
          )}
          <footer>
            <button className="btn" onClick={() => setAnalyzeOpen(false)}>
              暂不分析
            </button>
            <button
              className="btn btn-primary"
              disabled={
                loading || busy || (options.web && !options.topic.trim())
              }
              onClick={() => void run(() => triggerAnalysis(record))}
            >
              <Sparkles size={17} />
              确认并分析
            </button>
          </footer>
        </Dialog>
      )}
      {contextEvidence && <Dialog title="本次分析的关联证据快照" onClose={() => setContextEvidence(null)}><h3>{contextEvidence.label}</h3><p className="experience-mini-hint">这是生成时明确选入的记录，不是自动读取的最新数据。</p><blockquote>{contextEvidence.quote}</blockquote><p className="experience-snapshot">{contextEvidence.text}</p></Dialog>}
      {edit && record && (
        <Dialog
          title={edit.source ? "核实与纠正识别文字" : "补充这次经历"}
          onClose={() => setEdit(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(saveEdit);
            }}
          >
            {!edit.source && (
              <label className="experience-field">
                经历标题
                <input
                  required
                  maxLength={100}
                  value={edit.title ?? record.title}
                  onChange={(e) => setEdit({ ...edit, title: e.target.value })}
                />
              </label>
            )}
            {edit.source && (
              <>
                <p className="experience-consent">
                  {edit.source.label} · 原始识别结果保留，纠正内容由你确认。
                </p>
                <details>
                  <summary>原始识别文字</summary>
                  <pre className="experience-original-text">
                    {edit.source.originalText}
                  </pre>
                </details>
              </>
            )}
            <label className="experience-field">
              {edit.source ? "核对后的文字" : "用户描述"}
              <textarea
                required={!!edit.source}
                value={edit.text}
                onChange={(e) => setEdit({ ...edit, text: e.target.value })}
              />
            </label>
            <footer>
              <button
                className="btn"
                type="button"
                onClick={() => setEdit(null)}
              >
                取消
              </button>
              <button className="btn btn-primary" disabled={loading}>
                <Check size={17} />
                保存{edit.source ? "并确认" : ""}
              </button>
            </footer>
          </form>
        </Dialog>
      )}
      {deleteOpen && record && (
        <Dialog title="删除这段经历？" onClose={() => setDeleteOpen(false)}>
          <p>
            「{record.title}
            」的原文件、识别文字和分析版本将从本机删除。其他经历里的相关引用内容也会清除，标记为依据不完整。
          </p>
          <p className="experience-consent">
            本机导入旧经历备份会跳过这条记录；已复制到外部的旧备份无法远程清除。
          </p>
          <footer>
            <button className="btn" onClick={() => setDeleteOpen(false)}>
              保留
            </button>
            <button
              className="btn btn-danger"
              disabled={loading}
              onClick={() =>
                void run(async () => {
                  await experienceRequest("/delete", {
                    id: record.id,
                    version: record.version,
                  });
                  setDeleteOpen(false);
                  back();
                })
              }
            >
              <Trash2 size={16} />
              确认删除
            </button>
          </footer>
        </Dialog>
      )}
      {backupOpen && (
        <Dialog
          title="经历库完整备份"
          onClose={() => {
            setBackupOpen(false);
            if (preview)
              void experienceRequest("/import-cancel", {
                token: preview.token,
              });
            setPreview(null);
          }}
        >
          <p>
            包含所有经历、原文件、识别文字、纠正记录与分析版本；不含 API
            Key、聊天或其他模块。可复制到其他电脑恢复。
          </p>
          <p className="experience-consent">
            ZIP 最大
            200MB。导入先预览，再合并；相同经历保留当前版本，本机已删除记录默认跳过。与设置中的
            SQLite 快照不同，此备份才包含原素材。
          </p>
          <div className="experience-backup-actions">
            <button
              className="btn btn-primary"
              disabled={loading || busy}
              onClick={() =>
                void run(() =>
                  experienceDownload(
                    "/api/experiences/backup",
                    `life-os-experiences-${localDay()}.zip`,
                  ),
                )
              }
            >
              <Download size={17} />
              下载完整备份
            </button>
            <button
              className="btn"
              disabled={loading || busy}
              onClick={() => importInput.current?.click()}
            >
              <Upload size={17} />
              选择备份并预览
            </button>
            <input
              hidden
              ref={importInput}
              type="file"
              accept=".zip"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f)
                  void run(async () => {
                    if (preview)
                      await experienceRequest("/import-cancel", {
                        token: preview.token,
                      });
                    setPreview(
                      await experienceRequest<RestorePreview>(
                        "/import-preview",
                        f,
                      ),
                    );
                  });
              }}
            />
          </div>
          {preview && (
            <section className="experience-import-preview">
              <h3>将新增 {preview.added} 条经历</h3>
              <p>
                保留当前冲突 {preview.conflicts} 条 · 跳过本机已删{" "}
                {preview.deleted} 条 · 文件校验 {preview.files} 个
              </p>
              <ul>
                {preview.titles.slice(0, 20).map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
              <p className="experience-consent">
                不会覆盖现有经历，也不会自动调用 AI。预览有效期 5 分钟。
              </p>
              <button
                className="btn btn-primary"
                disabled={loading || !preview.added}
                onClick={() =>
                  void run(async () => {
                    const result = await experienceRequest<{ added: number }>(
                      "/import",
                      { token: preview.token, confirmed: true },
                    );
                    setPreview(null);
                    setBackupOpen(false);
                    setNotice(`已合并 ${result.added} 条经历，当前内容未覆盖`);
                    await loadList();
                  })
                }
              >
                确认合并导入
              </button>
            </section>
          )}
        </Dialog>
      )}
    </div>
  );
}
