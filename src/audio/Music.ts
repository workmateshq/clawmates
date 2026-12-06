/**
 * Background music. Any mp3 dropped in src/music plays (one per game, in
 * turn, looping), like Hoopmates. Until there are some, a soft music-box loop
 * is synthesised: a cute pentatonic tune over I-vi-IV-V.
 */
const files = import.meta.glob('../music/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const TRACKS = Object.keys(files).sort().map((k) => files[k]);

const LEVEL = 0.45;
let muted = false;
let idx = -1;
let el: HTMLAudioElement | null = null;

// --- the built-in music box ---------------------------------------------------------------
let box: { ctx: AudioContext; gain: GainNode; timer: number } | null = null;
const CHORDS = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]];
const TUNE = [72, 76, 79, 76, 74, 72, 74, 76, 72, 69, 72, 74, 76, 79, 81, 79,
  77, 76, 74, 72, 74, 76, 74, 72, 71, 72, 74, 79, 76, 74, 72, -1];
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

function startBox() {
  if (box) return;
  const ctx = new AudioContext();
  const gain = ctx.createGain();
  gain.gain.value = muted ? 0 : 0.12;
  gain.connect(ctx.destination);
  const bell = (f: number, t: number, v: number, d = 1.2) => {
    for (const [r, a] of [[1, 1], [2, 0.3], [3.01, 0.12]]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * r;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(v * a, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d / r);
      o.connect(g).connect(gain); o.start(t); o.stop(t + d + 0.05);
    }
  };
  const STEP = 0.24;
  let step = 0, next = ctx.currentTime + 0.1;
  const tick = () => {
    while (next < ctx.currentTime + 0.4) {
      const n = TUNE[step % TUNE.length];
      if (n > 0) bell(hz(n), next, 0.32);
      if (step % 8 === 0) {
        const ch = CHORDS[Math.floor(step / 8) % CHORDS.length];
        bell(hz(ch[0] - 12), next, 0.22, 2.2);
        ch.forEach((m, i) => bell(hz(m), next + STEP * (2 + i), 0.1, 1.4));
      }
      step++; next += STEP;
    }
  };
  box = { ctx, gain, timer: window.setInterval(tick, 100) };
  tick();
}

function stopBox() {
  if (!box) return;
  const b = box; box = null;
  b.gain.gain.setTargetAtTime(0, b.ctx.currentTime, 0.3);
  setTimeout(() => { clearInterval(b.timer); void b.ctx.close(); }, 1200);
}

export const Music = {
  setMuted(m: boolean) {
    muted = m;
    if (el) el.muted = m;
    if (box) box.gain.gain.setTargetAtTime(m ? 0 : 0.12, box.ctx.currentTime, 0.1);
  },
  /** a game is starting */
  start() {
    if (!TRACKS.length) { startBox(); return; }
    el?.pause();
    idx = (idx + 1) % TRACKS.length;
    el = new Audio(TRACKS[idx]);
    el.loop = true; el.volume = LEVEL; el.muted = muted;
    void el.play().catch(() => { /* no gesture yet */ });
  },
  stop() {
    stopBox();
    el?.pause(); el = null;
  },
};
