/**
 * HYPER GATE — procedural Web Audio sound design.
 * Every effect and the slow ambient pad are synthesised in the browser.
 */

export function createAudio() {
  let ctx = null;
  let master = null;
  let musicGain = null;
  let noiseBuf = null;
  let muted = false;
  const VOLUME = 0.5;

  let ambientOn = false;
  let ambientTimer = null;
  let chordIndex = 0;
  let nextChordTime = 0;
  let bellIndex = 0;
  let nextBellTime = 0;

  // Calm night-garden pads: Am9 → Fmaj7 → Cmaj9 → G6
  const CHORDS = [
    [110.0, 164.81, 196.0, 246.94, 329.63],
    [87.31, 130.81, 164.81, 220.0, 261.63],
    [130.81, 164.81, 196.0, 246.94, 293.66],
    [98.0, 123.47, 164.81, 196.0, 246.94],
  ];

  function ensure() {
    try {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = muted ? 0 : VOLUME;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -18;
        comp.knee.value = 24;
        comp.ratio.value = 4;
        comp.attack.value = 0.004;
        comp.release.value = 0.22;
        master.connect(comp);
        comp.connect(ctx.destination);

        musicGain = ctx.createGain();
        musicGain.gain.value = 0.55;
        musicGain.connect(master);

        const len = Math.floor(ctx.sampleRate * 1.2);
        noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    } catch {
      return null;
    }
  }

  function play(fn) {
    if (muted) return;
    const c = ensure();
    if (!c) return;
    try {
      fn(c, c.currentTime);
    } catch {
      // Audio is an enhancement; never break gameplay.
    }
  }

  function tone(c, t, { freq, to = freq, dur = 0.15, type = 'sine', gain = 0.08, delay = 0, dest = null }) {
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t + delay);
    if (to !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + delay + dur);
    g.gain.setValueAtTime(0.0001, t + delay);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + delay + Math.min(0.03, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t + delay + dur);
    osc.connect(g);
    g.connect(dest || master);
    osc.start(t + delay);
    osc.stop(t + delay + dur + 0.05);
  }

  function noise(c, t, { dur = 0.15, gain = 0.07, from = 900, to = from, type = 'bandpass', q = 1, delay = 0 }) {
    if (!noiseBuf) return;
    const src = c.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t + delay);
    if (to !== from) f.frequency.exponentialRampToValueAtTime(Math.max(40, to), t + delay + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t + delay);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + delay + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + delay + dur);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(t + delay);
    src.stop(t + delay + dur + 0.04);
  }

  function arp(c, t, notes, step = 0.06, dur = 0.2, gain = 0.06, type = 'triangle') {
    notes.forEach((freq, i) => tone(c, t, { freq, dur, type, gain, delay: i * step }));
  }

  /* ------------------------------------------------------------------ */
  /* ambient pad                                                          */
  /* ------------------------------------------------------------------ */

  function schedulePad(c) {
    if (!ambientOn || !c || c.state !== 'running') return;
    const now = c.currentTime;
    if (nextChordTime < now) nextChordTime = now + 0.1;
    while (nextChordTime < now + 0.6) {
      const chord = CHORDS[chordIndex % CHORDS.length];
      const t = nextChordTime;
      const dur = 5.4;
      chord.forEach((freq, i) => {
        for (const detune of [-3, 4]) {
          const osc = c.createOscillator();
          const g = c.createGain();
          osc.type = i === 0 ? 'sine' : 'triangle';
          osc.frequency.value = freq;
          osc.detune.value = detune;
          const peak = i === 0 ? 0.03 : 0.017;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(peak, t + 1.3);
          g.gain.setValueAtTime(peak, t + dur - 1.6);
          g.gain.linearRampToValueAtTime(0.0001, t + dur);
          osc.connect(g);
          g.connect(musicGain);
          osc.start(t);
          osc.stop(t + dur + 0.1);
        }
      });
      chordIndex++;
      nextChordTime += 4.8;
    }
    if (nextBellTime < now) nextBellTime = now + 1.2;
    while (nextBellTime < now + 0.6) {
      const chord = CHORDS[chordIndex % CHORDS.length];
      const freq = chord[(bellIndex * 2) % chord.length] * 4;
      tone(c, nextBellTime, { freq, dur: 0.7, type: 'sine', gain: 0.014, dest: musicGain });
      bellIndex++;
      nextBellTime += 1.45;
    }
  }

  function startAmbient() {
    if (ambientOn) return;
    ambientOn = true;
    const c = ensure();
    if (!c) return;
    chordIndex = 0;
    bellIndex = 0;
    nextChordTime = c.currentTime + 0.15;
    nextBellTime = c.currentTime + 1.0;
    schedulePad(c);
    if (ambientTimer) clearInterval(ambientTimer);
    ambientTimer = setInterval(() => schedulePad(ctx), 90);
  }

  function stopAmbient() {
    ambientOn = false;
    if (ambientTimer) clearInterval(ambientTimer);
    ambientTimer = null;
  }

  function setMuted(value) {
    muted = Boolean(value);
    if (ctx && master) {
      const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setTargetAtTime(muted ? 0 : VOLUME, t, 0.03);
    }
  }

  const effects = {
    click() {
      play((c, t) => tone(c, t, { freq: 620, to: 820, dur: 0.055, type: 'triangle', gain: 0.04 }));
    },

    start() {
      play((c, t) => {
        noise(c, t, { dur: 0.45, gain: 0.03, from: 400, to: 2600, type: 'bandpass', q: 0.7 });
        arp(c, t, [440, 523.25, 659.25, 783.99], 0.07, 0.26, 0.05, 'triangle');
        tone(c, t, { freq: 110, dur: 0.6, type: 'sine', gain: 0.06 });
      });
    },

    pass() {
      play((c, t) => {
        noise(c, t, { dur: 0.2, gain: 0.035, from: 700, to: 2400, type: 'bandpass', q: 0.8 });
        tone(c, t, { freq: 392, to: 523.25, dur: 0.14, type: 'triangle', gain: 0.05 });
        tone(c, t, { freq: 784, dur: 0.12, type: 'sine', gain: 0.02, delay: 0.03 });
      });
    },

    perfect(streak = 1) {
      play((c, t) => {
        const pitch = Math.pow(2, Math.min(streak - 1, 12) / 24);
        arp(c, t, [659.25 * pitch, 880 * pitch, 1174.66 * pitch, 1318.5 * pitch], 0.045, 0.22, 0.05, 'triangle');
        noise(c, t, { dur: 0.18, gain: 0.02, from: 3600, to: 6200, type: 'highpass', q: 0.6 });
      });
    },

    hit() {
      play((c, t) => {
        noise(c, t, { dur: 0.32, gain: 0.13, from: 900, to: 140, type: 'lowpass', q: 0.7 });
        tone(c, t, { freq: 170, to: 48, dur: 0.36, type: 'sine', gain: 0.16 });
        tone(c, t, { freq: 96, to: 52, dur: 0.3, type: 'triangle', gain: 0.07 });
      });
    },

    milestone() {
      play((c, t) => {
        arp(c, t, [523.25, 659.25, 783.99, 1046.5, 1318.5], 0.07, 0.3, 0.05, 'triangle');
        tone(c, t, { freq: 261.63, dur: 0.6, type: 'sine', gain: 0.045 });
      });
    },

    pause() {
      play((c, t) => tone(c, t, { freq: 520, to: 330, dur: 0.14, type: 'sine', gain: 0.04 }));
    },

    resume() {
      play((c, t) => tone(c, t, { freq: 330, to: 520, dur: 0.14, type: 'sine', gain: 0.04 }));
    },

    gameover() {
      play((c, t) => {
        arp(c, t, [440, 349.23, 293.66, 220], 0.15, 0.45, 0.065, 'triangle');
        tone(c, t, { freq: 98, to: 49, dur: 0.9, type: 'sine', gain: 0.1, delay: 0.05 });
        noise(c, t, { dur: 0.7, gain: 0.05, from: 500, to: 110, type: 'lowpass', q: 0.7, delay: 0.04 });
      });
    },
  };

  return {
    ensure,
    unlock: ensure,
    setMuted,
    isMuted: () => muted,
    startAmbient,
    stopAmbient,
    isAmbientOn: () => ambientOn,
    getState: () => ({ state: ctx ? ctx.state : null, ambientOn }),
    ...effects,
  };
}
