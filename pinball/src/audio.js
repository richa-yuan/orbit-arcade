/**
 * NEON Pinball — procedural Web Audio sound design.
 * Every effect is synthesised in the browser: no audio files to download.
 */
export function createAudio() {
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let muted = false;
  const VOLUME = 0.5;

  function ensure() {
    try {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = muted ? 0 : VOLUME;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.knee.value = 22;
        comp.ratio.value = 5;
        comp.attack.value = 0.003;
        comp.release.value = 0.18;
        master.connect(comp);
        comp.connect(ctx.destination);

        noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        let last = 0;
        for (let i = 0; i < data.length; i++) {
          const white = Math.random() * 2 - 1;
          last = (last + 0.035 * white) / 1.035;
          data[i] = white * 0.72 + last * 3.2;
        }
      }
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    } catch (err) {
      return null;
    }
  }

  function play(fn) {
    if (muted) return;
    const c = ensure();
    if (!c) return;
    try {
      fn(c, c.currentTime);
    } catch (err) {
      // Audio is an enhancement; never let a blocked audio context break gameplay.
    }
  }

  function tone(c, t, opts) {
    const {
      freq,
      to = freq,
      dur = 0.12,
      type = 'sine',
      gain = 0.15,
      delay = 0,
      attack = 0.006,
    } = opts;
    const osc = c.createOscillator();
    const g = c.createGain();
    const start = t + delay;
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), start);
    if (to !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + dur);
    }
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), start + Math.min(attack, dur * 0.5));
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(start);
    osc.stop(start + dur + 0.04);
  }

  function noise(c, t, opts) {
    const {
      dur = 0.1,
      gain = 0.1,
      delay = 0,
      from = 1200,
      to = from,
      q = 0.8,
      type = 'lowpass',
    } = opts;
    if (!noiseBuf) return;
    const src = c.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const filter = c.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    const start = t + delay;
    filter.frequency.setValueAtTime(Math.max(30, from), start);
    if (to !== from) filter.frequency.exponentialRampToValueAtTime(Math.max(30, to), start + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gain, start + Math.min(0.012, dur * 0.35));
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(start);
    src.stop(start + dur + 0.04);
  }

  function arp(c, t, notes, spacing, dur, gain, type = 'triangle') {
    notes.forEach((freq, i) => {
      tone(c, t, { freq, dur, type, gain, delay: i * spacing, attack: 0.008 });
    });
  }

  return {
    unlock() {
      ensure();
    },

    setMuted(value) {
      muted = !!value;
      if (ctx && master) {
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.setTargetAtTime(muted ? 0 : VOLUME, ctx.currentTime, 0.02);
      }
      return muted;
    },

    isMuted() {
      return muted;
    },

    click() {
      play((c, t) => {
        tone(c, t, { freq: 620, to: 500, dur: 0.035, type: 'triangle', gain: 0.04 });
      });
    },

    start() {
      play((c, t) => {
        arp(c, t, [392, 523.25, 659.25, 783.99, 1046.5, 1318.5], 0.065, 0.3, 0.105, 'triangle');
        tone(c, t, { freq: 98, to: 146.8, dur: 0.55, type: 'sine', gain: 0.12 });
        noise(c, t, { dur: 0.45, gain: 0.055, from: 380, to: 3200, type: 'bandpass', q: 0.9 });
      });
    },

    flipper(side) {
      play((c, t) => {
        const base = side < 0 ? 122 : 138;
        tone(c, t, { freq: base, to: 62, dur: 0.075, type: 'sine', gain: 0.22 });
        tone(c, t, { freq: base * 2.1, to: base * 1.2, dur: 0.045, type: 'triangle', gain: 0.07 });
        noise(c, t, { dur: 0.04, gain: 0.06, from: 2100, to: 650, type: 'bandpass', q: 0.8 });
      });
    },

    bumper(i = 0) {
      play((c, t) => {
        const base = [523.25, 659.25, 783.99][i % 3];
        tone(c, t, { freq: base, to: base * 1.85, dur: 0.105, type: 'triangle', gain: 0.17 });
        tone(c, t, { freq: base * 2, to: base * 2.8, dur: 0.06, type: 'sine', gain: 0.07, delay: 0.008 });
        noise(c, t, { dur: 0.038, gain: 0.055, from: 3600, to: 1100, type: 'bandpass', q: 0.9 });
      });
    },

    sling(side = -1) {
      play((c, t) => {
        const base = side < 0 ? 176 : 208;
        tone(c, t, { freq: base, to: base * 0.52, dur: 0.11, type: 'triangle', gain: 0.14 });
        noise(c, t, { dur: 0.075, gain: 0.1, from: 1700, to: 380, type: 'bandpass', q: 0.7 });
      });
    },

    target() {
      play((c, t) => {
        tone(c, t, { freq: 920, to: 1240, dur: 0.08, type: 'triangle', gain: 0.13 });
        tone(c, t, { freq: 1480, dur: 0.2, type: 'sine', gain: 0.075, delay: 0.014 });
        noise(c, t, { dur: 0.03, gain: 0.05, from: 4200, to: 1600, type: 'bandpass', q: 1 });
      });
    },

    lane(i = 0) {
      play((c, t) => {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        const f = notes[i % 4];
        tone(c, t, { freq: f, dur: 0.17, type: 'sine', gain: 0.12 });
        tone(c, t, { freq: f * 2, dur: 0.1, type: 'sine', gain: 0.035, delay: 0.008 });
      });
    },

    jackpot() {
      play((c, t) => {
        arp(c, t, [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568], 0.06, 0.34, 0.115, 'triangle');
        tone(c, t, { freq: 130.8, to: 196, dur: 0.45, type: 'sine', gain: 0.11 });
        noise(c, t, { dur: 0.42, gain: 0.035, from: 3200, to: 8500, type: 'highpass', q: 0.6 });
      });
    },

    orbit() {
      play((c, t) => {
        arp(c, t, [659.25, 880, 1174.66, 1568], 0.055, 0.26, 0.095, 'triangle');
        noise(c, t, { dur: 0.28, gain: 0.05, from: 700, to: 3600, type: 'bandpass', q: 1.1 });
      });
    },

    launch(power = 0.7) {
      play((c, t) => {
        noise(c, t, { dur: 0.32, gain: 0.1, from: 260, to: 1500 + power * 1700, type: 'bandpass', q: 0.8 });
        tone(c, t, { freq: 90, to: 125 + power * 190, dur: 0.28, type: 'sawtooth', gain: 0.055 });
        tone(c, t, { freq: 180, to: 250 + power * 250, dur: 0.24, type: 'triangle', gain: 0.055, delay: 0.02 });
        noise(c, t, { dur: 0.05, gain: 0.08, from: 1700, to: 500, type: 'bandpass', q: 0.7, delay: 0.02 });
      });
    },

    drain() {
      play((c, t) => {
        tone(c, t, { freq: 280, to: 68, dur: 0.48, type: 'sawtooth', gain: 0.075 });
        tone(c, t, { freq: 185, to: 55, dur: 0.54, type: 'triangle', gain: 0.11 });
        noise(c, t, { dur: 0.3, gain: 0.065, from: 560, to: 140, type: 'lowpass', q: 0.7 });
      });
    },

    save() {
      play((c, t) => {
        arp(c, t, [659.25, 987.77, 1318.5, 1975.5], 0.06, 0.34, 0.1, 'sine');
        noise(c, t, { dur: 0.35, gain: 0.045, from: 4200, to: 9200, type: 'highpass', q: 0.6 });
      });
    },

    kick() {
      play((c, t) => {
        tone(c, t, { freq: 130, to: 620, dur: 0.17, type: 'sawtooth', gain: 0.105 });
        tone(c, t, { freq: 92, to: 58, dur: 0.13, type: 'sine', gain: 0.16 });
        noise(c, t, { dur: 0.13, gain: 0.12, from: 1500, to: 420, type: 'bandpass', q: 0.7 });
      });
    },

    nudge() {
      play((c, t) => {
        noise(c, t, { dur: 0.055, gain: 0.065, from: 1200, to: 380, type: 'bandpass', q: 0.8 });
        tone(c, t, { freq: 92, to: 68, dur: 0.065, type: 'sine', gain: 0.085 });
      });
    },

    spinner() {
      play((c, t) => {
        tone(c, t, { freq: 1320, to: 1760, dur: 0.045, type: 'triangle', gain: 0.055 });
        noise(c, t, { dur: 0.028, gain: 0.028, from: 3600, to: 1800, type: 'bandpass', q: 1.2 });
      });
    },

    multiplier() {
      play((c, t) => {
        arp(c, t, [659.25, 880, 1318.5], 0.05, 0.22, 0.09, 'triangle');
      });
    },

    gameover() {
      play((c, t) => {
        arp(c, t, [659.25, 523.25, 392, 329.63, 261.63], 0.16, 0.5, 0.11, 'triangle');
        tone(c, t, { freq: 65.4, to: 49, dur: 1.1, type: 'sine', gain: 0.12, delay: 0.1 });
        noise(c, t, { dur: 0.8, gain: 0.035, from: 500, to: 120, type: 'lowpass', q: 0.7 });
      });
    },
  };
}
