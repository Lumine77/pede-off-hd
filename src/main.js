import { AssetManager, pointInBox } from './assets.js';
import { AudioEngine } from './audio.js';
import { SaveStore, POWERUP_ITEMS, ACHIEVEMENTS, formatCommas, skillTierSummary } from './storage.js';
import { GameplaySession } from './gameplay.js';

const STEP_MS = 1000 / 36;
const DEG2RAD = Math.PI / 180;

class PedeOffApp {
  constructor() {
    this.canvas = document.getElementById('gameCanvas');
    this.ctx = this.canvas.getContext('2d');
    this.assets = new AssetManager();
    this.audio = new AudioEngine();
    this.store = new SaveStore();

    // App screens: 'loading' | 'title' | 'playing' | 'report' | 'scores'
    this.screen = 'loading';
    this.renderScale = 2.5;
    this.transition = null; // { type: 'load_off' | 'prepare_game', tick, dur, mode }

    // Global sliding messages (frame_1 message_on)
    this.messages = [];

    // Loading state
    this.loadBarShow = 0;
    this.loadPulseTick = 0;
    this.assetsReady = false;

    // Title screen state
    this.titleAge = 0;
    this.titleAnimT = 0;
    this.bAlign = false;
    this.titleButterflies = [];
    this.filmScrollX = 0;
    this.filmSlideIdx = 0;
    this.filmSlideX = 520;
    this.filmSlideTimer = 0;
    this.filmSprocketOff = 0;
    this.hoveredPowerup = null;
    this.titleModeButtons = [];
    this.selectedUnlockKey = 'all';

    // Gameplay session
    this.session = null;

    // Report card state (frame_123 PlaceObject3_828_4)
    this.report = null;

    // Scores screen state
    this.scoreScreen = null;
    this.scoreTab = 'arcade';

    // Input state in 480x480 stage coordinates
    this.mouseX = 240;
    this.mouseY = 240;
    this.mouseDown = false;
    this.keys = new Set();

    // Audio toggle button hover states
    this.musHover = false;
    this.sndHover = false;

    // Toolbar controls cached for live sync
    this.btnPauseEl = document.getElementById('btnPause');
    this.btnQuitEl = document.getElementById('btnQuit');
    this.btnSizeResetEl = document.getElementById('btnSizeReset');

    this._bindInputs();
    this._bindDomModals();
    this._applyStageLayout();
    window.addEventListener('resize', () => this._applyStageLayout());
    window.addEventListener('orientationchange', () => setTimeout(() => this._applyStageLayout(), 120));
    this._startLoading();
    this._startLoop();
  }

  _applyStageLayout() {
    const stageWrap = document.getElementById('stageWrap');
    const stageBar = document.getElementById('stageBar');
    if (!stageWrap) return;

    const vw = window.innerWidth || 960;
    const vh = window.innerHeight || 800;
    const isNarrow = vw <= 560;
    const padX = isNarrow ? 12 : 28;
    const barH = stageBar ? Math.max(46, stageBar.getBoundingClientRect().height) : (isNarrow ? 86 : 52);
    const padY = (isNarrow ? 18 : 30) + barH;

    const availW = Math.max(240, vw - padX);
    const availH = Math.max(240, vh - padY);
    const maxDesktop = 920;
    const maxSide = Math.min(availW, availH, isNarrow ? availW : maxDesktop);

    const pct = this.store.stageScalePct;
    const side = Math.max(240, Math.floor(maxSide * (pct / 100)));
    stageWrap.style.width = `${side}px`;
    stageWrap.style.height = `${side}px`;
    if (this.btnSizeResetEl) {
      this.btnSizeResetEl.textContent = `场地 ${pct}%`;
    }
    this._resizeCanvas(side);
  }

  _resizeCanvas(overrideCssW = 0) {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = overrideCssW > 0 ? overrideCssW : (rect.width > 0 ? rect.width : 720);
    const dpr = Math.max(window.devicePixelRatio || 1, 2);
    const phys = Math.max(960, Math.min(1440, Math.round(cssW * dpr)));
    if (this.canvas.width !== phys || this.canvas.height !== phys) {
      this.canvas.width = phys;
      this.canvas.height = phys;
    }
    this.renderScale = phys / 480;
  }

  // ==================== INITIALIZATION ====================
  async _startLoading() {
    try {
      await this.assets.load();
      await this.audio.preload(this.assets.manifest.sounds);
      this.assetsReady = true;
      this._updateButterflyCounterUi();
    } catch (err) {
      console.error('Failed loading assets:', err);
    }
  }

  _bindInputs() {
    const getPos = (e, isTouch = false) => {
      const rect = this.canvas.getBoundingClientRect();
      const src = e.touches && e.touches.length > 0
        ? e.touches[0]
        : (e.changedTouches && e.changedTouches.length > 0 ? e.changedTouches[0] : e);
      let x = ((src.clientX - rect.left) / rect.width) * 480;
      let y = ((src.clientY - rect.top) / rect.height) * 480;
      // On mobile touch during active play, lift aim slightly above finger so thumb doesn't obscure the ship
      if (isTouch && this.screen === 'playing') {
        x = Math.max(24, Math.min(456, x));
        y = Math.max(20, Math.min(466, y - 28));
      }
      return { x, y };
    };

    const onMove = (e, isTouch = false) => {
      const p = getPos(e, isTouch);
      this.mouseX = p.x;
      this.mouseY = p.y;
      if (this.session) {
        this.session.mouseX = p.x;
        this.session.mouseY = p.y;
      }
    };

    const onDown = (e, isTouch = false) => {
      if (!isTouch && e.button !== undefined && e.button !== 0) return;
      this.audio.ensureContext();
      const p = getPos(e, isTouch);
      this.mouseX = p.x;
      this.mouseY = p.y;
      this.mouseDown = true;
      if (this.session) {
        this.session.mouseX = p.x;
        this.session.mouseY = p.y;
        this.session.mdown = true;
      }
    };

    const onUp = (e, isTouch = false) => {
      if (!isTouch && e.button !== undefined && e.button !== 0) return;
      const wasDown = this.mouseDown;
      this.mouseDown = false;
      if (this.session) this.session.mdown = false;
      if (wasDown) {
        this._handleClick(this.mouseX, this.mouseY);
      }
    };

    window.addEventListener('mousemove', (e) => onMove(e, false));
    document.addEventListener('mouseleave', () => {
      this.mouseX = -99;
      this.mouseY = -99;
      if (this.session) {
        this.session.mouseX = -99;
        this.session.mouseY = -99;
      }
    });
    this.canvas.addEventListener('mousedown', (e) => onDown(e, false));
    window.addEventListener('mouseup', (e) => onUp(e, false));

    this.canvas.addEventListener('touchstart', (e) => {
      e.preventDefault();
      onDown(e, true);
    }, { passive: false });
    this.canvas.addEventListener('touchmove', (e) => {
      e.preventDefault();
      onMove(e, true);
    }, { passive: false });
    this.canvas.addEventListener('touchend', (e) => {
      e.preventDefault();
      onUp(e, true);
    }, { passive: false });
    this.canvas.addEventListener('touchcancel', (e) => {
      e.preventDefault();
      this.mouseDown = false;
      if (this.session) this.session.mdown = false;
    }, { passive: false });

    window.addEventListener('keydown', (e) => {
      if (['Escape', 'KeyP', 'Space'].includes(e.code)) {
        if (this.screen === 'playing') e.preventDefault();
      }
      this.keys.add(e.code);
      if (this.session) this.session.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (this.session) this.session.keys.delete(e.code);
    });
  }

  _bindDomModals() {
    const stageWrap = document.getElementById('stageWrap');
    stageWrap.addEventListener('transitionend', () => this._resizeCanvas());

    // Pause & Quit buttons (touch + mouse friendly)
    if (this.btnPauseEl) {
      this.btnPauseEl.addEventListener('click', () => {
        if (this.screen === 'playing' && this.session) {
          this.session.togglePause();
        }
      });
    }
    if (this.btnQuitEl) {
      this.btnQuitEl.addEventListener('click', () => {
        if (this.screen === 'playing' && this.session) {
          this.session.quitToReport();
        }
      });
    }

    // Adjustable Stage Size controls (-10%, preset cycle, +10%)
    const btnDown = document.getElementById('btnSizeDown');
    const btnUp = document.getElementById('btnSizeUp');
    const btnReset = document.getElementById('btnSizeReset');
    if (btnDown) {
      btnDown.addEventListener('click', () => {
        this.store.stageScalePct = Math.max(50, this.store.stageScalePct - 10);
        this._applyStageLayout();
      });
    }
    if (btnUp) {
      btnUp.addEventListener('click', () => {
        this.store.stageScalePct = Math.min(100, this.store.stageScalePct + 10);
        this._applyStageLayout();
      });
    }
    if (btnReset) {
      const presets = [100, 85, 70];
      btnReset.addEventListener('click', () => {
        const cur = this.store.stageScalePct;
        const idx = presets.indexOf(cur);
        this.store.stageScalePct = presets[(idx + 1) % presets.length];
        this._applyStageLayout();
      });
    }

    // 3-Tier Power-Up Upgrade modal
    const unlockModal = document.getElementById('unlockModal');
    const closeUnlock = () => unlockModal.classList.add('hidden');
    document.getElementById('closeUnlock').addEventListener('click', closeUnlock);
    unlockModal.addEventListener('click', (e) => { if (e.target === unlockModal) closeUnlock(); });

    document.getElementById('btnUnlockOne').addEventListener('click', () => {
      const nextLv = this.store.upgradeItemFree(this.selectedUnlockKey);
      this.messageOn(`Upgraded to Lv.${nextLv}!`, 50, 240);
      this.audio.playSfx('p_up');
      this._openUnlockModal(this.selectedUnlockKey);
    });
    for (const lv of [1, 2, 3]) {
      const btn = document.getElementById(`btnAllLv${lv}`);
      if (btn) {
        btn.addEventListener('click', () => {
          this.store.setFreeLevel('all', lv);
          this.messageOn(`All power-ups Lv.${lv}!`, 60, 240);
          this.audio.playSfx('woohoo');
          closeUnlock();
        });
      }
    }
    document.getElementById('btnResetUnlocks').addEventListener('click', () => {
      this.store.resetFreeUnlocks();
      this.messageOn('Reset to XP progression', 50, 240);
      closeUnlock();
    });

    // Collection modal
    const colModal = document.getElementById('collectionModal');
    const closeCol = () => colModal.classList.add('hidden');
    document.getElementById('closeCollection').addEventListener('click', closeCol);
    colModal.addEventListener('click', (e) => { if (e.target === colModal) closeCol(); });
    document.getElementById('btnCollection').addEventListener('click', () => {
      this._openCollectionModal();
    });
  }

  _openUnlockModal(itemKey) {
    this.selectedUnlockKey = itemKey || 'all';
    const item = POWERUP_ITEMS.find((it) => it.key === this.selectedUnlockKey) || POWERUP_ITEMS[POWERUP_ITEMS.length - 1];
    const lv = this.store.getItemLevel(item.key);
    document.getElementById('unlockTitle').textContent = item.title;
    document.getElementById('modalXpVal').textContent = formatCommas(this.store.xp);
    document.getElementById('modalItemStatus').textContent = lv >= 3
      ? '当前等级: MAX Lv.3 ✓'
      : `当前等级: Lv.${lv} / 3`;
    const bd = document.getElementById('modalTierBreakdown');
    if (bd) {
      const [c1, c2, c3] = item.xpCosts;
      bd.innerHTML =
        `<div><b>Lv.1</b>: ${formatCommas(c1)} XP · ${skillTierSummary(item.key, 1)}${lv >= 1 ? ' ✓' : ''}</div>` +
        `<div><b>Lv.2</b>: ${formatCommas(c2)} XP · ${skillTierSummary(item.key, 2)}${lv >= 2 ? ' ✓' : ''}</div>` +
        `<div><b>Lv.3</b>: ${formatCommas(c3)} XP · ${skillTierSummary(item.key, 3)}${lv >= 3 ? ' ✓' : ''}</div>`;
    }
    const btnOne = document.getElementById('btnUnlockOne');
    btnOne.style.display = item.key === 'all' || lv >= 3 ? 'none' : 'block';
    btnOne.textContent = `免费升级至 Lv.${lv + 1}（下级需 ${formatCommas(item.xpCosts[Math.min(2, lv)])} XP）`;
    document.getElementById('unlockModal').classList.remove('hidden');
  }

  _openCollectionModal() {
    const count = this.store.butterflyCount();
    document.getElementById('colCount').textContent = String(count);
    const c = document.getElementById('bflyGridCanvas');
    const logW = 444;
    const logH = 270;
    const dpr = 2;
    if (c.width !== logW * dpr || c.height !== logH * dpr) {
      c.width = logW * dpr;
      c.height = logH * dpr;
    }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.clearRect(0, 0, logW, logH);

    // Draw notebook grid lines
    g.strokeStyle = '#d3e5f5';
    g.lineWidth = 1;
    for (let y = 18; y < logH; y += 18) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(logW, y); g.stroke();
    }

    if (this.assets.loaded) {
      for (let i = 1; i <= 36; i++) {
        const col = (i - 1) % 6;
        const row = Math.floor((i - 1) / 6);
        const cx = 37 + col * 74;
        const cy = 24 + row * 44;
        const has = this.store.hasButterfly(i);
        g.save();
        g.translate(cx, cy);
        if (!has) {
          g.globalAlpha = 0.16;
          g.filter = 'grayscale(100%)';
        }
        g.scale(0.8, 0.8);
        this.assets.drawAnim(g, 'bfly_rwing', i - 1, 1.8, 0);
        this.assets.drawAnim(g, 'bfly_lwing', i - 1, -1.8, 0);
        this.assets.drawKey(g, 'bfly_body', 0, 0);
        g.restore();

        g.fillStyle = has ? '#1b5f35' : '#94a6b5';
        g.font = '700 9px "Trebuchet MS", sans-serif';
        g.textAlign = 'center';
        g.fillText(`#${i}`, cx, cy + 18);
      }
    }

    const achList = document.getElementById('achList');
    achList.innerHTML = '';
    for (const a of ACHIEVEMENTS) {
      const earned = this.store.hasAchievement(a.id);
      const div = document.createElement('div');
      div.className = 'ach-item' + (earned ? ' earned' : '');
      div.textContent = (earned ? '★ ' : '☆ ') + a.label;
      achList.appendChild(div);
    }

    document.getElementById('collectionModal').classList.remove('hidden');
  }

  _updateButterflyCounterUi() {
    const el = document.getElementById('bflyCounter');
    if (el) el.textContent = String(this.store.butterflyCount());
  }

  // ==================== SLIDING MESSAGES (frame_1 message_on) ====================
  messageOn(msg, t, my) {
    this.ctx.save();
    this.ctx.font = '900 18px "Trebuchet MS", "Arial Black", sans-serif';
    const tw = this.ctx.measureText(msg).width;
    this.ctx.restore();
    this.messages.push({
      msg,
      x: 480,
      y: my,
      targetX: (480 - tw) / 2,
      tw,
      timer: 0,
      timeTarget: t,
      stat: 'appear',
    });
  }

  _tickMessages() {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const m = this.messages[i];
      m.x += (m.targetX - m.x) / 16;
      if (m.stat === 'appear') {
        if (Math.abs(m.x - m.targetX) < 2) {
          m.stat = 'waiting';
          m.timer = 0;
        }
      } else if (m.stat === 'waiting') {
        m.timer++;
        if (m.timer > m.timeTarget) {
          m.stat = 'off';
          m.targetX = -m.tw * 4;
        }
      } else if (m.stat === 'off') {
        if (Math.abs(m.x - m.targetX) < 2) {
          this.messages.splice(i, 1);
        }
      }
    }
  }

  _renderMessages(ctx) {
    if (this.messages.length === 0) return;
    ctx.save();
    ctx.font = '900 18px "Trebuchet MS", "Arial Black", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const m of this.messages) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.fillText(m.msg, m.x + 1, m.y + 1);
      ctx.fillStyle = '#111111';
      ctx.fillText(m.msg, m.x, m.y);
    }
    ctx.restore();
  }

  // ==================== SCREEN TRANSITIONS ====================
  enterTitle() {
    this.screen = 'title';
    this.session = null;
    this.report = null;
    this.scoreScreen = null;
    this.titleAge = 0;
    this.bAlign = false;
    this.hoveredPowerup = null;
    this.filmSlideIdx = 0;
    this.filmSlideX = 520;
    this.filmSlideTimer = 0;
    this.audio.playMusic('titles', 0);
    this._initTitleButterflies();
    this._updateButterflyCounterUi();
  }

  _initTitleButterflies() {
    this.titleButterflies = [];
    for (let z = 1; z <= 36; z++) {
      if (!this.store.hasButterfly(z)) continue;
      const fromLeft = Math.random() < 0.5;
      this.titleButterflies.push({
        wing: z,
        x: fromLeft ? -40 : 520,
        y: 450 - Math.random() * 400,
        xvel: fromLeft ? 1 : -1,
        yvel: 0.5 - Math.random(),
        rot: 0,
        flap: Math.floor(Math.random() * 44),
        alpha: 100,
        aTarget: 100,
        xt: 60 + Math.floor((z - 1) / 6) * 70,
        yt: 60 + ((z - 1) % 6) * 60,
      });
    }
  }

  startGame(mode) {
    this.audio.ensureContext();
    this.screen = 'playing';
    this.messages = [];
    this.scoreTab = mode;
    this.session = new GameplaySession({
      assets: this.assets,
      audio: this.audio,
      store: this.store,
      mode,
      onMessage: (msg, t, my) => this.messageOn(msg, t, my),
      onFinish: (result) => this._enterReportCard(result),
    });
    this.session.mouseX = this.mouseX;
    this.session.mouseY = this.mouseY;
  }

  _enterReportCard(result) {
    this.screen = 'report';
    // Grade formula (frame_123 PlaceObject3_828_4 lines 87-100)
    const endRoundCap = Math.min(result.round, 50);
    const hsCap = Math.min(result.headshot * 0.5, 50);
    let grade = Math.floor(result.rawAccuracy + hsCap + endRoundCap);
    if (result.mode === 'timer') grade += 40;
    grade = Math.min(Math.max(grade, 1), 200);

    // Map 1..200 to our 7 extracted grade stamps (exact SWF frame ranges!)
    let gradeIdx = 0; // F (1..30)
    if (grade >= 186) gradeIdx = 6;      // A+
    else if (grade >= 151) gradeIdx = 5; // A
    else if (grade >= 121) gradeIdx = 4; // B
    else if (grade >= 91) gradeIdx = 3;  // C
    else if (grade >= 61) gradeIdx = 2;  // D
    else if (grade >= 31) gradeIdx = 1;  // E

    const gradeLetter = ['F', 'E', 'D', 'C', 'B', 'A', 'A+'][gradeIdx];

    this.report = {
      result,
      grade,
      gradeIdx,
      gradeLetter,
      x: 240,
      y: -240,
      stat: 'appear',
      timer: 0,
      shake: 0,
      scaler: 0,
      yvel: 0,
      showGrade: false,
      gradeRot: 8 - Math.random() * 4,
      txtRound: '000',
      txtEffic: '000',
      txtHead: '000',
    };
  }

  _enterScores(reportData) {
    const { result, gradeLetter } = reportData;
    const xpGain = Math.floor(result.score / 1000);
    this.store.addXp(xpGain);
    const list = this.store.recordScore(result.mode, {
      score: result.score,
      round: result.round,
      accuracy: result.accuracy,
      headshot: result.headshot,
      grade: gradeLetter,
    });
    this._updateButterflyCounterUi();
    this.scoreTab = result.mode;
    this.scoreScreen = {
      result,
      gradeLetter,
      xpGain,
      list,
      y: -240,
    };
    this.screen = 'scores';
  }

  // ==================== CLICK HANDLING ====================
  _handleClick(mx, my) {
    if (this.transition) return;

    // Global top-left audio toggles (active on title, playing, report, scores)
    if (this.screen !== 'loading') {
      if (mx >= 2 && mx <= 20 && my >= 2 && my <= 22) {
        this.audio.toggleMusic();
        return;
      }
      if (mx >= 19 && mx <= 37 && my >= 2 && my <= 22) {
        this.audio.toggleSound();
        return;
      }
    }

    if (this.screen === 'loading') {
      if (this.loadBarShow >= 100 && mx >= 420 && mx <= 465 && my >= 358 && my <= 403) {
        this.audio.ensureContext();
        this.transition = { type: 'load_off', tick: 0, dur: 10, mode: null };
      }
      return;
    }

    if (this.screen === 'title') {
      // 5 Mode buttons (Free Play replaces Purchase Game; Musou added below)
      if (this._hitTitleBtn('timer', mx, my)) {
        this.transition = { type: 'prepare_game', tick: 0, dur: 13, mode: 'timer' };
        return;
      }
      if (this._hitTitleBtn('arcade', mx, my)) {
        this.transition = { type: 'prepare_game', tick: 0, dur: 13, mode: 'arcade' };
        return;
      }
      if (this._hitTitleBtn('survival', mx, my)) {
        this.transition = { type: 'prepare_game', tick: 0, dur: 13, mode: 'survivor' };
        return;
      }
      if (this._hitTitleBtn('freeplay', mx, my)) {
        this.transition = { type: 'prepare_game', tick: 0, dur: 13, mode: 'freeplay' };
        return;
      }
      if (this._hitTitleBtn('musou', mx, my)) {
        this.transition = { type: 'prepare_game', tick: 0, dur: 13, mode: 'musou' };
        return;
      }

      // Display mouse pointer toggle (m_butt around x=186..347, y=452..476)
      if (mx >= 175 && mx <= 345 && my >= 451 && my <= 477) {
        this.store.mhide = !this.store.mhide;
        return;
      }

      // XP Panel power-up buttons
      for (const item of POWERUP_ITEMS) {
        const ix = 137 + item.x;
        const iy = 285 + item.y;
        if (Math.hypot(mx - ix, my - iy) <= 14) {
          this._openUnlockModal(item.key);
          return;
        }
      }
      return;
    }

    if (this.screen === 'report' && this.report) {
      // Clicking skips fast-forward after grade is stamped
      if (this.report.stat === 'grade' && this.report.timer > 45) {
        this.report.timer = 149;
      }
      return;
    }

    if (this.screen === 'scores' && this.scoreScreen) {
      // 5 Mode leaderboard tabs (x: 82..398, y: 156..184)
      if (my >= 156 && my <= 184) {
        const tabIds = ['arcade', 'survivor', 'timer', 'freeplay', 'musou'];
        for (let i = 0; i < tabIds.length; i++) {
          const tx1 = 82 + i * 64;
          if (mx >= tx1 && mx <= tx1 + 60) {
            this.scoreTab = tabIds[i];
            return;
          }
        }
      }
      // Play Again button (x: 92..234, y: 394..428)
      if (mx >= 92 && mx <= 234 && my >= 394 && my <= 428) {
        this.startGame(this.scoreScreen.result.mode);
        return;
      }
      // Main Menu button (x: 246..388, y: 394..428)
      if (mx >= 246 && mx <= 388 && my >= 394 && my <= 428) {
        this.enterTitle();
        return;
      }
    }
  }

  _getTitleButtonRect(id) {
    const t = Math.min(1, this.titleAge / 24);
    const ease = 1 - Math.pow(1 - t, 3);
    const lerp = (a, b) => a + (b - a) * ease;
    if (id === 'timer')    return { x: lerp(560, 304), y: 271, sc: 1.04, key: 'btn_timer' };
    if (id === 'arcade')   return { x: lerp(560, 266), y: 307, sc: 1.04, key: 'btn_arcade' };
    if (id === 'survival') return { x: lerp(560, 304), y: 343, sc: 1.00, key: 'btn_survival' };
    if (id === 'freeplay') return { x: lerp(560, 266), y: 381, sc: 1.00, custom: true, w: 138, h: 38 };
    if (id === 'musou')    return { x: lerp(560, 304), y: 419, sc: 1.00, custom: true, w: 130, h: 38 };
    return null;
  }

  _hitTitleBtn(id, mx, my) {
    const b = this._getTitleButtonRect(id);
    if (!b) return false;
    if (b.custom) {
      return mx >= b.x - 19 && mx <= b.x + b.w - 14 && my >= b.y - 19 && my <= b.y + 19;
    }
    const box = this.assets.getBox(b.key + '_up', b.x, b.y, b.sc, b.sc);
    return pointInBox(mx, my, box);
  }

  // ==================== MAIN LOOP (36 FPS FIXED STEP) ====================
  _startLoop() {
    let last = performance.now();
    let acc = 0;

    const frame = (now) => {
      const dt = Math.min(now - last, 100);
      last = now;
      acc += dt;
      while (acc >= STEP_MS) {
        this._tick();
        acc -= STEP_MS;
      }
      this._render();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  _tick() {
    this.audio.tick();
    this._tickMessages();

    // Active screen transitions (load_off / prepare_game)
    if (this.transition) {
      this.transition.tick++;
      if (this.transition.tick >= this.transition.dur) {
        const done = this.transition;
        this.transition = null;
        if (done.type === 'load_off') {
          this.enterTitle();
        } else if (done.type === 'prepare_game') {
          this.startGame(done.mode);
        }
      }
    }

    // Update top-left audio button hover & safeToClick
    this.musHover = this.screen !== 'loading' && this.mouseX >= 2 && this.mouseX <= 20 && this.mouseY >= 2 && this.mouseY <= 22;
    this.sndHover = this.screen !== 'loading' && this.mouseX >= 19 && this.mouseX <= 37 && this.mouseY >= 2 && this.mouseY <= 22;
    if (this.session) {
      this.session.safeToClick = !this.musHover && !this.sndHover;
    }

    if (this.screen === 'loading') {
      const target = this.assetsReady ? 100 : Math.floor(this.assets.progress * 85);
      // Snappy ~0.8s loading animation matching frame_1 bar_scaler feel
      this.loadBarShow = Math.min(target, this.loadBarShow + 3.5);
      if (this.loadBarShow >= 100) this.loadPulseTick++;
    } else if (this.screen === 'title') {
      this._tickTitle();
    } else if (this.screen === 'playing' && this.session) {
      this.session.tick();
    } else if (this.screen === 'report' && this.report) {
      this._tickReport();
    } else if (this.screen === 'scores' && this.scoreScreen) {
      this.scoreScreen.y += (240 - this.scoreScreen.y) / 10;
    }

    // Sync toolbar Pause / Quit buttons with active gameplay state
    const playingActive = this.screen === 'playing' && !!this.session && this.session.gmode < 99;
    if (this.btnPauseEl) {
      this.btnPauseEl.disabled = !playingActive;
      const isPaused = playingActive && !!this.session.gamePaused;
      this.btnPauseEl.textContent = isPaused ? '▶ 继续' : '⏸ 暂停';
      this.btnPauseEl.classList.toggle('is-paused', isPaused);
    }
    if (this.btnQuitEl) {
      this.btnQuitEl.disabled = !playingActive;
    }

    // Cursor visibility & pointer feedback
    const hide = this.screen === 'playing' && this.session && this.session.shouldHideCursor();
    this.canvas.classList.toggle('hide-cursor', !!hide);
    if (!hide) {
      this.canvas.style.cursor = !this.transition && this._isOverInteractive() ? 'pointer' : 'default';
    }
  }

  _isOverInteractive() {
    if (this.musHover || this.sndHover) return true;
    if (this.screen === 'loading') {
      return this.loadBarShow >= 100 && this.mouseX >= 420 && this.mouseX <= 465 && this.mouseY >= 358 && this.mouseY <= 403;
    }
    if (this.screen === 'title') {
      if (['timer', 'arcade', 'survival', 'freeplay', 'musou'].some((id) => this._hitTitleBtn(id, this.mouseX, this.mouseY))) return true;
      if (this.mouseX >= 175 && this.mouseX <= 345 && this.mouseY >= 451 && this.mouseY <= 477) return true;
      if (this.hoveredPowerup) return true;
    }
    if (this.screen === 'scores') {
      if (this.mouseY >= 394 && this.mouseY <= 428 && ((this.mouseX >= 92 && this.mouseX <= 234) || (this.mouseX >= 246 && this.mouseX <= 388))) return true;
      if (this.mouseY >= 156 && this.mouseY <= 184 && this.mouseX >= 82 && this.mouseX <= 398) return true;
    }
    return false;
  }

  _tickTitle() {
    this.titleAge++;

    // Filmstrip sprocket scrolling + 27 slides cycling smoothly
    this.filmSprocketOff = (this.filmSprocketOff + 1.2) % 24;
    this.filmSlideTimer++;
    const slideCount = this.assets.getAnimLength('filmstrip') || 27;
    if (this.filmSlideTimer <= 15) {
      // Slide in from right (520 -> 240)
      this.filmSlideX += (240 - this.filmSlideX) / 5;
    } else if (this.filmSlideTimer > 125) {
      // Slide out to left
      this.filmSlideX -= 22;
      if (this.filmSlideX < -280) {
        this.filmSlideIdx = (this.filmSlideIdx + 1) % slideCount;
        this.filmSlideX = 520;
        this.filmSlideTimer = 0;
      }
    }

    // Hover over smiling flower in 'Pede Off title logo sets bAlign = true!
    this.bAlign = Math.hypot(this.mouseX - 258, this.mouseY - 110) < 34;

    // Hover over XP panel icons
    this.hoveredPowerup = null;
    for (const item of POWERUP_ITEMS) {
      const ix = 137 + item.x;
      const iy = 285 + item.y;
      if (Math.hypot(this.mouseX - ix, this.mouseY - iy) <= 14) {
        this.hoveredPowerup = item;
        break;
      }
    }

    // Update collected title butterflies (frame_79 PlaceObject2_804_4)
    for (const b of this.titleButterflies) {
      b.flap = (b.flap + 1) % 44;
      b.aTarget = (b.y < 170 || b.y > 280 || this.bAlign) ? 100 : 10;
      b.alpha += (b.aTarget - b.alpha) / 16;
      if (!this.bAlign) {
        b.xvel += 0.5 - Math.random();
        b.yvel += 0.1 - Math.random() * 0.2;
        b.x += b.xvel;
        b.y += b.yvel;
        b.rot += 4 - Math.random() * 8;
        if (b.x < -50 || b.x > 530 || b.y < -50 || b.y > 530) {
          const fromLeft = Math.random() < 0.5;
          b.x = fromLeft ? -40 : 520;
          b.xvel = fromLeft ? 1 : -1;
          b.y = 450 - Math.random() * 400;
          b.yvel = 0.5 - Math.random();
        }
      } else {
        b.x += (b.xt - b.x) / 32;
        b.y += (b.yt - b.y) / 32;
        b.rot += -b.rot / 32;
      }
    }
  }

  _tickReport() {
    const r = this.report;
    if (r.shake > 0) {
      r.shake--;
      r.x = 242 - Math.random() * 4;
      r.y = 242 - Math.random() * 4;
    }
    if (r.scaler > 0) {
      r.scaler = Math.max(0, r.scaler - 0.5);
    }

    if (r.stat === 'appear') {
      r.y += (240 - r.y) / 16;
      r.txtRound = String(Math.floor(Math.random() * 999));
      r.txtEffic = String(Math.floor(Math.random() * 999));
      r.txtHead = String(Math.floor(Math.random() * 999));
      if (Math.abs(240 - r.y) < 2) {
        r.y = 240;
        r.stat = 'round';
        r.timer = 0;
      }
    } else if (r.stat === 'round') {
      if (r.timer < 30) r.txtRound = String(Math.floor(Math.random() * 999));
      r.txtEffic = String(Math.floor(Math.random() * 999));
      r.txtHead = String(Math.floor(Math.random() * 999));
      r.timer++;
      if (r.timer === 30) {
        r.txtRound = String(r.result.round);
        r.shake = 20;
        r.scaler = 6;
        this.audio.playSfx('pop');
      }
      if (r.timer === 60) { r.timer = 0; r.stat = 'effic'; }
    } else if (r.stat === 'effic') {
      if (r.timer < 30) r.txtEffic = String(Math.floor(Math.random() * 999));
      r.txtHead = String(Math.floor(Math.random() * 999));
      r.timer++;
      if (r.timer === 30) {
        r.txtEffic = String(r.result.accuracy);
        r.shake = 20;
        r.scaler = 6;
        this.audio.playSfx('pop');
      }
      if (r.timer === 60) { r.timer = 0; r.stat = 'headshot'; }
    } else if (r.stat === 'headshot') {
      if (r.timer < 30) r.txtHead = String(Math.floor(Math.random() * 999));
      r.timer++;
      if (r.timer === 30) {
        r.txtHead = String(r.result.headshot);
        r.shake = 20;
        r.scaler = 6;
        this.audio.playSfx('pop');
      }
      if (r.timer === 60) { r.timer = 0; r.stat = 'grade'; }
    } else if (r.stat === 'grade') {
      r.timer++;
      if (r.timer === 30) {
        r.showGrade = true;
        r.shake = 20;
        r.scaler = 10;
        this.audio.playSfx(r.gradeIdx >= 4 ? 'woohoo' : 'smash');
      }
      if (r.timer >= 150) {
        r.stat = 'exit';
      }
    } else if (r.stat === 'exit') {
      r.y += r.yvel;
      r.yvel += 1.5;
      if (r.y > 680) {
        this._enterScores(r);
      }
    }
  }

  // ==================== RENDERING ====================
  _render() {
    const ctx = this.ctx;
    ctx.setTransform(this.renderScale, 0, 0, this.renderScale, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, 480, 480);

    if (!this.assets.loaded) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 480, 480);
      ctx.fillStyle = '#1976d2';
      ctx.font = 'bold 16px "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Loading \'Pede Off assets...', 240, 240);
      return;
    }

    if (this.screen === 'loading') {
      if (this.transition && this.transition.type === 'load_off') {
        // Reveal lined notebook paper & pencils underneath as loading screen fades off
        this.assets.drawKey(ctx, 'bg_paper', 240, 0);
        this.assets.drawAnim(ctx, 'bg_watermark', 0, 235.6, 59.6, { rot: -5 });
        this.assets.drawAnim(ctx, 'pencils_left', 0, -10, 0);
        this.assets.drawAnim(ctx, 'pencils_right', 0, 442, 0);
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - this.transition.tick / this.transition.dur);
        this._renderLoading(ctx);
        ctx.restore();
      } else {
        this._renderLoading(ctx);
      }
      return;
    }

    // Shared lined notebook paper background (depth 1) + tilted mygamingwebsite.com watermark (Sprite 621 -> Sprite 620)
    this.assets.drawKey(ctx, 'bg_paper', 240, 0);
    this.assets.drawAnim(ctx, 'bg_watermark', 0, 235.6, 59.6, { rot: -5 });

    if (this.screen === 'title') {
      this._renderTitle(ctx);
    } else if (this.screen === 'playing' && this.session) {
      this.session.render(ctx);
    } else if (this.screen === 'report' && this.report) {
      this._renderReportCard(ctx);
    } else if (this.screen === 'scores' && this.scoreScreen) {
      this._renderScores(ctx);
    }

    // Foreground wooden pencils (depths 459 & 461 — bugs crawl underneath!)
    this.assets.drawAnim(ctx, 'pencils_left', 0, -10, 0);
    this.assets.drawAnim(ctx, 'pencils_right', 0, 442, 0);

    // HUD overlays (on top of pencils)
    if ((this.screen === 'playing' || this.screen === 'report') && this.session) {
      this.session.renderHud(ctx);
    }

    // Top-left Music & SFX toggles (depths 471 & 477)
    this.assets.drawAnim(ctx, 'mus_btn', this.audio.isMusicOn() ? 0 : 1, 5.2, 6.5, {
      scaleX: 0.497, scaleY: 0.498, alpha: this.musHover ? 1 : 0.75,
    });
    this.assets.drawAnim(ctx, 'snd_btn', this.audio.soundPlay ? 0 : 1, 21.2, 6.5, {
      scaleX: 0.497, scaleY: 0.498, alpha: this.sndHover ? 1 : 0.75,
    });

    // Global sliding messages
    this._renderMessages(ctx);
  }

  _renderLoading(ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 480, 480);

    this.assets.drawAnim(ctx, 'load_art', 0, 241.8, 208.0);
    this.assets.drawAnim(ctx, 'mgw_logo', 0, 389.4, 459.0, { scaleX: 1.143, scaleY: 1.143 });

    const pct = Math.min(100, Math.floor(this.loadBarShow));
    this.assets.drawAnim(ctx, 'load_bar', 0, 25.9, 403.8, { scaleX: Math.max(0.01, pct / 100), scaleY: 1 });

    ctx.fillStyle = '#1976d2';
    ctx.font = '800 14px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    const label = pct >= 100 ? 'game loaded' : `loading ${pct}%`;
    const barEndX = Math.max(125, 25.9 + 434 * (pct / 100));
    ctx.fillText(label, barEndX, 417);

    if (pct >= 100) {
      // Gentle pulsing concentric sky-blue halo around the loaded 'ok' circle
      const pulse = (this.loadPulseTick % 40) / 40;
      ctx.save();
      ctx.strokeStyle = '#6dd0f7';
      ctx.lineWidth = 3.2;
      ctx.globalAlpha = 0.55 * (1 - pulse);
      ctx.beginPath();
      ctx.arc(441.9, 379.0, 18.5 + pulse * 10, 0, Math.PI * 2);
      ctx.stroke();

      ctx.lineWidth = 2.6;
      ctx.globalAlpha = 0.42;
      ctx.beginPath();
      ctx.arc(441.9, 379.0, 21.5 + Math.sin(this.loadPulseTick * 0.14) * 1.4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      const okHover = this.mouseX >= 420 && this.mouseX <= 465 && this.mouseY >= 358 && this.mouseY <= 403;
      this.assets.drawKey(ctx, okHover ? 'btn_ok_over' : 'btn_ok_up', 441.9, 363.0);
    }
  }

  _renderTitle(ctx) {
    const flags = this.store.getFlags();
    const t = Math.min(1, this.titleAge / 24);
    let ease = 1 - Math.pow(1 - t, 3);

    // Smooth prepare_game slide & fade-out (matching SWF frames 103..115)
    let prepOut = 0;
    if (this.transition && this.transition.type === 'prepare_game') {
      prepOut = this.transition.tick / this.transition.dur;
      ease = Math.max(0, 1 - prepOut * prepOut);
    }

    ctx.save();
    if (prepOut > 0) {
      ctx.globalAlpha = Math.max(0, 1 - prepOut);
    }

    // Top credits & logos
    ctx.save();
    ctx.fillStyle = '#64707a';
    ctx.font = '600 9px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('sounds and music from www.soundsnap.com', 232, 12);
    ctx.restore();

    this.assets.drawAnim(ctx, 'mgw_logo', 0, -150 + 240 * ease, 30);
    this.assets.drawKey(ctx, 'btn_noba_up', 600 - 264 * ease, 10);

    // 'Pede Off title logo (subtle bouncy entrance & authentic tilt matching Sprite 639) + hoverable smiling flower
    const lt = Math.min(1, this.titleAge / 18);
    const logoBounce = lt < 1 ? 1 + Math.sin(lt * Math.PI) * 0.08 * (1 - lt) : 1;
    const logoScale = (0.82 + 0.18 * Math.min(1, lt * 1.25)) * logoBounce;

    ctx.save();
    ctx.translate(167.4, 78.8 - prepOut * 45);
    ctx.rotate(-1.5 * DEG2RAD);
    ctx.scale(logoScale, logoScale);
    this.assets.drawKey(ctx, 'title_pede', 66 - 167.4, 36 - 78.8);
    ctx.restore();

    ctx.save();
    ctx.translate(350.2, 99.2 - prepOut * 45);
    ctx.rotate(1.5 * DEG2RAD);
    ctx.scale(logoScale, logoScale);
    this.assets.drawKey(ctx, 'title_off', 274 - 350.2, 56 - 99.2);
    ctx.restore();

    const flowerScale = (this.bAlign ? 0.255 : 0.238) * logoScale;
    this.assets.drawAnim(ctx, 'title_flower', 0, 260, 134 - prepOut * 45, { scaleX: flowerScale, scaleY: flowerScale });

    if (!flags.timer_mode) {
      this.assets.drawAnim(ctx, 'trial_badge', 0, 354, 145 - prepOut * 40);
    }

    // Black perforated filmstrip banner (y = 202 + Math.random(), tilted -1 deg)
    ctx.save();
    ctx.translate(240, 202.5 + Math.random());
    ctx.rotate(-0.017);
    ctx.fillStyle = '#2d2d2d';
    ctx.fillRect(-260, -45, 520, 90);
    // Clip slide inside filmstrip
    ctx.save();
    ctx.beginPath();
    ctx.rect(-240, -35, 480, 70);
    ctx.clip();
    this.assets.drawAnim(ctx, 'filmstrip', this.filmSlideIdx, this.filmSlideX - 240, 0);
    ctx.restore();
    // Crisp white sprocket holes scrolling along top & bottom edges
    ctx.fillStyle = '#f8fbff';
    for (let sx = -264 - this.filmSprocketOff; sx < 268; sx += 24) {
      ctx.beginPath();
      ctx.roundRect(sx, -42, 11, 7, 1.5);
      ctx.roundRect(sx, 35, 11, 7, 1.5);
      ctx.fill();
    }
    ctx.restore();

    // XP Panel (left side, slides in to x=137, y=285)
    const xpX = -200 + 337 * ease;
    const xpY = 285;
    this.assets.drawAnim(ctx, 'xp_panel_bg', 0, xpX, xpY);

    // Live XP number inside white pill
    ctx.save();
    ctx.fillStyle = '#4092df';
    ctx.font = '900 13px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatCommas(this.store.xp), xpX + 70, xpY + 2);
    ctx.restore();

    // 9 XP power-up icon buttons with 3-tier level badges (Lv.1 green / Lv.2 blue / Lv.3 gold)
    for (const item of POWERUP_ITEMS) {
      const ix = xpX + item.x;
      const iy = xpY + item.y;
      const isHover = this.hoveredPowerup === item;
      const lv = this.store.getItemLevel(item.key);
      const sc = isHover ? 1.68 : 1.5;
      const iconAlpha = lv >= 1 || isHover ? 1 : 0.85;
      if (item.customIcon) {
        const r = 7.9 * sc;
        ctx.save();
        ctx.globalAlpha = iconAlpha;
        ctx.translate(ix, iy);
        // Glossy cyan-indigo homing medallion matching the 8 classic orbs
        const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.12, 0, 0, r);
        grad.addColorStop(0, isHover ? '#b8ffff' : '#8ef7ff');
        grad.addColorStop(0.5, isHover ? '#0eb8ff' : '#0092e0');
        grad.addColorStop(1, '#093c8a');
        ctx.fillStyle = grad;
        ctx.strokeStyle = isHover ? '#ffffff' : '#082c66';
        ctx.lineWidth = isHover ? 2 : 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Top gloss highlight
        ctx.fillStyle = 'rgba(255,255,255,0.34)';
        ctx.beginPath();
        ctx.ellipse(-r * 0.16, -r * 0.42, r * 0.48, r * 0.24, -0.25, 0, Math.PI * 2);
        ctx.fill();

        // Crisp homing target reticle + glowing center lock dot
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.5, 0, Math.PI * 2);
        ctx.stroke();
        const tIn = r * 0.3;
        const tOut = r * 0.76;
        ctx.beginPath();
        ctx.moveTo(-tOut, 0); ctx.lineTo(-tIn, 0);
        ctx.moveTo(tIn, 0);  ctx.lineTo(tOut, 0);
        ctx.moveTo(0, -tOut); ctx.lineTo(0, -tIn);
        ctx.moveTo(0, tIn);  ctx.lineTo(0, tOut);
        ctx.stroke();
        ctx.fillStyle = '#ffe96b';
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.19, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        const overKey = `${item.id}_over`;
        const btnKey = isHover && this.assets.getFrame(overKey) ? overKey : `${item.id}_up`;
        this.assets.drawKey(ctx, btnKey, ix, iy, {
          scaleX: sc, scaleY: sc, alpha: iconAlpha,
        });
      }
      if (lv >= 1) {
        const badgeCol = lv >= 3 ? '#e89b00' : lv === 2 ? '#1f8ce6' : '#45b528';
        ctx.save();
        ctx.fillStyle = badgeCol;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(ix + 10, iy - 10, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 8px "Trebuchet MS", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(lv), ix + 10, iy - 9.6);
        ctx.restore();
      }
    }

    // Description box text at bottom of XP Panel
    ctx.save();
    ctx.fillStyle = '#232323';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const descItem = this.hoveredPowerup;
    let line1;
    let line2;
    let line2Col = '#3a3a3a';
    if (descItem) {
      const lv = this.store.getItemLevel(descItem.key);
      line1 = `${descItem.title} · Lv.${lv}/3`;
      if (lv >= 3) {
        line2 = `MAX Lv.3 (${skillTierSummary(descItem.key, 3)} · 可叠加)`;
        line2Col = '#c47900';
      } else {
        const nextEffect = skillTierSummary(descItem.key, lv + 1);
        line2 = `Lv.${lv + 1}: ${formatCommas(descItem.xpCosts[lv])} XP · ${nextEffect}`;
        line2Col = lv >= 1 ? '#1a6ec4' : '#3a3a3a';
      }
    } else {
      line1 = '9种技能3级强化 · 含子弹追踪/可叠加';
      line2 = `点击图标升级 · 蝴蝶 ${this.store.butterflyCount()}/36`;
    }
    ctx.font = '800 10px "Trebuchet MS", sans-serif';
    ctx.fillText(line1, xpX - 84, xpY + 111);
    ctx.font = '700 9.5px "Trebuchet MS", sans-serif';
    ctx.fillStyle = line2Col;
    ctx.fillText(line2, xpX - 84, xpY + 129);
    ctx.restore();

    // Right-side 5 Mode Buttons (Timer, Arcade, Survival, Free Play [replaces Purchase], Musou x3)
    const btnOutShift = prepOut * prepOut * 220;
    for (const id of ['timer', 'arcade', 'survival', 'freeplay', 'musou']) {
      const b = this._getTitleButtonRect(id);
      const hover = !this.transition && this._hitTitleBtn(id, this.mouseX, this.mouseY);
      if (b.custom) {
        this._drawCustomModeButton(ctx, id, b.x + btnOutShift, b.y, b.w, hover);
      } else {
        this.assets.drawKey(ctx, hover ? b.key + '_over' : b.key + '_up', b.x + btnOutShift, b.y, { scaleX: b.sc, scaleY: b.sc });
      }
    }

    // Display mouse pointer toggle (bottom center)
    const mX = 600 - 413.7 * ease;
    this.assets.drawAnim(ctx, 'm_toggle_bg', 0, mX, 464);
    this.assets.drawAnim(ctx, 'm_toggle_icon', this.store.mhide ? 1 : 0, mX + 1.5, 456.2, { scaleX: 0.78, scaleY: 0.78 });

    // v1.3 version stamp (cleanly inside bottom margin)
    ctx.save();
    ctx.fillStyle = '#444444';
    ctx.font = '600 10px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('v1.3', 432, 473);
    ctx.restore();

    // Collected Butterflies fluttering across the title screen (or aligned in 6x6 showcase!)
    for (const b of this.titleButterflies) {
      const a = Math.max(0, Math.min(1, b.alpha / 100));
      this.assets.drawAnim(ctx, 'fly_shad', 0, b.x, b.y + 13 - Math.random() * 2, {
        scaleX: 0.75, scaleY: 0.75, alpha: 0.5 * a,
      });
      const flap = this.assets.manifest.butterflyFlap[b.flap % 44] || [1, 1];
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(b.x, b.y);
      ctx.rotate(b.rot * DEG2RAD);
      ctx.scale(0.75, 0.75);
      this.assets.drawAnim(ctx, 'bfly_rwing', b.wing - 1, 1.8, 0, { scaleX: flap[0] });
      this.assets.drawAnim(ctx, 'bfly_lwing', b.wing - 1, -1.8, 0, { scaleX: flap[1] });
      this.assets.drawKey(ctx, 'bfly_body', 0, 0);
      ctx.restore();
    }

    ctx.restore();
  }

  _drawCustomModeButton(ctx, id, x, y, w, hover) {
    const isMusou = id === 'musou';
    ctx.save();
    ctx.translate(x, y);
    if (hover) ctx.scale(1.035, 1.035);

    const capW = w - 16;
    const capH = 20;
    const r = 18.5;

    // Right rounded pill bar (matching original timer/arcade/survival capsule art)
    ctx.fillStyle = isMusou
      ? (hover ? '#fff0d6' : '#fff7eb')
      : (hover ? '#e4fff4' : '#ffffff');
    ctx.strokeStyle = isMusou ? '#7a2208' : '#0c4c54';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(4, -capH / 2, capW, capH, capH / 2);
    ctx.fill();
    ctx.stroke();

    // Two-tone crisp label inside capsule
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    if (isMusou) {
      ctx.font = '900 11.5px "Trebuchet MS", "Arial Black", sans-serif';
      ctx.fillStyle = '#e85012';
      ctx.fillText('无双', 25, 0.5);
      ctx.fillStyle = '#b51818';
      ctx.fillText('musou ×3', 53, 0.5);
    } else {
      ctx.font = '900 11.5px "Trebuchet MS", "Arial Black", sans-serif';
      ctx.fillStyle = '#18a384';
      ctx.fillText('畅玩', 25, 0.5);
      ctx.fillStyle = '#1674b5';
      ctx.fillText('free play', 53, 0.5);
    }

    // Left double-ring circular badge
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = isMusou ? '#7a2208' : '#0c4c54';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Colored inner medallion
    const grad = ctx.createRadialGradient(-4, -5, 2, 0, 0, r - 3.5);
    if (isMusou) {
      grad.addColorStop(0, hover ? '#ffdf5e' : '#ffbf36');
      grad.addColorStop(1, hover ? '#f03e12' : '#d62e0c');
    } else {
      grad.addColorStop(0, hover ? '#5bf2c2' : '#3ee0ad');
      grad.addColorStop(1, hover ? '#139c7e' : '#108270');
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r - 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = isMusou ? '#7a2208' : '#0c4c54';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Emblem inside medallion
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    if (isMusou) {
      ctx.font = '900 12.5px "Trebuchet MS", "Arial Black", sans-serif';
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#691303';
      ctx.strokeText('×3', 0, 0.5);
      ctx.fillStyle = '#fff5b8';
      ctx.fillText('×3', 0, 0.5);
    } else {
      ctx.font = '900 19px "Trebuchet MS", Arial, sans-serif';
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#084740';
      ctx.strokeText('∞', 0, 0.5);
      ctx.fillStyle = '#ffffff';
      ctx.fillText('∞', 0, 0.5);
    }

    ctx.restore();
  }

  _renderReportCard(ctx) {
    const r = this.report;
    const sc = (100 + r.scaler) / 100;
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.rotate(2 * DEG2RAD);
    ctx.scale(sc, sc);

    // Subtle card drop shadow (scaled by renderScale for HiDPI consistency)
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.32)';
    ctx.shadowBlur = 12 * this.renderScale;
    ctx.shadowOffsetX = 4 * this.renderScale;
    ctx.shadowOffsetY = 6 * this.renderScale;
    this.assets.drawAnim(ctx, 'report_card', 0, 0, 0);
    ctx.restore();

    // Dynamic numbers matching SWF DefineEditText 823/824/825 (#a76581, right-aligned before '%')
    ctx.fillStyle = '#a76581';
    ctx.font = '800 18.5px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(r.txtRound, 91, -48.8);
    ctx.fillText(r.txtEffic, 89.5, -6.95);
    ctx.fillText(r.txtHead, 91, 34.9);

    if (r.showGrade) {
      this.assets.drawAnim(ctx, 'grades', r.gradeIdx, 61, 100, { rot: r.gradeRot });
    }
    ctx.restore();
  }

  _renderScores(ctx) {
    const s = this.scoreScreen;
    ctx.save();
    ctx.translate(240, s.y);

    // Torn-style notebook card panel
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.28)';
    ctx.shadowBlur = 16 * this.renderScale;
    ctx.shadowOffsetY = 6 * this.renderScale;
    ctx.fillStyle = '#fdfefe';
    ctx.strokeStyle = '#0e4a52';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-172, -196, 344, 396, 16);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Header
    ctx.textBaseline = 'middle';
    const modeNames = {
      timer: 'Timer Mode',
      survivor: 'Survival Mode',
      arcade: 'Arcade Mode',
      freeplay: '畅玩模式 (Free Play)',
      musou: '无双模式 (Musou ×3)',
    };
    const modeLabel = modeNames[s.result.mode] || 'Arcade Mode';
    ctx.fillStyle = '#156280';
    ctx.font = '900 22px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('High Scores', 0, -172);

    // Last run summary strip
    ctx.fillStyle = '#eef5fb';
    ctx.strokeStyle = '#c4d9ea';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(-156, -150, 312, 54, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1b2c3b';
    ctx.font = '900 16px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${modeLabel}: ${formatCommas(s.result.score)}`, -144, -131);
    ctx.fillStyle = '#3b5970';
    ctx.font = '700 11.5px "Trebuchet MS", sans-serif';
    ctx.fillText(`Grade ${s.gradeLetter} · Round ${s.result.round} · +${formatCommas(s.xpGain)} XP · 🦋 ${this.store.butterflyCount()}/36`, -144, -110);

    // 5 Mode tabs
    const tabs = [
      { id: 'arcade',   label: 'Arcade',   x: -158 },
      { id: 'survivor', label: 'Survival', x: -94  },
      { id: 'timer',    label: 'Timer',    x: -30  },
      { id: 'freeplay', label: '畅玩',      x: 34   },
      { id: 'musou',    label: '无双×3',    x: 98   },
    ];
    for (const tb of tabs) {
      const active = this.scoreTab === tb.id;
      ctx.fillStyle = active
        ? (tb.id === 'musou' ? '#df4a14' : tb.id === 'freeplay' ? '#149e80' : '#228bd6')
        : '#e4eef6';
      ctx.beginPath();
      ctx.roundRect(tb.x, -84, 60, 26, 7);
      ctx.fill();
      ctx.fillStyle = active ? '#ffffff' : '#35536b';
      ctx.font = '800 11px "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(tb.label, tb.x + 30, -71);
    }

    // Score table (top 8)
    const rows = this.store.getScores(this.scoreTab).slice(0, 8);
    if (rows.length === 0) {
      ctx.fillStyle = '#6f8496';
      ctx.font = '600 13px "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('No scores recorded in this mode yet!', 0, 26);
    } else {
      rows.forEach((row, i) => {
        const ry = -38 + i * 23;
        if (i % 2 === 0) {
          ctx.fillStyle = '#f4f8fc';
          ctx.fillRect(-156, ry - 11, 312, 22);
        }
        ctx.fillStyle = i === 0 ? '#d98600' : '#4a6073';
        ctx.font = '800 12px "Trebuchet MS", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(`#${i + 1}`, -148, ry);
        ctx.fillStyle = '#182836';
        ctx.fillText(formatCommas(row.score), -114, ry);
        ctx.fillStyle = '#536c80';
        ctx.font = '700 11px "Trebuchet MS", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`Rd ${row.round} · ${row.grade || '-'}`, 148, ry);
      });
    }

    // Action buttons: Play Again / Main Menu
    const overAgain = this.mouseX >= 92 && this.mouseX <= 234 && this.mouseY >= 394 && this.mouseY <= 428;
    const overMenu = this.mouseX >= 246 && this.mouseX <= 388 && this.mouseY >= 394 && this.mouseY <= 428;

    ctx.fillStyle = overAgain ? '#78c338' : '#65ad2b';
    ctx.beginPath();
    ctx.roundRect(-148, 154, 142, 34, 9);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 14px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Play Again', -77, 171);

    ctx.fillStyle = overMenu ? '#2f9ae6' : '#2183cb';
    ctx.beginPath();
    ctx.roundRect(6, 154, 142, 34, 9);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText('Main Menu', 77, 171);

    ctx.restore();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__pedeApp = new PedeOffApp();
});
