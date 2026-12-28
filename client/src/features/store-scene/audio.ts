/** Звук зала: гул, голоса обращений и шаги подходящего человека. */
export type Sound = Pick<HTMLAudioElement, "play" | "pause"> & { loop: boolean; volume: number; currentTime: number; paused: boolean; onended: unknown };

export function createHallAudio(urls: Record<string, string>, make: (url: string) => Sound) {
  const cache = new Map<string, Sound>();
  let ctx: AudioContext | null = null;
  const get = (k: string) => {
    let a = cache.get(k);
    if (!a) { a = make(urls[k]); cache.set(k, a); }
    return a;
  };
  const start = (a: Sound) => { a.play()?.catch(() => { /* браузер не даёт звук до первого нажатия */ }); };
  return {
    loop(k: string, volume: number) {
      const a = get(k);
      a.loop = true;
      a.volume = volume;
      if (a.paused) start(a);
    },
    once(k: string) {
      const a = get(k);
      a.currentTime = 0;
      a.volume = 1;
      start(a);
    },
    playing: (k: string) => { const a = cache.get(k); return !!a && !a.paused; },
    hush(k?: string) { for (const [name, a] of Array.from(cache)) if (!k || name === k) a.pause(); },
    steps() {
      if (typeof AudioContext === "undefined") return;
      const x = (ctx ??= new AudioContext());
      [0, 0.27, 0.56].forEach((d, n) => {
        const o = x.createOscillator(), g = x.createGain();
        o.frequency.setValueAtTime(120 - n * 8, x.currentTime + d);
        o.frequency.exponentialRampToValueAtTime(48, x.currentTime + d + 0.09);
        g.gain.setValueAtTime(0.22 + 0.08 * n, x.currentTime + d);
        g.gain.exponentialRampToValueAtTime(0.001, x.currentTime + d + 0.13);
        o.connect(g).connect(x.destination);
        o.start(x.currentTime + d);
        o.stop(x.currentTime + d + 0.15);
      });
    },
    dispose() {
      for (const a of Array.from(cache.values())) { a.pause(); a.onended = null; }
      cache.clear();
      void ctx?.close().catch(() => {});
      ctx = null;
    },
  };
}
