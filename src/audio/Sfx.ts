/**
 * Claw machine sounds, all synthesised with Web Audio: no samples.
 *
 * The machinery is modelled the way a real one sounds:
 *  - a gantry motor is a small DC gear motor: a buzzy fundamental from the
 *    brushes, a gear whine several octaves up, commutator hiss, and a rattle
 *    from the gear train. It spins up and down with the trolley's speed (so the
 *    pitch slides when it starts, stops and changes direction).
 *  - the winch is a different motor with more whine and the zip of the cable
 *    paying out over the drum; it labours (drops pitch) when it's lifting.
 *  - the claw closing is a solenoid: a hard low thunk plus a metallic clank;
 *    opening is a softer clack with the prong springs twanging.
 *  - relays click when a motor starts or stops; limit switches tick at the ends.
 * Everything plays through a small room reverb, like it's in a real arcade.
 */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let verb: ConvolverNode | null = null;
let verbIn: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let sfxOn = true;

function ac() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = sfxOn ? 0.9 : 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
    master.connect(comp).connect(ctx.destination);
    // a small, bright room: an arcade with a low ceiling
    const len = Math.floor(ctx.sampleRate * 0.9);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (i < 80 ? i / 80 : 1);
    }
    verb = ctx.createConvolver();
    verb.buffer = ir;
    verbIn = ctx.createGain();
    verbIn.gain.value = 0.16;
    verbIn.connect(verb).connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  }
  return ctx;
}

export function unlockAudio() {
  const go = () => { const c = ac(); if (c.state === 'suspended') void c.resume(); };
  addEventListener('pointerdown', go, { once: false });
  addEventListener('keydown', go, { once: false });
}

export function setSfxOn(on: boolean) {
  sfxOn = on;
  if (master && ctx) master.gain.setTargetAtTime(on ? 0.9 : 0, ctx.currentTime, 0.05);
}

/** connect a node to the mix, with a little reverb */
function out(n: AudioNode, pan = 0, wet = 1) {
  const c = ac();
  const p = c.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, pan));
  n.connect(p);
  p.connect(master!);
  const s = c.createGain();
  s.gain.value = wet;
  p.connect(s).connect(verbIn!);
  return p;
}

function noise(loop = false) {
  const c = ac();
  const s = c.createBufferSource();
  s.buffer = noiseBuf;
  s.loop = loop;
  s.playbackRate.value = 0.8 + Math.random() * 0.4;
  return s;
}

/** an enveloped oscillator */
function blip(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, pan = 0, at = 0, wet = 1) {
  const c = ac(), t = c.currentTime + at;
  const o = c.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); out(g, pan, wet);
  o.start(t); o.stop(t + dur + 0.02);
}

/** a burst of filtered noise */
function hiss(type: BiquadFilterType, freq: number, q: number, dur: number, vol: number, pan = 0, at = 0, attack = 0.002) {
  const c = ac(), t = c.currentTime + at;
  const n = noise();
  const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  n.connect(f).connect(g); out(g, pan);
  n.start(t); n.stop(t + dur + 0.02);
}

/** struck metal: a few inharmonic partials that ring and die */
function clank(base: number, vol: number, pan = 0, at = 0, dur = 0.22) {
  for (const [r, v, d] of [[1, 1, 1], [2.32, 0.6, 0.7], [3.48, 0.42, 0.55], [5.1, 0.25, 0.4]]) {
    blip('sine', base * r, base * r * 0.995, dur * d, vol * v, pan, at);
  }
}

// --- one-shots -----------------------------------------------------------------------------

export const Sfx = {
  /** a relay clicking over */
  relay(pan = 0, vol = 1) {
    hiss('highpass', 2500, 0.7, 0.012, 0.22 * vol, pan);
    blip('square', 1800, 900, 0.01, 0.05 * vol, pan);
  },
  /** a limit switch at the end of a rail */
  limit(pan = 0, vol = 1) {
    hiss('bandpass', 3200, 3, 0.02, 0.18 * vol, pan);
    blip('sine', 2400, 2000, 0.03, 0.05 * vol, pan);
  },
  /** the solenoid pulls the prongs shut: thunk + clank */
  close(pan = 0, vol = 1) {
    blip('sine', 92, 40, 0.16, 0.5 * vol, pan);
    hiss('lowpass', 600, 0.8, 0.06, 0.35 * vol, pan);
    clank(1180, 0.07 * vol, pan, 0.008);
    hiss('bandpass', 1600, 2, 0.05, 0.12 * vol, pan, 0.006);
  },
  /** the prongs spring open */
  open(pan = 0, vol = 1) {
    blip('sine', 140, 80, 0.08, 0.22 * vol, pan);
    clank(1420, 0.04 * vol, pan, 0.004, 0.14);
    // spring twang
    const c = ac(), t = c.currentTime + 0.01;
    const o = c.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(420, t);
    const lfo = c.createOscillator(); lfo.frequency.value = 38;
    const lg = c.createGain(); lg.gain.value = 24;
    lfo.connect(lg).connect(o.frequency);
    const g = c.createGain();
    g.gain.setValueAtTime(0.05 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(g); out(g, pan);
    o.start(t); lfo.start(t); o.stop(t + 0.4); lfo.stop(t + 0.4);
  },
  /** the winch hits its top stop */
  topStop(pan = 0, vol = 1) {
    blip('sine', 70, 50, 0.12, 0.3 * vol, pan);
    clank(820, 0.035 * vol, pan, 0.004, 0.16);
  },
  /** a coin dropping into the mech, then the credit beep */
  coin() {
    clank(3150, 0.06, 0.4, 0, 0.3);
    clank(3900, 0.045, 0.4, 0.11, 0.25);
    hiss('bandpass', 5000, 4, 0.06, 0.05, 0.4, 0.16);
    blip('square', 1046, 1046, 0.09, 0.05, 0, 0.32, 0.4);
    blip('square', 1568, 1568, 0.14, 0.05, 0, 0.42, 0.4);
  },
  /** a plush bumping into something: a soft thump */
  thump(vol: number, pan = 0) {
    const v = Math.min(1, vol);
    if (v < 0.04) return;
    hiss('lowpass', 260 + v * 300, 0.7, 0.09 + v * 0.06, 0.28 * v, pan, 0, 0.006);
    blip('sine', 110, 60, 0.08, 0.12 * v, pan);
  },
  /** a prize drops down the chute and thumps the flap */
  prize(pan = 0) {
    hiss('lowpass', 380, 0.7, 0.18, 0.4, pan, 0.05, 0.01);
    blip('sine', 120, 55, 0.18, 0.3, pan, 0.06);
    clank(600, 0.05, pan, 0.25, 0.2);
    // the machine's win jingle: a bright little bell run
    const notes = [1046.5, 1318.5, 1568, 2093, 1568, 2093, 2637];
    notes.forEach((f, i) => {
      blip('triangle', f, f, 0.28, 0.07, 0, 0.42 + i * 0.085, 0.8);
      blip('sine', f * 2, f * 2, 0.18, 0.025, 0, 0.42 + i * 0.085, 0.8);
    });
  },
  /** someone else won one: a shorter jingle */
  prizeOther(pan = 0) {
    hiss('lowpass', 380, 0.7, 0.16, 0.25, pan, 0.05, 0.01);
    [1318.5, 1568, 2093].forEach((f, i) => blip('triangle', f, f, 0.2, 0.035, pan, 0.3 + i * 0.08, 0.8));
  },
  /** it slipped out: a sad little boop */
  aww() {
    blip('triangle', 523, 392, 0.22, 0.06, 0, 0, 0.5);
    blip('triangle', 392, 262, 0.4, 0.06, 0, 0.2, 0.5);
  },
  /** the aim timer's last seconds */
  tick(last = false) {
    blip('square', last ? 1320 : 990, last ? 1320 : 990, last ? 0.2 : 0.06, 0.035, 0, 0, 0.3);
  },
  /**
   * GO!: a bubbly "bwoop" up, a happy two-note chirp, then a twinkly
   * music-box chord with sparkles drifting up on top. Louder than the rest:
   * it's the start of the round.
   */
  go() {
    // bwoop: a quick rising bubble with a little octave shimmer
    blip('sine', 420, 1260, 0.14, 0.2, 0, 0, 0.3);
    blip('triangle', 840, 2520, 0.1, 0.05, 0, 0.01, 0.3);
    // chirp-chirp: two bright notes, a fourth apart, like "yay!"
    for (const [f, at] of [[1318.5, 0.13], [1760, 0.23]] as const) {
      blip('triangle', f, f, 0.16, 0.16, 0, at, 0.6);
      blip('sine', f * 2, f * 2, 0.1, 0.05, 0, at, 0.6);
      blip('sine', f * 1.01, f * 1.01, 0.12, 0.05, 0, at + 0.005, 0.6);   // a slight detune: soft and sweet
    }
    // the music-box chord (A major, high), each note a hair after the last
    [1760, 2217.5, 2637, 3520].forEach((f, i) => {
      blip('sine', f, f, 0.9 - i * 0.12, 0.11 - i * 0.015, (i - 1.5) * 0.25, 0.34 + i * 0.03, 1);
      blip('triangle', f * 3, f * 3, 0.25, 0.018, (i - 1.5) * 0.25, 0.34 + i * 0.03, 1);
    });
    // sparkles drifting up
    [3136, 3951, 4699, 5274, 6272, 5588].forEach((f, i) => blip('sine', f, f * 1.02, 0.1, 0.035, i % 2 ? 0.45 : -0.45, 0.4 + i * 0.05, 1));
  },
  /** the round's over */
  end() {
    [784, 659, 784, 1046.5].forEach((f, i) => blip('triangle', f, f, 0.3, 0.06, 0, i * 0.14, 0.6));
  },
  ui() { blip('sine', 1200, 1500, 0.05, 0.04, 0, 0, 0.2); },
};

// --- continuous motors -----------------------------------------------------------------------

/**
 * One DC gear motor. `set(speed, load)` every frame: speed 0..1, load 0..1
 * (lifting a prize). The rotor has inertia, so the pitch glides.
 */
export class Motor {
  private osc: OscillatorNode;
  private osc2: OscillatorNode;
  private whine: OscillatorNode;
  private vib: OscillatorNode;
  private hissSrc: AudioBufferSourceNode;
  private rattle: OscillatorNode;
  private gain: GainNode;
  private whineGain: GainNode;
  private hissGain: GainNode;
  private pan: StereoPannerNode;
  private rpm = 0;
  private on = false;

  /**
   * base: motor fundamental at full speed (Hz); whineRatio: gear mesh pitch
   * over the fundamental; vol: how loud it is (yours is louder than the rest).
   */
  constructor(private base: number, private whineRatio: number, private vol: number, zip = false) {
    const c = ac();
    this.gain = c.createGain(); this.gain.gain.value = 0;
    this.pan = out(this.gain, 0, 0.6) as StereoPannerNode;
    // brushes: a buzzy saw plus a hollow square an octave up, darkened
    this.osc = c.createOscillator(); this.osc.type = 'sawtooth';
    this.osc2 = c.createOscillator(); this.osc2.type = 'square';
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; lp.Q.value = 0.9;
    const g2 = c.createGain(); g2.gain.value = 0.35;
    this.osc.connect(lp); this.osc2.connect(g2).connect(lp);
    // gear-train rattle: amplitude wobble on the body of the sound
    const body = c.createGain(); body.gain.value = 0.7;
    this.rattle = c.createOscillator(); this.rattle.type = 'triangle';
    const rg = c.createGain(); rg.gain.value = 0.3;
    this.rattle.connect(rg).connect(body.gain);
    lp.connect(body).connect(this.gain);
    // gear whine, with a slight wobble from gear runout
    this.whine = c.createOscillator(); this.whine.type = 'sine';
    this.vib = c.createOscillator(); this.vib.frequency.value = 7;
    const vg = c.createGain(); vg.gain.value = 9;
    this.vib.connect(vg).connect(this.whine.frequency);
    this.whineGain = c.createGain(); this.whineGain.gain.value = 0;
    this.whine.connect(this.whineGain).connect(this.gain);
    // commutator hiss (and, on the winch, the cable zipping over the drum)
    this.hissSrc = noise(true);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = zip ? 2600 : 4800; bp.Q.value = zip ? 1.6 : 0.9;
    this.hissGain = c.createGain(); this.hissGain.gain.value = 0;
    this.hissSrc.connect(bp).connect(this.hissGain).connect(this.gain);
    for (const o of [this.osc, this.osc2, this.whine, this.vib, this.rattle]) o.start();
    this.hissSrc.start();
  }

  /** speed 0..1; load 0..1 (labouring); pan -1..1 */
  set(speed: number, load = 0, pan = 0, dt = 1 / 60) {
    const c = ac(), t = c.currentTime;
    // the rotor spins up fast and coasts down a little slower
    const k = speed > this.rpm ? 9 : 6;
    this.rpm += (speed - this.rpm) * Math.min(1, dt * k);
    const r = this.rpm;
    const running = r > 0.02;
    if (running !== this.on) { this.on = running; Sfx.relay(pan, this.vol); }
    const f = this.base * (0.18 + 0.82 * r) * (1 - load * 0.12);
    this.osc.frequency.setTargetAtTime(f, t, 0.02);
    this.osc2.frequency.setTargetAtTime(f * 2.01, t, 0.02);
    this.whine.frequency.setTargetAtTime(f * this.whineRatio, t, 0.02);
    this.rattle.frequency.setTargetAtTime(Math.max(4, f / 6), t, 0.03);
    const level = running ? (0.06 + 0.1 * r) * this.vol * (1 + load * 0.25) : 0;
    this.gain.gain.setTargetAtTime(level, t, 0.03);
    this.whineGain.gain.setTargetAtTime(0.18 + 0.25 * r, t, 0.05);
    this.hissGain.gain.setTargetAtTime(0.25 * r, t, 0.05);
    this.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.05);
  }

  stop() {
    const c = ac();
    this.gain.gain.setTargetAtTime(0, c.currentTime, 0.05);
  }
}

/** an arcade's low background hum (lights, other machines), very quiet */
let humStarted = false;
export function startHum() {
  if (humStarted) return;
  humStarted = true;
  const c = ac();
  const n = noise(true);
  const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320;
  const g = c.createGain(); g.gain.value = 0.035;
  n.connect(f).connect(g).connect(master!);
  n.start();
  const o = c.createOscillator(); o.frequency.value = 100;
  const og = c.createGain(); og.gain.value = 0.006;
  o.connect(og).connect(master!);
  o.start();
}
