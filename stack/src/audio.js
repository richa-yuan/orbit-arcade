/**
 * SKY STACK — procedural Web Audio sound design.
 * Every effect and the soft ambient pad are synthesised in the browser.
 * No audio files to download.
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
  let arpIndex = 0;
  let nextArpTime = 0;

  // Warm, slow major-seventh pads: Dmaj7 → Bm7 → Gmaj7 → Aadd9
  const CHORDS = [
    [146.83, 185.0, 220.0, 277.18],
    [123.47, 146.83, 185.0, 220.0],
    [98.0, 123.47, 146.83, 185.0],
    [110.0, 138.59, 164.81, 220.0],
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
      // Audio is an enhancement; never let a blocked context break gameplay.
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
  /* ambient pad — Dmaj7 / Bm7 / Gmaj7 / Aadd9                            */
  /* ------------------------------------------------------------------ */

  function schedulePad(c) {
    if (!ambientOn || !c || c.state !== 'running') return;
    const now = c.currentTime;
    if (nextChordTime < now) nextChordTime = now + 0.1;
    while (nextChordTime < now + 0.6) {
      const chord = CHORDS[chordIndex % CHORDS.length];
      const t = nextChordTime;
      const dur = 4.9;
      chord.forEach((freq, i) => {
        // two slightly detuned sine voices per note for a soft pad shimmer
        for (const detune of [-3, 4]) {
          const osc = c.createOscillator();
          const g = c.createGain();
          osc.type = i === 0 ? 'sine' : 'triangle';
          osc.frequency.value = freq;
          osc.detune.value = detune;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(i === 0 ? 0.035 : 0.022, t + 1.1);
          g.gain.setValueAtTime(i === 0 ? 0.035 : 0.022, t + dur - 1.4);
          g.gain.linearRampToValueAtTime(0.0001, t + dur);
          osc.connect(g);
          g.connect(musicGain);
          osc.start(t);
          osc.stop(t + dur + 0.1);
        }
      });
      chordIndex++;
      nextChordTime += 4.4;
    }
    if (nextArpTime < now) nextArpTime = now + 0.8;
    while (nextArpTime < now + 0.6) {
      const chord = CHORDS[(chordIndex + 3) % CHORDS.length];
      const freq = chord[(arpIndex * 3) % chord.length] * (arpIndex % 2 === 0 ? 4 : 2);
      tone(c, nextArpTime, { freq, dur: 0.5, type: 'triangle', gain: 0.016, dest: musicGain });
      arpIndex++;
      nextArpTime += 1.1;
    }
  }

  function startAmbient() {
    if (ambientOn) return;
    ambientOn = true;
    const c = ensure();
    if (!c) return;
    chordIndex = 0;
    arpIndex = 0;
    nextChordTime = c.currentTime + 0.15;
    nextArpTime = c.currentTime + 1.0;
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

  /* ------------------------------------------------------------------ */
  /* game sound effects                                                  */
  /* ------------------------------------------------------------------ */

  const effects = {
    click() {
      play((c, t) => tone(c, t, { freq: 660, to: 880, dur: 0.055, type: 'triangle', gain: 0.045 }));
    },

    start() {
      play((c, t) => {
        noise(c, t, { dur: 0.4, gain: 0.035, from: 500, to: 2800, type: 'bandpass', q: 0.7 });
        arp(c, t, [392, 493.88, 587.33, 783.99], 0.07, 0.24, 0.06, 'triangle');
        tone(c, t, { freq: 130.81, dur: 0.5, type: 'sine', gain: 0.07 });
      });
    },

    place() {
      play((c, t) => {
        tone(c, t, { freq: 180, to: 92, dur: 0.14, type: 'sine', gain: 0.11 });
        tone(c, t, { freq: 520, to: 380, dur: 0.055, type: 'triangle', gain: 0.05 });
        noise(c, t, { dur: 0.05, gain: 0.03, from: 1400, to: 500, type: 'lowpass', q: 0.7 });
      });
    },

    cut() {
      play((c, t) => {
        noise(c, t, { dur: 0.22, gain: 0.075, from: 1600, to: 320, type: 'bandpass', q: 0.9 });
        tone(c, t, { freq: 150, to: 70, dur: 0.16, type: 'sine', gain: 0.09 });
      });
    },

    perfect(streak = 1) {
      play((c, t) => {
        const pitch = Math.pow(2, Math.min(streak - 1, 10) / 24);
        arp(c, t, [587.33 * pitch, 880 * pitch, 1174.66 * pitch], 0.045, 0.2, 0.055, 'triangle');
        tone(c, t, { freq: 1760 * pitch, dur: 0.28, type: 'sine', gain: 0.024, delay: 0.045 });
        noise(c, t, { dur: 0.16, gain: 0.022, from: 3200, to: 6000, type: 'highpass', q: 0.6 });
      });
    },

    milestone() {
      play((c, t) => {
        arp(c, t, [523.25, 659.25, 783.99, 1046.5, 1318.5], 0.075, 0.3, 0.055, 'triangle');
        tone(c, t, { freq: 261.63, dur: 0.65, type: 'sine', gain: 0.05 });
        noise(c, t, { dur: 0.5, gain: 0.02, from: 4000, to: 7000, type: 'highpass', q: 0.6 });
      });
    },

    pause() {
      play((c, t) => {
        tone(c, t, { freq: 520, to: 330, dur: 0.14, type: 'sine', gain: 0.045 });
      });
    },

    resume() {
      play((c, t) => {
        tone(c, t, { freq: 330, to: 520, dur: 0.14, type: 'sine', gain: 0.045 });
      });
    },

    gameover() {
      play((c, t) => {
        arp(c, t, [523.25, 440, 349.23, 293.66, 220], 0.13, 0.42, 0.075, 'triangle');
        tone(c, t, { freq: 110, to: 55, dur: 0.85, type: 'sine', gain: 0.12, delay: 0.05 });
        noise(c, t, { dur: 0.7, gain: 0.07, from: 600, to: 120, type: 'lowpass', q: 0.7, delay: 0.04 });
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
