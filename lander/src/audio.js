/**
 * LUNA LANDER — procedural Web Audio sound design.
 * Thruster rumble, landing chimes, crash thuds and a quiet space pad are all
 * synthesised in the browser. No audio files.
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

  let thruster = null; // { noiseSrc, noiseGain, osc, oscGain }

  // Quiet, weightless pads: Dm9 → Bbmaj7 → Fmaj7 → Csus2
  const CHORDS = [
    [146.83, 174.61, 220.0, 261.63, 329.63],
    [116.54, 146.83, 174.61, 220.0, 293.66],
    [87.31, 130.81, 164.81, 220.0, 261.63],
    [130.81, 146.83, 196.0, 220.0, 293.66],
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
      /* never break gameplay for audio */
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
      const dur = 5.6;
      chord.forEach((freq, i) => {
        for (const detune of [-3, 4]) {
          const osc = c.createOscillator();
          const g = c.createGain();
          osc.type = i === 0 ? 'sine' : 'triangle';
          osc.frequency.value = freq;
          osc.detune.value = detune;
          const peak = i === 0 ? 0.03 : 0.016;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(peak, t + 1.4);
          g.gain.setValueAtTime(peak, t + dur - 1.7);
          g.gain.linearRampToValueAtTime(0.0001, t + dur);
          osc.connect(g);
          g.connect(musicGain);
          osc.start(t);
          osc.stop(t + dur + 0.1);
        }
      });
      chordIndex++;
      nextChordTime += 5.0;
    }
    if (nextBellTime < now) nextBellTime = now + 1.4;
    while (nextBellTime < now + 0.6) {
      const chord = CHORDS[chordIndex % CHORDS.length];
      const freq = chord[(bellIndex * 2) % chord.length] * 4;
      tone(c, nextBellTime, { freq, dur: 0.8, type: 'sine', gain: 0.013, dest: musicGain });
      bellIndex++;
      nextBellTime += 1.6;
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
    nextBellTime = c.currentTime + 1.1;
    schedulePad(c);
    if (ambientTimer) clearInterval(ambientTimer);
    ambientTimer = setInterval(() => schedulePad(ctx), 90);
  }

  function stopAmbient() {
    ambientOn = false;
    if (ambientTimer) clearInterval(ambientTimer);
    ambientTimer = null;
  }

  /* ------------------------------------------------------------------ */
  /* thruster rumble — continuous while thrusting                         */
  /* ------------------------------------------------------------------ */

  function setThruster(on) {
    if (!on) {
      if (thruster && ctx) {
        const t = ctx.currentTime;
        try {
          thruster.noiseGain.gain.cancelScheduledValues(t);
          thruster.noiseGain.gain.setTargetAtTime(0.0001, t, 0.05);
          thruster.oscGain.gain.cancelScheduledValues(t);
          thruster.oscGain.gain.setTargetAtTime(0.0001, t, 0.05);
          const old = thruster;
          setTimeout(() => {
            try {
              old.noiseSrc.stop();
              old.osc.stop();
            } catch {
              /* already stopped */
            }
          }, 400);
        } catch {
          /* ignore */
        }
      }
      thruster = null;
      return;
    }
    if (thruster) return;
    const c = ensure();
    if (!c) return;
    try {
      const t = c.currentTime;
      const noiseSrc = c.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      noiseSrc.loop = true;
      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 520;
      filter.Q.value = 0.7;
      const noiseGain = c.createGain();
      noiseGain.gain.setValueAtTime(0.0001, t);
      noiseGain.gain.exponentialRampToValueAtTime(0.11, t + 0.12);
      noiseSrc.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(master);
      noiseSrc.start(t);

      const osc = c.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 52;
      const oscFilter = c.createBiquadFilter();
      oscFilter.type = 'lowpass';
      oscFilter.frequency.value = 140;
      const oscGain = c.createGain();
      oscGain.gain.setValueAtTime(0.0001, t);
      oscGain.gain.exponentialRampToValueAtTime(0.05, t + 0.12);
      osc.connect(oscFilter);
      oscFilter.connect(oscGain);
      oscGain.connect(master);
      osc.start(t);

      thruster = { noiseSrc, noiseGain, osc, oscGain };
    } catch {
      thruster = null;
    }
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
        noise(c, t, { dur: 0.4, gain: 0.028, from: 300, to: 1900, type: 'bandpass', q: 0.7 });
        arp(c, t, [329.63, 392, 493.88, 587.33], 0.075, 0.28, 0.05, 'triangle');
        tone(c, t, { freq: 98, dur: 0.6, type: 'sine', gain: 0.06 });
      });
    },

    land() {
      play((c, t) => {
        tone(c, t, { freq: 196, to: 130.81, dur: 0.22, type: 'sine', gain: 0.08 });
        noise(c, t, { dur: 0.25, gain: 0.045, from: 700, to: 260, type: 'lowpass', q: 0.7 });
        arp(c, t + 0.05, [392, 493.88, 587.33], 0.08, 0.26, 0.05, 'triangle');
      });
    },

    perfect() {
      play((c, t) => {
        arp(c, t, [523.25, 659.25, 783.99, 1046.5, 1318.5], 0.06, 0.32, 0.055, 'triangle');
        tone(c, t, { freq: 261.63, dur: 0.7, type: 'sine', gain: 0.045 });
        noise(c, t, { dur: 0.4, gain: 0.018, from: 3600, to: 6500, type: 'highpass', q: 0.6 });
      });
    },

    crash() {
      play((c, t) => {
        noise(c, t, { dur: 0.55, gain: 0.18, from: 900, to: 110, type: 'lowpass', q: 0.7 });
        tone(c, t, { freq: 150, to: 38, dur: 0.55, type: 'sine', gain: 0.2 });
        tone(c, t, { freq: 84, to: 40, dur: 0.45, type: 'triangle', gain: 0.08 });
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
        arp(c, t, [392, 329.63, 261.63, 196], 0.16, 0.46, 0.065, 'triangle');
        tone(c, t, { freq: 82, to: 41, dur: 0.95, type: 'sine', gain: 0.1, delay: 0.05 });
        noise(c, t, { dur: 0.7, gain: 0.05, from: 500, to: 110, type: 'lowpass', q: 0.7, delay: 0.04 });
      });
    },

    lowFuel() {
      play((c, t) => {
        tone(c, t, { freq: 880, dur: 0.08, type: 'square', gain: 0.018 });
        tone(c, t, { freq: 880, dur: 0.08, type: 'square', gain: 0.018, delay: 0.16 });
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
    setThruster,
    getState: () => ({ state: ctx ? ctx.state : null, ambientOn, thruster: Boolean(thruster) }),
    ...effects,
  };
}
