import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw, VolumeX } from "lucide-react";
import { setNonCriticalAudioSuppressed } from "@/data/audio-map";

const clockText = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** Ролик видеозвонка. Сам включается только после «Ответить»; на паузе смены стоит. */
export default function VideoClip({ src, poster, autoPlay, frozen, muted, onPlaying }: {
  src: string;
  poster?: string;
  autoPlay: boolean;
  frozen: boolean;
  muted: boolean;
  onPlaying: (playing: boolean) => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const resume = useRef(autoPlay);
  const [view, setView] = useState({ playing: false, time: 0, total: 0 });
  const update = () => {
    const video = ref.current;
    if (video) setView({ playing: !video.paused && !video.ended, time: video.currentTime, total: video.duration || 0 });
  };
  const play = () => ref.current?.play().catch(() => undefined);
  /** Без запуска ролика кадр не рисуется: сдвиг на долю секунды показывает первый. */
  const showFirstFrame = () => {
    const video = ref.current;
    if (video && !autoPlay && video.paused && video.currentTime === 0) video.currentTime = 0.1;
    update();
  };

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (frozen) {
      resume.current = !video.paused;
      video.pause();
    } else if (resume.current) {
      resume.current = false;
      play();
    }
  }, [frozen]);

  useEffect(() => {
    setNonCriticalAudioSuppressed(view.playing);
    onPlaying(view.playing);
  }, [view.playing]);

  useEffect(() => () => {
    setNonCriticalAudioSuppressed(false);
    onPlaying(false);
  }, []);

  return (
    <div className="sd-video">
      <div className="sd-frame">
        <video ref={ref} src={src} poster={poster} muted={muted} playsInline preload="metadata" onPlay={update} onPause={update} onEnded={update} onTimeUpdate={update} onLoadedMetadata={showFirstFrame} />
        {muted && <span className="sd-muted"><VolumeX />Звук выключен</span>}
      </div>
      <div className="sd-row">
        <button type="button" className="sd-btn sd-primary sd-square" disabled={frozen} aria-label={view.playing ? "Пауза ролика" : "Смотреть"} onClick={() => (view.playing ? ref.current?.pause() : play())} data-testid="video-play">
          {view.playing ? <Pause /> : <Play />}
        </button>
        <button type="button" className="sd-btn" disabled={frozen} onClick={() => { if (ref.current) ref.current.currentTime = 0; play(); }}>
          <RotateCcw />Сначала
        </button>
        <span className="sd-ln sd-grow"><i style={{ width: `${view.total ? (view.time / view.total) * 100 : 0}%` }} /></span>
        <span className="sd-n">{clockText(view.time)} из {clockText(view.total)}</span>
      </div>
    </div>
  );
}
