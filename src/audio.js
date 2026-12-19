/**
 * ORBIT ARCADE — tiny Web Audio synth.
 * Every sound effect and the background groove are generated in the browser.
 * No audio files, no network requests.
 */

const STORAGE_KEY = 'orbit-arcade.muted';
const MUSIC_BPM = 104;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export class ArcadeAudio {
  constructor() {
    this.muted = false;
    try {
      this.muted = localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      /* localStorage can be unavailable in private or sandboxed contexts */
    }

    this.ctx = null;
    this.master = null;
    this.sfx = null;
    this.music = null;
    this.noiseBuffer = null;

    this.musicPlaying = false;
    this.musicTimer = null;
    this.musicStep = 0;
    this.nextStepTime = 0;
  }

  ensure() {
    if (!this.ctx) {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return null;
      try {
        this.ctx = new AudioCtor();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.78;
        this.master.connect(this.ctx.destination);

        this.sfx = this.ctx.createGain();
        this.sfx.gain.value = 0.72;
        this.sfx.connect(this.master);

        this.music = this.ctx.createGain();
        this.music.gain.value = 0.3;
        this.music.connect(this.master);

        const length = Math.floor(this.ctx.sampleRate * 1.2);
        this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      } catch {
        this.ctx = null;
        this.master = null;
        return null;
      }
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    try {
      localStorage.setItem(STORAGE_KEY, this.muted ? '1' : '0');
    } catch {
      /* ignore */
    }
    if (this.ctx && this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.78, now, 0.025);
    }
    return this.muted;
  }

  toggleMuted() {
    return this.setMuted(!this.muted);
  }

  /* ------------------------------------------------------------------ */
  /* low level voices                                                    */
  /* ------------------------------------------------------------------ */

  _toneAt(when, { freq, endFreq = freq, dur = 0.14, type = 'sine', vol = 0.07, dest = this.sfx, attack = 0.008 }) {
    const ctx = this.ctx;
    if (!ctx || !dest) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), when);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), when + dur);
    }
    const peak = Math.max(0.0002, vol);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(peak, when + Math.min(attack, dur * 0.45));
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(when);
    osc.stop(when + dur + 0.04);
  }

  _tone(opts) {
    const ctx = this.ensure();
    if (!ctx) return;
    this._toneAt(ctx.currentTime + (opts.delay || 0), opts);
  }

  _noiseAt(when, { dur = 0.2, vol = 0.1, type = 'lowpass', freq = 1200, q = 0.8, dest = this.sfx }) {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer || !dest) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, when);
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), when + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(when);
    src.stop(when + dur + 0.04);
  }

  _noise(opts) {
    const ctx = this.ensure();
    if (!ctx) return;
    this._noiseAt(ctx.currentTime + (opts.delay || 0), opts);
  }

  /* ------------------------------------------------------------------ */
  /* game sound effects                                                  */
  /* ------------------------------------------------------------------ */

  playStart() {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime + 0.02;
    const notes = [392, 523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      this._toneAt(t + i * 0.065, { freq, dur: 0.22, type: 'triangle', vol: 0.055 });
      this._toneAt(t + i * 0.065, { freq: freq * 2, dur: 0.12, type: 'sine', vol: 0.02 });
    });
    this._noiseAt(t, { dur: 0.42, vol: 0.06, type: 'highpass', freq: 1600 });
    this._toneAt(t, { freq: 70, endFreq: 46, dur: 0.45, type: 'sine', vol: 0.15 });
  }

  playPickup(mult = 1) {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    const base = 560 + (clamp(mult, 1, 5) - 1) * 72;
    this._toneAt(t, { freq: base, endFreq: base * 1.18, dur: 0.085, type: 'triangle', vol: 0.06 });
    this._toneAt(t + 0.042, { freq: base * 1.5, dur: 0.12, type: 'sine', vol: 0.04 });
  }

  playComboUp(mult = 2) {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime + 0.02;
    const base = 500 + clamp(mult, 2, 5) * 42;
    [1, 1.25, 1.5, 2].forEach((ratio, i) => {
      this._toneAt(t + i * 0.055, { freq: base * ratio, dur: 0.15, type: 'triangle', vol: 0.055 });
    });
    this._noiseAt(t, { dur: 0.3, vol: 0.035, type: 'highpass', freq: 2200 });
  }

  playJump() {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    this._toneAt(t, { freq: 210, endFreq: 660, dur: 0.19, type: 'sine', vol: 0.085 });
    this._toneAt(t, { freq: 105, endFreq: 330, dur: 0.14, type: 'triangle', vol: 0.035 });
    this._noiseAt(t, { dur: 0.14, vol: 0.045, type: 'highpass', freq: 1800 });
  }

  playLane() {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    this._toneAt(t, { freq: 360, endFreq: 250, dur: 0.055, type: 'triangle', vol: 0.028 });
    this._noiseAt(t, { dur: 0.06, vol: 0.022, type: 'bandpass', freq: 1100, q: 1.6 });
  }

  playHit() {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    this._noiseAt(t, { dur: 0.4, vol: 0.3, type: 'lowpass', freq: 460, q: 0.7 });
    this._toneAt(t, { freq: 165, endFreq: 42, dur: 0.48, type: 'sine', vol: 0.28 });
    this._toneAt(t, { freq: 96, endFreq: 52, dur: 0.3, type: 'triangle', vol: 0.1 });
  }

  playShield() {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      this._toneAt(t + i * 0.06, { freq, dur: 0.16, type: 'sine', vol: 0.055 });
      this._toneAt(t + i * 0.06, { freq: freq * 1.5, dur: 0.1, type: 'triangle', vol: 0.02 });
    });
    this._noiseAt(t, { dur: 0.34, vol: 0.04, type: 'highpass', freq: 2600 });
  }

  playGameOver(newRecord = false) {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime + 0.02;
    const notes = [392, 329.63, 261.63, 196, 130.81];
    notes.forEach((freq, i) => {
      this._toneAt(t + i * 0.145, { freq, dur: 0.38, type: 'triangle', vol: 0.075 });
      this._toneAt(t + i * 0.145, { freq: freq / 2, dur: 0.34, type: 'sine', vol: 0.05 });
    });
    this._noiseAt(t, { dur: 0.7, vol: 0.2, type: 'lowpass', freq: 340 });
    this._toneAt(t, { freq: 90, endFreq: 38, dur: 0.7, type: 'sine', vol: 0.2 });
    if (newRecord) {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, i) => {
        this._toneAt(t + 0.72 + i * 0.08, { freq, dur: 0.26, type: 'triangle', vol: 0.065 });
      });
    }
  }

  playPause() {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    this._toneAt(t, { freq: 440, endFreq: 280, dur: 0.11, type: 'sine', vol: 0.045 });
  }

  playResume() {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    this._toneAt(t, { freq: 280, endFreq: 460, dur: 0.11, type: 'sine', vol: 0.045 });
  }

  /* ------------------------------------------------------------------ */
  /* background groove — Am / F / C / G                                  */
  /* ------------------------------------------------------------------ */

  startMusic() {
    const ctx = this.ensure();
    if (!ctx || this.musicPlaying) return;
    this.musicPlaying = true;
    this.musicStep = 0;
    this.nextStepTime = ctx.currentTime + 0.08;
    this.musicTimer = setInterval(() => this._scheduleMusic(), 55);
    this._scheduleMusic();
  }

  stopMusic() {
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.musicTimer = null;
    this.musicPlaying = false;
  }

  _scheduleMusic() {
    if (!this.musicPlaying || !this.ctx) return;
    const ctx = this.ctx;
    const stepDur = 60 / MUSIC_BPM / 4;
    while (this.nextStepTime < ctx.currentTime + 0.18) {
      this._musicStepAt(this.musicStep, this.nextStepTime);
      this.musicStep = (this.musicStep + 1) % 32;
      this.nextStepTime += stepDur;
    }
  }

  _musicStepAt(step, when) {
    const dest = this.music;
    if (!dest) return;
    const roots = [110.0, 87.307, 130.813, 97.999];
    const minor = [true, false, false, false];
    const chord = Math.floor(step / 8) % 4;
    const root = roots[chord];
    const inChord = step % 8;

    // bass — 8th notes
    if (inChord % 2 === 0) {
      const bassPattern = [0, 0, 7, 12];
      const semis = bassPattern[Math.floor(inChord / 2)];
      const freq = root * Math.pow(2, semis / 12);
      this._toneAt(when, { freq, dur: 0.2, type: 'sawtooth', vol: 0.062, dest, attack: 0.012 });
      this._toneAt(when, { freq: freq / 2, dur: 0.2, type: 'triangle', vol: 0.035, dest, attack: 0.012 });
    }

    // kick — soft four on the floor
    if (inChord === 0 || inChord === 4) {
      this._toneAt(when, { freq: 118, endFreq: 44, dur: 0.14, type: 'sine', vol: 0.075, dest, attack: 0.004 });
    }

    // hats — offbeat ticks
    if (step % 2 === 1) {
      this._noiseAt(when, {
        dur: 0.028,
        vol: step % 4 === 3 ? 0.026 : 0.015,
        type: 'highpass',
        freq: 6200,
        q: 0.7,
        dest,
      });
    }

    // arpeggio — gentle triangle plucks
    const arpPattern = [0, 1, 2, 3, 2, 1, 0, 2, 1, 3, 2, 1, 0, 2, 1, -1];
    const arpIndex = arpPattern[step % 16];
    if (arpIndex >= 0) {
      const chordSemis = minor[chord] ? [0, 3, 7, 12] : [0, 4, 7, 12];
      const semis = chordSemis[arpIndex];
      const freq = root * 4 * Math.pow(2, semis / 12);
      this._toneAt(when, { freq, dur: 0.16, type: 'triangle', vol: 0.022, dest, attack: 0.006 });
      this._toneAt(when, { freq: freq * 2, dur: 0.09, type: 'sine', vol: 0.009, dest, attack: 0.004 });
    }

    // warm pad at the start of each chord
    if (inChord === 0) {
      const fifth = root * 2 * Math.pow(2, 7 / 12);
      this._toneAt(when, { freq: root * 2, dur: 1.02, type: 'sine', vol: 0.017, dest, attack: 0.22 });
      this._toneAt(when, { freq: fifth, dur: 1.02, type: 'sine', vol: 0.012, dest, attack: 0.26 });
    }
  }
}
