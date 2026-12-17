import { useRef, useState, type RefObject } from "react";
import { Pause, Play, Volume2, VolumeX } from "lucide-react";

const time = (seconds: number) => Number.isFinite(seconds) ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}` : "—";

/** Controls read the original audio element, never a decorative waveform. */
export default function ExperienceAudio({ url, label, audioRef }: { url: string; label: string; audioRef?: RefObject<HTMLAudioElement | null> }) {
  const localRef = useRef<HTMLAudioElement>(null);
  const ref = audioRef ?? localRef;
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(NaN);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState("");
  return <div className="experience-audio-player">
    <audio ref={ref} preload="metadata" src={url} onLoadedMetadata={e => setDuration(e.currentTarget.duration)} onDurationChange={e => setDuration(e.currentTarget.duration)} onTimeUpdate={e => setPosition(e.currentTarget.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} onError={() => setError("音频无法播放，请下载原文件核对。")} />
    <div className="experience-audio-label" title={label}>{label}</div>
    <div className="experience-audio-controls">
      <button type="button" className="experience-audio-play" aria-label={playing ? "暂停录音" : "播放录音"} disabled={!!error} onClick={() => { const element = ref.current; if (!element) return; if (element.paused) void element.play().catch(() => setError("暂时无法播放，请检查原文件。")); else element.pause(); }}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
      <input type="range" aria-label="音频进度" min={0} max={Number.isFinite(duration) ? duration : 0} step={0.1} value={position} disabled={!Number.isFinite(duration) || !!error} onChange={e => { if (ref.current) ref.current.currentTime = Number(e.target.value); }} />
      <button type="button" className="experience-icon" aria-label={muted ? "取消静音" : "静音"} onClick={() => { if (ref.current) { ref.current.muted = !ref.current.muted; setMuted(ref.current.muted); } }}>{muted ? <VolumeX size={16} /> : <Volume2 size={16} />}</button>
    </div>
    <div className="experience-audio-meta"><span>{time(position)} / {time(duration)}</span><select aria-label="播放速度" defaultValue="1" onChange={e => { if (ref.current) ref.current.playbackRate = Number(e.target.value); }}><option value="1">1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option><option value="2">2×</option></select></div>
    {error && <p role="alert" className="experience-mini-hint">{error}</p>}
  </div>;
}
