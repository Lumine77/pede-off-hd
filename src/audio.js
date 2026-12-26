/**
 * Web Audio engine faithfully mirroring 'Pede Off's 7 SFX channels + fading Music channel
 * using all 44 original MP3 assets.
 */
const SFX_CHANNEL_MAP = {
  pede_splat: [1, 'pede_splat'],
  starburst: [1, 'starburst'],
  hiss: [5, 'hiss'],
  smash: [6, 'smash'],
  pop: [7, 'pop2'],
  laser: [2, 'laser'],
  chop: [1, 'chop'],
  giggle: [5, 'giggle'],
  haunted: [4, 'haunted'],
  woohoo: [3, 'woohoo'],
  dink: [4, 'dink'],
  lbolt: [4, 'lbolt'],
  buzz: [5, 'buzz'],
  beam: [6, 'beam'],
  ufo: [7, 'ufo_sound'],
  swoosh: [6, 'swoosh'],
  boom: [5, 'boom'],
  round: [4, 'round'],
  p_up: [3, 'p_up'],
  ricochet: [4, 'ricochet'],
  squish: [5, 'squish'],
  cheer: [3, 'cheer'],
  rumble: [6, 'rumble'],
  ascend: [5, 'ascend'],
  descend: [5, 'descend'],
  bats: [7, 'bats'],
  gdeath: [6, 'gdeath'],
  g_on: [5, 'g_on'],
  t_shot: [3, 't_shot'],
  shield: [3, 'shield'],
  b_speed: [3, 'b_speed'],
  gloop: [3, 'gloop'],
  t_freeze: [3, 't_freeze'],
  ship_speed: [3, 'ship_speed'],
  aaah: [1, 'aaah'],
  yeah: [3, 'yeah'],
};

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.buffers = new Map();
    this.loading = new Map();
    this.soundPlay = true;
    // Flash music volume ramps 0..60 smoothly by +/-1 per tick
    this.musVol = 60;
    this.musVolSet = 60;
    this.musicGain = null;
    this.musicSource = null;
    this.currentMusicName = null;
    this.currentMusicOffset = 0;
    this.sfxGains = {};
    this.unlocked = false;
  }

  ensureContext() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musVol / 100;
      this.musicGain.connect(this.ctx.destination);
      for (let i = 1; i <= 7; i++) {
        const g = this.ctx.createGain();
        // Original frame_49 line 104: sound01.setVolume(50)
        g.gain.value = i === 1 ? 0.5 : 0.85;
        g.connect(this.ctx.destination);
        this.sfxGains[i] = g;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
    return this.ctx;
  }

  async preload(soundNames) {
    // Load raw ArrayBuffers immediately; decode once AudioContext exists
    this.rawCache = new Map();
    await Promise.all(
      soundNames.map(async (name) => {
        try {
          const r = await fetch(`assets/sounds/${name}.mp3`);
          if (r.ok) this.rawCache.set(name, await r.arrayBuffer());
        } catch (_) {
          // Ignore individual fetch failures gracefully
        }
      })
    );
  }

  async getBuffer(name) {
    if (this.buffers.has(name)) return this.buffers.get(name);
    if (this.loading.has(name)) return this.loading.get(name);
    const ctx = this.ensureContext();
    if (!ctx) return null;

    const p = (async () => {
      try {
        let ab = this.rawCache?.get(name);
        if (ab) {
          ab = ab.slice(0);
        } else {
          const r = await fetch(`assets/sounds/${name}.mp3`);
          if (!r.ok) return null;
          ab = await r.arrayBuffer();
        }
        const buf = await ctx.decodeAudioData(ab);
        this.buffers.set(name, buf);
        return buf;
      } catch (_) {
        return null;
      } finally {
        this.loading.delete(name);
      }
    })();

    this.loading.set(name, p);
    return p;
  }

  playSfx(soundName) {
    if (!this.soundPlay) return;
    const entry = SFX_CHANNEL_MAP[soundName];
    if (!entry) return;
    const [chan, fileKey] = entry;
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.getBuffer(fileKey).then((buf) => {
      if (!buf || !this.soundPlay) return;
      try {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(this.sfxGains[chan]);
        src.start(0);
      } catch (_) {}
    });
  }

  playMusic(name, offsetSec = 0, stinger = null) {
    this.currentMusicName = name;
    this.currentMusicOffset = offsetSec;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.stopMusic(false);

    if (stinger) {
      this.getBuffer(stinger).then((buf) => {
        if (!buf) return;
        try {
          const s = ctx.createBufferSource();
          s.buffer = buf;
          s.connect(this.musicGain);
          s.start(0);
        } catch (_) {}
      });
    }

    const reqName = name;
    this.getBuffer(name).then((buf) => {
      if (!buf || this.currentMusicName !== reqName) return;
      try {
        if (this.musicSource) {
          try { this.musicSource.stop(); } catch (_) {}
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.connect(this.musicGain);
        const startAt = offsetSec < buf.duration ? offsetSec : 0;
        src.start(0, startAt);
        this.musicSource = src;
      } catch (_) {}
    });
  }

  resumeMusic() {
    if (this.currentMusicName) {
      this.playMusic(this.currentMusicName, this.currentMusicOffset);
    }
  }

  stopMusic(clearName = true) {
    if (this.musicSource) {
      try { this.musicSource.stop(); } catch (_) {}
      this.musicSource = null;
    }
    if (clearName) {
      // keep currentMusicName for case 4 respawn resume unless cleared explicitly
    }
  }

  toggleSound() {
    this.soundPlay = !this.soundPlay;
    return this.soundPlay;
  }

  toggleMusic() {
    this.musVolSet = 60 - this.musVolSet;
    return this.musVolSet === 60;
  }

  isMusicOn() {
    return this.musVolSet === 60;
  }

  /** Called every 36fps tick for smooth Flash-exact volume ramping */
  tick() {
    if (this.musVol < this.musVolSet) {
      this.musVol++;
      if (this.musicGain) this.musicGain.gain.value = this.musVol / 100;
    } else if (this.musVol > this.musVolSet) {
      this.musVol--;
      if (this.musicGain) this.musicGain.gain.value = this.musVol / 100;
    }
  }
}
