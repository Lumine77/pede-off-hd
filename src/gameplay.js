import { aabbOverlap } from './assets.js';
import { formatCommas, skillDurationFrames } from './storage.js';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const W = 24;
const H = 16;
const LEFT_EDGE = -216;
const RIGHT_EDGE = 192;
const BOTTOM_EDGE = 480;
const TOP_EDGE = 368;
const MAX_SHROOM_ROW = 26; // Last 3 rows (27, 28, 29) never spawn flowers!

function makeGrid(cols, rows, fill = 0) {
  return Array.from({ length: cols }, () => new Array(rows).fill(fill));
}

export class GameplaySession {
  constructor({ assets, audio, store, mode, onMessage, onFinish }) {
    this.assets = assets;
    this.audio = audio;
    this.store = store;
    this.gameMode = mode; // 'arcade' | 'survivor' | 'timer' | 'freeplay' | 'musou'
    this.isFreeplay = mode === 'freeplay' || mode === 'musou';
    this.isMusou = mode === 'musou';
    this.onMessage = onMessage;
    this.onFinish = onFinish;

    const flags = store.getFlags();
    this.flags = flags;
    this.levels = flags.levels || store.getLevels();

    // Parent / root-level variables from frame_116/DoAction.as
    this.gameOver = false;
    this.actualScore = 0;
    this.lives = (mode === 'survivor' || this.isFreeplay) ? 0 : 3;
    this.safe = true;
    this.endRound = 0;
    this.accuracy = 1;
    this.headshot = 0;
    this.shots = 1;

    // 20x30 grid
    this.shrooms = makeGrid(20, 30, 0);
    this.shroomObjs = makeGrid(20, 30, null);

    // Controller state from PlaceObject2_806_4 onClipEvent(load)
    this.cx = 240;
    this.cy = 0;
    this.gmode = 0;
    this.gstyle = 'normal';
    this.gamePaused = false;
    this.shake = 0;
    this.gtimer = 0;
    this.shroomCount = 0;
    this.shroomFill = this.isMusou ? 26 : 30;
    this.round = 1;
    this.multi = 1;
    this.musTune = 'tune02';
    this.panic = false;

    // Blur / Glow / Lightning flash state
    this.blurVal = 0;
    this.gfa = 0;
    this.gfinc = 2;
    this.cloudFlashAlpha = 0;
    this.pauseMsgTicks = 0;
    this._blurCanvas = document.createElement('canvas');
    this._blurCtx = this._blurCanvas.getContext('2d');

    // Stackable 3-tier Power-up state (base 3s = 108f; Freeze +1s/+2s, others x2)
    this.pupTimers = { triple: 0, shield: 0, frozen: 0, burst: 0, goo: 0, homing: 0 };
    this.pupMaxTimers = { triple: 108, shield: 108, frozen: 108, burst: 108, goo: 108, homing: 108 };
    this.frozen = false;
    this.powerUps = []; // Multiple falling orbs allowed simultaneously
    const moreLv = this.levels.p_more || 0;
    const basePRandom = moreLv >= 3 ? 3 : moreLv === 2 ? 6 : moreLv === 1 ? 12 : 30;
    this.pRandom = this.isMusou ? Math.max(2, Math.floor(basePRandom / 2)) : basePRandom;
    this.bspeedStacks = 0;
    this.shspeedStacks = 0;

    // Hit grace period & Musou rapid fire / reinforcement counters
    this.hitInvuln = 0;
    this.fireCooldown = 0;
    this.laserSfxCd = 0;
    this.musouReinforceTimer = 0;
    this.musouReinforces = 0;

    // Enemy spawning params & arrays
    this.pedeDepth = 0;
    this.pede = [];
    this.velocity = this.isMusou ? 5 : 4;
    this.maxVelocity = 14;
    this.pedeLength = 8 + Math.floor(this.velocity / 3);
    this.frm = 1;
    this.pedeY = 0;
    this.chCount = 0;
    this.pCount = 0;
    this.chscVisibleCount = 0;
    this.chscColors = [];
    this.chscTick = 0;

    this.spiders = [];
    this.spiderDepth = 0;
    this.spiderVel = 3;
    this.spiderRand = this.isMusou ? 110 : 400;
    this.spVel = 1;
    this.spLen = this.isMusou ? 3 : 1;
    this.feedbackLines = [];
    this.feedbackAlpha = 0;
    this.feedbackSafe = true;

    this.fleas = [];
    this.fleaDepth = 0;
    this.fleaVel = 4;
    this.fleaRand = this.isMusou ? 140 : 500;
    this.fleaLen = this.isMusou ? 3 : 1;
    this.fleaSigns = [];

    this.buttOn = false;
    this.butt = null;
    this.bflyRand = this.isMusou ? 450 : 1500;
    this.bstore = store.hasAchievement('flies');

    this.flyOn = false;
    this.fly = null;
    this.goos = [];
    this.gooMax = this.isMusou ? 3 : 1;
    this.smGoo = [];
    this.smGooD = 0;

    this.ufoOn = false;
    this.ufo = null;
    this.ufoRand = this.isMusou ? 340 : 1250;

    this.shells = [];
    this.shellDepth = 17000;

    this.rocks = [];
    this.rockRand = this.isMusou ? 240 : 800;
    this.rockLen = this.isMusou ? 3 : 1;

    this.zombies = [];
    this.zomVel = 1.5;

    this.hhouseOn = false;
    this.hhouse = null;
    this.bats = [];
    this.batPos = 12;
    this.batsOn = 0;
    this.batLen = 0;
    this.batDepth = 0;
    this.batC = 0;
    this.batVel = 6;

    this.dragonOn = false;
    this.dragon = null;
    this.eggs = [];
    this.edepth = 0;
    this.eggRand = this.isMusou ? 0.025 : 0.01;

    this.cloudOn = false;
    this.cloud = null;
    this.zapp = null;

    this.flShroom = [];
    this.shcol = 0;
    this.shrow = 0;
    this.shVel = 6;

    // Bullets & VFX & Popups (Musou permanent 3x attack speed!)
    this.bullets = [];
    this.bulletDepth = 0;
    this.maxBullets = this.isMusou ? 3 : 1;
    this.bulletNo = 0;
    this.bulletDamage = 5;
    this.bulletVel = 8;
    this.shFriction = 12;

    this.vfxList = [];
    this.scorePopups = [];

    // Timer mode state
    this.timerRand = 250;
    this.timerCounter = 0;

    // HUD state (PlaceObject2_814, 816, 302, 812)
    this.displayScore = 0;
    this.scoreHudX = 600;
    this.scoreHudTarget = 478;
    this.nextLives = 20000;
    this.nextUp = 30000;
    this.ach100k = false;
    this.ach500k = false;
    this.achMill = false;
    this.ach250ks = false;

    this.roundHudX = -16;
    this.timerHudX = -16;
    this.lifeDisplayed = -999;
    this.lifeShake = 0;

    // Mouse-off warning (PlaceObject3_812_7)
    this.mOffWarning = false;
    this.mOffTimer = 0;
    this.mOffX = -200;
    this.mOffXTarget = -200;

    // Input state
    this.mouseX = 240;
    this.mouseY = 410;
    this.mdown = false;
    this.safeToClick = true;
    this.keys = new Set();

    // Ship
    this.ship = {
      x: 0,
      y: 400,
      xtarget: 0,
      ytarget: 400,
      dead: false,
      visible: true,
      frm: 1,
      fric: this.shFriction,
      fricTarget: this.shFriction,
      pup: 'empty',
      maxx: 15,
      shieldVisible: false,
      shieldFrame: 0,
      gunkVisible: false,
      gunkFrame: 0,
      alpha: 1,
      depth: 20000,
    };

    // Start gameplay music: ascend stinger + tune02 loop
    this.audio.playMusic('tune02', 0, 'ascend');
  }

  getShroom(col, row) {
    if (col < 0 || col >= 20 || row < 0 || row >= 30) return 0;
    return this.shrooms[col][row];
  }

  getShroomObj(col, row) {
    if (col < 0 || col >= 20 || row < 0 || row >= 30) return null;
    return this.shroomObjs[col][row];
  }

  setShroom(col, row, val) {
    if (col >= 0 && col < 20 && row >= 0 && row < 30) {
      this.shrooms[col][row] = val;
    }
  }

  setShroomObj(col, row, obj) {
    if (col >= 0 && col < 20 && row >= 0 && row < 30) {
      this.shroomObjs[col][row] = obj;
    }
  }

  awardAch(id) {
    const isNew = this.store.awardAchievement(id);
    if (!isNew) return;
    this.onMessage('Congratulations!', 60, 140);
    const msgs = {
      '250ks': '250,000 in Survivor mode!',
      multiten: 'You earned the x10 multiplier',
      millarcade: 'One million in arcade mode',
      '100k': '100,000 in arcade mode',
      '500k': '500,000 in arcade mode',
      haunted: 'You saw the haunted house',
      flies: 'You collected 18 butterflies!',
    };
    if (msgs[id]) this.onMessage(msgs[id], 60, 170);
  }

  shouldHideCursor() {
    if (this.gmode >= 99 || this.gamePaused || this.ship.dead) return false;
    return this.mouseY >= TOP_EDGE && this.store.mhide && !this.ship.gunkVisible && this.safeToClick;
  }

  // ==================== HITBOXES ====================
  shipBox() {
    // Ship crystal sprite is ~16x16 centered around (x+8, y+8)
    const key = this.assets.getAnimKey('ship', Math.max(0, Math.min(8, Math.floor(this.ship.frm) - 1)));
    return this.assets.getBox(key, this.ship.x, this.ship.y) || {
      x1: this.ship.x, y1: this.ship.y, x2: this.ship.x + 16, y2: this.ship.y + 16,
    };
  }

  pedeBox(seg) {
    // In Sprite 132: body placed at (0, -22.5) ~ 20x20, head at (0, -25) ~ 20x20
    return {
      x1: seg.x - 1,
      y1: seg.y - 23,
      x2: seg.x + 21,
      y2: seg.y - 1,
    };
  }

  bulletBox(b) {
    const key = this.assets.getAnimKey(b.bname, 0);
    return this.assets.getBox(key, b.x, b.y) || {
      x1: b.x - 3, y1: b.y - 8, x2: b.x + 3, y2: b.y + 8,
    };
  }

  // ==================== SPAWNERS ====================
  showScore(val, xc, yc, color = '#ffffff') {
    let text = String(val);
    if (typeof val === 'number' && this.multi > 1) text += ' x ' + this.multi;
    if (this.scorePopups.length > 60) this.scorePopups.shift();
    this.scorePopups.push({ text, x: xc, y: yc, age: 0, maxAge: 30, color });
  }

  spawnVfx(vx, vy, part, num) {
    if (part === 'bullfx' && this.vfxList.length > 110) return;
    for (let i = 0; i < num; i++) {
      let x = vx, y = vy, xvel = 0, yvel = 0, yacc = 0, rot = 0, rvel = 0, maxAge = 30;
      switch (part) {
        case 'fragment':
          x = vx + Math.random() * 16;
          y = vy + Math.random() * 12;
          xvel = Math.random() * 6 - 3;
          yvel = Math.random() * 3 - 3;
          yacc = 0.3;
          rot = Math.random() * 360;
          rvel = 1;
          maxAge = 44;
          break;
        case 'rocks':
          x = vx + Math.random() * 16 - 8;
          y = vy - Math.random() * 12;
          xvel = Math.random() * 6 - 3;
          yvel = 2 - Math.random() * 5;
          yacc = 0.5 + Math.random() * 0.3;
          rot = Math.random() * 360;
          rvel = 4;
          maxAge = 23;
          break;
        case 'shroom_frag1':
        case 'shroom_frag2':
        case 'shroom_frag3':
          x = vx + 8 + Math.random() * 8;
          y = vy - 10 + Math.random() * 8;
          xvel = Math.random() * 3 - 1.5;
          yvel = Math.random() * 1.5 - 2;
          yacc = 0.1;
          rot = Math.random() * 360;
          rvel = 4;
          maxAge = 20;
          break;
        case 'spirit':
          xvel = 1 - Math.random() * 2;
          yvel = Math.random() - 2.5;
          maxAge = 30;
          break;
        case 'bullfx':
          xvel = 0.2 - Math.random() * 0.4;
          yvel = Math.random() - 2;
          maxAge = 18;
          break;
        case 'kaboom':
          maxAge = 36;
          break;
        case 'splat':
          maxAge = 15;
          break;
      }
      this.vfxList.push({ part, x, y, xvel, yvel, yacc, rot, rvel, age: 0, maxAge });
    }
  }

  fillShrooms(number) {
    for (let i = 0; i < number; i++) {
      const col = 1 + Math.floor(Math.random() * 17);
      let row = Math.floor(Math.random() * 23);
      if (row === 0 && col < 10) row = 1;
      if (row === 0 && col > 20) row = 1;
      if (this.getShroom(col, row) === 0) {
        this.setShroom(col, row, 1);
        this.createShroom(col, row);
      }
    }
  }

  createShroom(col, row) {
    if (col < 0 || col >= 20 || row < 0 || row > MAX_SHROOM_ROW) return null;
    const mushType = Math.min(1 + Math.floor(Math.random() * 3), 3);
    const obj = {
      col,
      row,
      x: col * W - 240,
      y: row * H + H,
      mushType,
      health: 0,
      hits: 0,
      scale: 1, // 1..100
      stat: 'appear',
      vers: 'normal',
      s: 1,
      z: 0,
      shake: 0,
      xv: 0,
      yv: 0,
      animFrame: 0,
      evilFrame: 0,
      shieldFrame: 0,
      hasShad: false,
      shadX: 12,
      shadY: 4,
      depth: 450 + row * 500 + col,
      removed: false,
    };
    this.setShroomObj(col, row, obj);
    return obj;
  }

  damageShroom(col, row, damage) {
    const sh = this.getShroomObj(col, row);
    if (!sh || sh.removed) return;
    sh.health += damage;
    if (sh.vers === 'normal') {
      if (sh.health > 19) {
        sh.removed = true;
        this.setShroomObj(col, row, null);
        this.setShroom(col, row, 0);
      }
    } else if (sh.vers === 'shield') {
      sh.shake = 10;
      if (sh.health > 19) {
        sh.health = 0;
        sh.vers = 'normal';
        sh.hits = 0;
        this.setShroom(col, row, 1);
        this.createShell(col, row);
      }
    }
  }

  createShell(col, row) {
    this.shells.push({
      x: col * W - 240 + W / 2,
      y: row * H,
      xvel: 4 - Math.random() * 8,
      yvel: -1 - Math.random() * 2,
      rot: 0,
      hits: 0,
      score: 10,
      depth: this.shellDepth++,
    });
    if (this.shellDepth > 17499) this.shellDepth = 17000;
  }

  hitShell(s) {
    s.hits++;
    s.xvel += 3 - Math.random() * 6;
    s.yvel = -1 - Math.random() * 2;
    this.showScore(s.score, s.x + 8, s.y - 16);
    this.actualScore += s.score * this.multi;
    s.score = Math.min(s.score + 10, 500);
  }

  createPede(dirn, length, vel) {
    const created = [];
    for (let i = 0; i < length; i++) {
      const idx = this.pedeDepth;
      const seg = {
        id: 'pede' + idx,
        part: i === 0 ? 'head' : 'body',
        depthBase: 100 - idx,
        depth: 100 - idx,
        x: 0,
        y: this.gstyle === 'normal' ? H : this.pedeY,
        vel,
        dir: dirn,
        switchDir: dirn,
        row: 0,
        oldRow: 0,
        upDown: 'down',
        tX: [],
        tY: [],
        tDir: [],
        firstShot: false,
        score: 0,
        baby: null,
        daddy: null,
        grandad: null,
        // Body animation (Sprite 118)
        legFrm: (this.frm * 15) % 60,
        artFrame: ((this.round - 1) % 3) * 4 + this.frm, // 0..11
        // Head animation (Sprite 131)
        headType: Math.random() < 0.5 ? 2 : 1,
        headY: -25,
        headYVel: -1.3,
        headPose: dirn === 'left' ? 'left' : dirn === 'down' ? 'front' : 'right',
        removed: false,
      };
      this.frm = (this.frm + 1) % 4;

      if (dirn === 'right') seg.x = -240 - i * 17;
      else if (dirn === 'left') seg.x = 240 + i * 17;
      else if (dirn === 'down') {
        seg.y = H;
        seg.x = Math.floor(Math.random() * 18) * W - (240 - W);
        seg.switchDir = Math.random() < 0.5 ? 'right' : 'left';
      }

      this.pede.push(seg);
      created.push(seg);
      if (i > 0) {
        const prev = created[i - 1];
        prev.baby = seg;
        seg.daddy = prev;
      }
      seg.grandad = created[0];
      this.pedeDepth++;
    }
  }

  createBullet(xpos, ypos, veloc, enm, bname, pup, xveloc = 0) {
    const isFlare = pup === 'flare';
    if (isFlare && this.bullets.length >= 160) return;
    const hasTriple = !enm && !isFlare && (pup === 'triple' || this.pupTimers.triple > 0);
    const bz = hasTriple ? 3 : 1;
    for (let pupi = 0; pupi < bz; pupi++) {
      let yv, xv, rot, original;
      if (!isFlare) {
        if (pupi === 0) {
          yv = veloc; xv = 0; rot = 0; original = true;
        } else if (pupi === 1) {
          yv = veloc / 2; xv = veloc / 4; rot = 23; original = false;
        } else {
          yv = veloc / 2; xv = -veloc / 4; rot = -23; original = false;
        }
      } else {
        xv = xveloc; yv = veloc; rot = 0; original = false;
      }

      const depth = 19000 + this.bulletDepth;
      this.bulletDepth = (this.bulletDepth + 1) % 500;
      const by = Math.floor(ypos / H) * H;
      if (!enm && pupi === 0 && !isFlare) this.bulletNo++;

      this.bullets.push({
        x: xpos,
        y: by,
        xvel: xv,
        yvel: yv,
        rot,
        bname,
        col: Math.floor((xpos + 240) / W),
        row: Math.floor((by - H) / H),
        enemy: enm,
        original,
        isFlare,
        depth,
      });
    }
  }

  createPowerUp(px, py) {
    // Allow up to 3 falling orbs on screen and never block drops when buffs are active!
    if (this.powerUps.length >= 3 || this.gstyle !== 'normal') return;
    const prand = Math.min(1 + Math.floor(Math.random() * 10), 10);
    let ok = false;
    const f = this.flags;
    if (prand === 1 && f.p_triple) ok = true;
    else if (prand === 2 && f.p_shield) ok = true;
    else if (prand === 3 && f.p_clock) ok = true;
    else if ((prand === 4 || prand === 5) && f.p_speed) ok = true;
    else if ((prand === 6 || prand === 7) && f.p_sh_speed) ok = true;
    else if (prand === 8 && f.p_goo) ok = true;
    else if (prand === 9 && f.p_burst) ok = true;
    else if (prand === 10 && f.p_homing) ok = true;

    if (!ok) return;
    this.audio.playSfx('p_up');
    this.powerUps.push({
      x: px,
      y: py,
      stat: prand,
      yvel: -3,
      xvel: 2 - Math.random() * 4,
      age: 0,
    });
  }

  givePup(pupType) {
    // All power-ups stack simultaneously!
    // Base duration = 3s; Freeze: Lv.1=3s, Lv.2=4s (+1s), Lv.3=6s (+2s); Others: Lv.1=3s, Lv.2=6s (x2), Lv.3=12s (x2)
    const lv = this.levels;
    switch (pupType) {
      case 1: {
        const dur = skillDurationFrames('p_triple', lv.p_triple || 1);
        this.pupTimers.triple += dur;
        this.pupMaxTimers.triple = Math.max(this.pupMaxTimers.triple, this.pupTimers.triple);
        this.audio.playSfx('t_shot');
        break;
      }
      case 2: {
        const dur = skillDurationFrames('p_shield', lv.p_shield || 1);
        this.pupTimers.shield += dur;
        this.pupMaxTimers.shield = Math.max(this.pupMaxTimers.shield, this.pupTimers.shield);
        this.ship.shieldVisible = true;
        this.audio.playSfx('shield');
        break;
      }
      case 3: {
        const dur = skillDurationFrames('p_clock', lv.p_clock || 1);
        this.pupTimers.frozen += dur;
        this.pupMaxTimers.frozen = Math.max(this.pupMaxTimers.frozen, this.pupTimers.frozen);
        this.safe = false;
        this.frozen = true;
        this.gfinc = 2;
        this.audio.playSfx('t_freeze');
        break;
      }
      case 4:
      case 5: {
        const bLv = lv.p_bspeed || 1;
        const step = bLv >= 3 ? 0.8 : bLv === 2 ? 0.45 : 0.25;
        const cap = bLv >= 3 ? 20 : bLv === 2 ? 17 : 14;
        if (this.bulletVel < cap) {
          this.bulletVel = Math.min(cap, +(this.bulletVel + step).toFixed(2));
        }
        this.bspeedStacks++;
        this.audio.playSfx('b_speed');
        break;
      }
      case 6:
      case 7: {
        const sLv = lv.p_sh_speed || 1;
        const step = sLv >= 3 ? 1.5 : sLv === 2 ? 1.0 : 0.5;
        const minFric = sLv >= 3 ? 1.0 : sLv === 2 ? 1.5 : 2.0;
        if (this.shFriction > minFric) {
          this.shFriction = Math.max(minFric, +(this.shFriction - step).toFixed(2));
        }
        this.shspeedStacks++;
        this.audio.playSfx('ship_speed');
        break;
      }
      case 8: {
        const dur = skillDurationFrames('p_goo', lv.p_goo || 1);
        this.pupTimers.goo += dur;
        this.pupMaxTimers.goo = Math.max(this.pupMaxTimers.goo, this.pupTimers.goo);
        this.audio.playSfx('gloop');
        break;
      }
      case 9: {
        const dur = skillDurationFrames('p_burst', lv.p_burst || 1);
        this.pupTimers.burst += dur;
        this.pupMaxTimers.burst = Math.max(this.pupMaxTimers.burst, this.pupTimers.burst);
        this.audio.playSfx('starburst');
        break;
      }
      case 10: {
        const dur = skillDurationFrames('p_homing', lv.p_homing || 1);
        this.pupTimers.homing += dur;
        this.pupMaxTimers.homing = Math.max(this.pupMaxTimers.homing, this.pupTimers.homing);
        this.audio.playSfx('t_shot');
        break;
      }
    }
  }

  createSpider() {
    const dir = Math.random() < 0.5 ? 'right' : 'left';
    this.audio.playSfx('giggle');
    const y = 400 + Math.random() * 60;
    const mult = 0.5 + (this.spVel % 1);
    const x = dir === 'left' ? 240 : -240 - W;
    const xvel = (dir === 'left' ? -1 : 1) * this.spiderVel * mult;
    const yvel = -3 - Math.random();
    const sp = {
      x,
      y,
      dir,
      xvel,
      yvel,
      stat: 'preview',
      sx: x,
      sy: y,
      syvel: yvel,
      oldx: x + 15,
      oldy: y + 15,
      anim: 'down',
      legTick: 0,
      skin: Math.floor(Math.random() * 4), // 0..3
      visible: false,
      depth: 220 + this.spiderDepth,
    };
    this.spiderDepth = (this.spiderDepth + 1) % 11;
    this.spiders.push(sp);
    this.feedbackLines = [];
  }

  createFlea() {
    let col = 1 + Math.floor(Math.random() * 17);
    if (this.round > 30 && col > 5 && col < 14) {
      col = Math.random() < 0.5
        ? 1 + Math.floor(Math.random() * 4)
        : 14 + Math.floor(Math.random() * 4);
    }
    this.fleaSigns.push({ x: col * W - 240, y: 0, age: 0, maxAge: 24 });
    const d = this.fleaDepth % 5;
    this.fleaDepth++;
    this.fleas.push({
      x: col * W - 240,
      y: -15,
      vel: this.fleaVel,
      row: -1,
      col,
      depthOffset: d,
      depth: 200 + d,
      timer: 0,
      skin: Math.floor(Math.random() * 4),
      wingFrame: 0,
    });
  }

  createButterfly() {
    const fromLeft = Math.random() < 0.5;
    const wing = Math.min(1 + Math.floor(Math.random() * 37), 36);
    this.buttOn = true;
    this.butt = {
      x: fromLeft ? -280 : 280,
      y: 120 - Math.random() * 80,
      xvel: fromLeft ? 1 : -1,
      yvel: 0.5 - Math.random(),
      rot: 0,
      wing,
      flap: 0,
    };
  }

  createFly() {
    this.audio.playSfx('buzz');
    const fromLeft = Math.random() < 0.5;
    this.flyOn = true;
    this.fly = {
      x: fromLeft ? -280 : 280,
      y: 120 - Math.random() * 80,
      mod: fromLeft ? 'right' : 'left',
      yvel: Math.random() * 0.5,
      xt: 200 - Math.random() * 400,
      t: 0,
      count: 0,
      rot: 0,
      wingFrame: 0,
    };
  }

  createGoo(gx, gy) {
    if (this.goos.length >= this.gooMax) return;
    this.goos.push({
      x: gx,
      y: gy,
      yt: TOP_EDGE + Math.random() * (480 - TOP_EDGE),
      stat: 'spit',
      age: 0,
      depth: 27004 + this.goos.length,
      groundDepth: this.goos.length,
    });
  }

  createSmallGoo(gx, gy) {
    if (this.smGoo.length >= 40) return;
    const d = this.smGooD;
    this.smGooD = (this.smGooD + 1) % 40;
    this.smGoo.push({ x: gx, y: gy, age: 0, maxAge: 143, depth: 50 + d });
  }

  createUfo() {
    this.audio.playSfx('ufo');
    this.ufoOn = true;
    this.ufo = {
      x: 0,
      y: -10,
      scan: 0,
      xt: 0,
      yt: -10,
      col: 0,
      row: 0,
      stat: 'seek',
      beamScaleY: 1,
      beamVisible: false,
      beamFrame: 0,
      lightFrame: 0,
      t: 0,
      xvel: 0,
      yvel: 0,
      z: 0,
      rot: 0,
    };
  }

  createRock() {
    const col = 1 + Math.floor(Math.random() * 17);
    const row = 1 + Math.floor(Math.random() * 19);
    if (this.getShroom(col, row) !== 0 || this.getShroom(col + 1, row) !== 0) return;
    const rx = col * W - 240;
    const ry = row * H + H - 2;
    for (const seg of this.pede) {
      if (Math.abs(seg.x - rx) < 72 && Math.abs(seg.y - ry) < 32) return;
    }
    this.audio.playSfx('rumble');
    this.shake = 20;
    this.setShroom(col, row, 10);
    this.setShroom(col + 1, row, 10);
    this.rocks.push({
      x: rx,
      y: ry,
      col,
      row,
      hit: 0,
      state: 'emerge',
      animFrame: 0,
      dead: false,
      depth: 240 + row * 500 + this.rocks.length,
    });
  }

  createZombie(col, row) {
    if (this.zombies.length >= 9) return;
    this.audio.playSfx('g_on');
    const d = this.zombies.length;
    this.zombies.push({
      x: col * W - 240 + W,
      y: row * H + H,
      d,
      depth: row * 500 + 250 + d,
      stat: 'appear',
      appearAge: 0,
      rot: 0,
      rott: 0,
      vel: this.zomVel,
      alpha: 100,
      al: -1,
      skin: Math.floor(Math.random() * 3),
    });
  }

  createHauntedHouse() {
    for (let ci = 0; ci < 6; ci++) {
      for (let ri = 0; ri < 5; ri++) {
        this.setShroom(ci + 7, ri + 5, 99);
      }
    }
    const hhouseRow = Math.floor(176 / H);
    this.hhouse = { x: 0, y: 176, depth: hhouseRow * 500 - 1000 + 490 };
    this.hhouseOn = true;
  }

  createBat(col) {
    const x = col * W - 240 + W / 2;
    const y = 160;
    const d = this.batDepth;
    this.batDepth = (this.batDepth + 1) % 40;
    this.batsOn++;
    if (this.batsOn === this.batLen) this.batLen = 0;
    this.bats.push({
      x,
      y,
      rot: 0,
      vel: this.batVel,
      animFrame: Math.floor(Math.random() * 7),
      depth: 17542 + d,
    });
  }

  createDragon() {
    this.dragonOn = true;
    const yset = 50 + Math.random() * 100;
    this.dragon = {
      x: 400,
      y: yset,
      yset,
      yvel: Math.floor(Math.random() * 180),
    };
  }

  createEgg(ex, ey) {
    const ydest = TOP_EDGE + Math.random() * (BOTTOM_EDGE - TOP_EDGE);
    const xvel = ex < 0 ? Math.random() * 2 : -Math.random() * 2;
    const d = this.edepth;
    this.edepth = (this.edepth + 1) % 50;
    this.eggs.push({
      x: ex,
      y: ey,
      ydest,
      sc: 5,
      xvel,
      yvel: -3 - Math.random() * 3,
      boom: false,
      tick: false,
      dead: 0,
      animAge: 0,
      boomAge: 0,
      depth: 27150 + d,
    });
  }

  createCloud() {
    this.cloudOn = true;
    const yset = TOP_EDGE + Math.random() * (BOTTOM_EDGE - TOP_EDGE);
    this.cloud = {
      x: 300,
      y: yset,
      yset,
      xvel: 1.5,
      stat: 'floating',
      timer: 0,
      bolt: false,
      yvel: Math.random() * 180,
      strikeFrame: 0,
    };
  }

  createZap(xc, yc) {
    this.zapp = {
      x: xc,
      y: yc,
      age: 0,
      timer: 0,
      zapped: false,
      dead: false,
    };
  }

  // ==================== WAVE / DEATH / CLEANUP ====================
  newWave() {
    if (this.velocity > this.maxVelocity) this.velocity = this.maxVelocity;
    this.pedeLength = 8 + Math.floor(this.velocity / 3);
    this.pedeDepth = 0;
    this.musouReinforceTimer = 0;
    this.musouReinforces = 0;
    let vel = this.velocity;

    if (this.round % 5 === 4 || this.round % 2 === 1) {
      if (this.musTune !== 'tune02') {
        this.musTune = 'tune02';
        this.audio.playMusic('tune02', 0, 'ascend');
      }
    }

    if (this.isMusou) {
      // Musou Mode: dual pincer centipedes + extra dropping heads every wave!
      this.createPede('right', this.pedeLength, vel);
      this.createPede('left', this.pedeLength, vel);
      const dropHeads = Math.min(2 + this.round, 7);
      const mvel = Math.min(this.velocity + 3, this.maxVelocity);
      for (let pi = 0; pi < dropHeads; pi++) {
        this.createPede('down', 1, mvel);
      }
    } else if (this.velocity > 7 && this.round % 5 < 3) {
      this.createPede('right', Math.floor(this.pedeLength / 2), vel);
      this.createPede('left', Math.floor(this.pedeLength / 2), vel);
    } else {
      this.createPede('right', this.pedeLength, vel);
    }

    let max = 0;
    if (!this.isMusou && this.round % 2 === 0) {
      max = Math.min(Math.floor(this.round / 5) + 1, 5);
      if (max > 2) {
        this.musTune = 'tune01';
        this.audio.playMusic('tune01', 14.9, 'ascend');
      }
      const mvel = Math.min(this.velocity + 3, this.maxVelocity);
      for (let pi = 0; pi < max; pi++) {
        this.createPede('down', 1, mvel);
      }
    }

    if (this.round % 5 === 3) {
      vel *= 0.7;
      if (max < 3) {
        this.musTune = 'tune03';
        this.audio.playMusic('tune03', 0, 'descend');
      }
    }

    for (let col = 0; col < 20; col++) {
      for (let r = MAX_SHROOM_ROW + 1; r < 30; r++) {
        if (this.getShroom(col, r) > 0) {
          this.setShroom(col, r, 0);
          const s = this.getShroomObj(col, r);
          if (s) s.removed = true;
          this.setShroomObj(col, r, null);
        }
      }
    }
  }

  togglePause() {
    if (this.gmode >= 99) return;
    if (this.gamePaused) {
      this.safe = !this.frozen;
      this.gamePaused = false;
      this.pauseMsgTicks = 0;
      this.gmode = this._prePauseGmode !== undefined ? this._prePauseGmode : 1;
    } else if (this.gmode === 0 || this.gmode === 1 || this.gmode === 6) {
      this._prePauseGmode = this.gmode;
      this.safe = false;
      this.gamePaused = true;
      this.pauseMsgTicks = 0;
      this.mOffWarning = false;
      this.mOffTimer = 0;
      this.mOffXTarget = -200;
      this.gmode = 97;
      this.onMessage('Game Paused', 60, 120);
    }
  }

  quitToReport() {
    if (this.gmode >= 99) return;
    this.gamePaused = false;
    this.pauseMsgTicks = 0;
    this.mOffWarning = false;
    this.mOffX = -200;
    this.mOffXTarget = -200;
    this.gmode = 99;
    this.onMessage('quitting', 30, 150);
    this.audio.playSfx('aaah');
    this.audio.stopMusic();
  }

  dead() {
    // Stacked Shield blocks ALL damage and score penalties
    if (this.pupTimers.shield > 0) return;

    if (this.isFreeplay) {
      // Free Play & Musou Mode: deduct score with brief grace invulnerability, NEVER lose life / die!
      if (this.hitInvuln > 0) return;
      const pen = Math.min(2000, 200 + this.round * 50);
      this.actualScore = Math.max(0, this.actualScore - pen);
      this.showScore('-' + pen, this.ship.x + 8, this.ship.y - 6, '#ff3535');
      this.spawnVfx(this.ship.x, this.ship.y, 'fragment', 4);
      this.audio.playSfx('smash');
      this.hitInvuln = 36; // 1.0s invulnerability frames
      return;
    }

    if (this.gameMode !== 'timer') {
      if (!this.ship.dead) {
        this.ship.dead = true;
        this.ship.visible = false;
        this.spawnVfx(this.ship.x, this.ship.y, 'fragment', 20);
        this.gmode = 2;
        this.gtimer = 0;
        this.audio.playSfx('smash');
        this.audio.stopMusic();
      }
    } else {
      this.spawnVfx(this.ship.x, this.ship.y, 'fragment', 2);
      this.audio.playSfx('smash');
      this.multi = 1;
    }
  }

  removeAll() {
    this.pede = [];
    this.fleas = [];
    this.fleaSigns = [];
    this.spiders = [];
    this.feedbackLines = [];
    this.feedbackAlpha = 0;
    this.feedbackSafe = true;
    this.flShroom = [];
    this.ufo = null;
    this.ufoOn = false;
    this.fly = null;
    this.flyOn = false;
    this.shells = [];
    this.goos = [];
    this.smGoo = [];
    for (const r of this.rocks) {
      this.setShroom(r.col, r.row, 0);
      this.setShroom(r.col + 1, r.row, 0);
    }
    this.rocks = [];
    this.zombies = [];
    this.eggs = [];
    this.bats = [];
    this.batsOn = 0;
    this.batLen = 0;
    this.dragon = null;
    this.dragonOn = false;
    this.cloud = null;
    this.cloudOn = false;
    this.zapp = null;
    this.frozen = false;
    this.gfa = 0;
    this.powerUps = [];
    for (const k of Object.keys(this.pupTimers)) this.pupTimers[k] = 0;
    this.ship.shieldVisible = false;
  }

  // ==================== SHIP COLLISION ====================
  shipShroom(xCoord, yCoord, dirn) {
    const col = Math.floor((xCoord + 240) / W);
    const row = Math.floor(yCoord / H);
    let hit = false;
    if (this.getShroom(col, row) > 0) hit = true;
    if (dirn === 'hor' && yCoord % H !== 0 && this.getShroom(col, row + 1) > 0) hit = true;
    if (dirn === 'vert' && (((xCoord + 240) % W) + W) % W > 7 && this.getShroom(col + 1, row) > 0) hit = true;
    return hit;
  }

  // ==================== MAIN TICK (36 FPS) ====================
  tick() {
    // 1. Mouse off-screen warning check (lines 4-19 of enterFrame + PlaceObject3_812_7)
    if (this.gamePaused) {
      this.mOffWarning = false;
      this.mOffTimer = 0;
      this.mOffXTarget = -200;
      this.mOffX += (-200 - this.mOffX) / 8;
      this.safe = false;
    } else {
      if (this.mouseX < 20 || this.mouseX > 460 || this.mouseY > 470) {
        this.mOffWarning = true;
      } else {
        this.mOffWarning = false;
        this.safe = true;
      }

      this.mOffX += (this.mOffXTarget - this.mOffX) / 12;
      if (this.mOffWarning) {
        this.mOffXTarget = 240;
        this.mOffTimer++;
        if (this.mOffTimer < 180) {
          this.safe = false;
        } else {
          this.safe = true;
          this.mOffXTarget = -200;
        }
      } else {
        this.mOffXTarget = -200;
        this.mOffTimer = 0;
        this.safe = true;
      }
    }

    // 2. Independent stackable power-up timers & time-freeze glow pulse
    if (!this.gamePaused && !(this.mOffWarning && this.mOffTimer < 180)) {
      for (const k of ['triple', 'shield', 'frozen', 'burst', 'goo', 'homing']) {
        if (this.pupTimers[k] > 0) {
          this.pupTimers[k]--;
          if (this.pupTimers[k] === 0) {
            this.pupMaxTimers[k] = 108;
          }
        }
      }
    }
    this.ship.shieldVisible = this.pupTimers.shield > 0;
    this.frozen = this.pupTimers.frozen > 0;
    if (this.frozen) {
      this.safe = false;
      this.gfa += this.gfinc;
      if (this.gfa > 95) this.gfinc = -1;
      if (this.gfa < 60 && this.pupTimers.frozen > 60) this.gfinc = 2;
      if (this.pupTimers.frozen < 60) this.gfinc = -1;
    } else {
      this.gfa = 0;
    }

    // 3. Screen shake (lines 52-57)
    if (this.shake > 0) {
      this.shake--;
      this.cx = 240 + (Math.random() * this.shake - this.shake / 8);
      this.cy = Math.random() * this.shake - this.shake / 8;
    } else {
      this.cx = 240;
      this.cy = 0;
    }

    // 4. ESC to quit (lines 58-64)
    if (this.keys.has('Escape') && this.gmode < 99) {
      this.quitToReport();
    }

    // 5. Main gmode state machine (lines 76-650)
    this._tickGmode();

    // 6. Update entities
    this._tickShip();
    this._tickBullets();
    this._tickShrooms();
    this._tickPede();
    this._tickSpiders();
    this._tickFleas();
    this._tickButterfly();
    this._tickFly();
    this._tickGoos();
    this._tickUfo();
    this._tickShells();
    this._tickRocks();
    this._tickZombies();
    this._tickBats();
    this._tickDragon();
    this._tickEggs();
    this._tickCloudAndZap();
    this._tickPowerUp();
    this._tickVfxAndPopups();
    this._tickHud();
  }

  _tickGmode() {
    switch (this.gmode) {
      case 0:
        if (this.gstyle === 'normal') {
          if (this.shroomCount < this.shroomFill) {
            this.fillShrooms(1);
            this.shroomCount++;
          } else {
            this.createPede('right', this.pedeLength, this.velocity);
            if (this.isMusou) {
              this.createPede('left', this.pedeLength, this.velocity);
              this.createPede('down', 1, this.velocity + 2);
              this.createPede('down', 1, this.velocity + 2);
            }
            this.gmode = 1;
          }
        } else if (this.gstyle === 'challenge') {
          this.pedeY = 24 + Math.random() * 200;
          const dr = Math.random() < 0.5 ? 'left' : 'right';
          this.pedeDepth = 0;
          const pvel = Math.min(4 + this.round / 10, 12);
          this.createPede(dr, 11, pvel);
          this.gmode = 1;
        }
        break;

      case 1:
        if (this.keys.has('KeyP')) {
          this.safe = false;
          this.gamePaused = true;
          this.gmode = 96;
          this.onMessage('Game Paused', 60, 120);
        }
        if (this.gameMode === 'timer') {
          if (this.safe) {
            this.timerCounter++;
            if (this.timerCounter % 300 === 0) {
              this.multi++;
              this.onMessage('Multiplier is now x' + this.multi, 30, 300);
              if (this.multi === 10) this.awardAch('multiten');
            }
          }
          this.timerRand = (3600 - this.timerCounter) / 20;
          if (this.timerCounter >= 3600) {
            this.gameOver = true;
            this.removeAll();
            this.onMessage('Time Out', 30, 210);
            this.onMessage('G A M E   O V E R', 30, 240);
            this.audio.playSfx('aaah');
            this.audio.stopMusic();
            this.gmode = 99;
          }
        }

        if (this.gstyle === 'normal') {
          if (this.safe && this.gameMode !== 'timer') {
            // Mode-aware debut thresholds: Arcade/Survivor keep 100% original rounds;
            // Free Play tours all enemies smoothly across Rounds 1-9; Musou unleashes swarms rapidly!
            const spMin     = this.isMusou ? 0 : 1;
            const fleaMin   = this.isMusou ? 0 : this.gameMode === 'freeplay' ? 2 : 4;
            const flyMin    = this.isMusou ? 1 : this.gameMode === 'freeplay' ? 3 : 10;
            const ufoMin    = this.isMusou ? 1 : this.gameMode === 'freeplay' ? 4 : 15;
            const rockMin   = this.isMusou ? 2 : this.gameMode === 'freeplay' ? 5 : 20;
            const cloudMin  = this.isMusou ? 2 : this.gameMode === 'freeplay' ? 6 : 25;
            const batMin    = this.isMusou ? 3 : this.gameMode === 'freeplay' ? 7 : 30;
            const dragonMin = this.isMusou ? 4 : this.gameMode === 'freeplay' ? 8 : 35;

            const flyRand    = this.isMusou ? 75  : this.gameMode === 'freeplay' ? 220 : 300;
            const batRand    = this.isMusou ? 70  : this.gameMode === 'freeplay' ? 180 : 250;
            const dragonRand = this.isMusou ? 120 : this.gameMode === 'freeplay' ? 280 : 500;
            const cloudRand  = this.isMusou ? 100 : this.gameMode === 'freeplay' ? 240 : 400;
            const maxEggs    = this.isMusou ? 10  : 5;

            if (this.round > spMin && this.spiders.length < this.spLen && this.feedbackSafe && Math.random() * this.spiderRand < 1) {
              this.createSpider();
            }
            if (this.round > fleaMin && this.fleas.length < this.fleaLen && Math.random() * this.fleaRand < 1) {
              this.createFlea();
            }
            if (!this.buttOn && Math.random() * this.bflyRand < 1) {
              this.createButterfly();
            }
            if (this.round > flyMin && !this.flyOn && Math.random() * flyRand < 1) {
              this.createFly();
            }
            if (this.round > ufoMin && !this.ufoOn && Math.random() * this.ufoRand < 1) {
              this.createUfo();
            }
            if (this.round > rockMin && this.rocks.length < this.rockLen && Math.random() * this.rockRand < 1) {
              this.createRock();
            }
            if (this.round > batMin && this.batsOn === 0 && Math.random() * batRand < 1) {
              this.audio.playSfx('bats');
              this.batPos = Math.random() < 0.5 ? 7 : 12;
              this.batLen = this.isMusou ? 12 : 10;
            }
            if (this.batsOn < this.batLen && this.batC === 0) {
              this.createBat(this.batPos);
            }
            this.batC = (this.batC + 1) % 3;
            if (this.round > dragonMin && this.eggs.length < maxEggs && !this.dragonOn && Math.random() * dragonRand < 1) {
              this.createDragon();
            }
            if (this.round > cloudMin && !this.cloudOn && Math.random() * cloudRand < 1) {
              this.createCloud();
            }

            // Musou Mode: extra mid-wave centipede reinforcements (up to 3 per wave)
            if (this.isMusou && this.musouReinforces < 3) {
              this.musouReinforceTimer++;
              if (this.musouReinforceTimer >= 120 && this.pede.length > 0 && this.pede.length < 18) {
                this.musouReinforceTimer = 0;
                this.musouReinforces++;
                const dir = Math.random() < 0.5 ? 'left' : 'right';
                this.createPede(dir, Math.min(7, this.pedeLength), Math.min(this.velocity + 1, this.maxVelocity));
              }
            }
          }

          if (this.safe && this.gameMode === 'timer' && this.gmode !== 99) {
            if (this.timerCounter > 300 && this.spiders.length < this.spLen && this.feedbackSafe && Math.random() * this.timerRand < 1) {
              this.createSpider();
            }
            if (this.timerCounter > 600 && this.fleas.length < this.fleaLen && Math.random() * this.timerRand < 1) {
              this.createFlea();
            }
            if (!this.buttOn && Math.random() * 2000 < 1) {
              this.createButterfly();
            }
            if (this.timerCounter > 900 && !this.flyOn && Math.random() * this.timerRand < 1) {
              this.createFly();
            }
            if (this.timerCounter > 1800 && !this.ufoOn && Math.random() * this.timerRand < 1) {
              this.createUfo();
            }
            if (this.timerCounter > 2400 && this.round > 5 && this.rocks.length < this.rockLen && Math.random() * this.timerRand < 1) {
              this.createRock();
            }
            if (this.hhouseOn && this.batsOn === 0 && Math.random() * (this.timerRand * 2) < 1) {
              this.audio.playSfx('bats');
              this.batPos = Math.random() < 0.5 ? 7 : 12;
              this.batLen = this.round > 0 ? 10 : 0;
            }
            if (this.batsOn < this.batLen && this.batC === 0) {
              this.createBat(this.batPos);
            }
            this.batC = (this.batC + 1) % 3;
          }

          if (this.pede.length === 0 && this.gmode !== 99) {
            this._onWaveCleared();
          }
        } else if (this.gstyle === 'challenge') {
          if (this.pede.length === 0) {
            this.gmode = 6;
          }
        }
        break;

      case 2: // Death delay
        this.gtimer++;
        if (this.gtimer > 60) {
          this.lives--;
          this.gmode = 3;
          this.removeAll();
          this.shcol = 0;
          this.shrow = 30;
          if (this.lives < 0 && this.gameMode !== 'timer') {
            this.gameOver = true;
            this.gmode = 99;
            this.onMessage("too bad - you're dead", 30, 210);
            this.onMessage('G A M E   O V E R', 30, 240);
            this.audio.playSfx('aaah');
            this.audio.stopMusic();
          }
        }
        break;

      case 3: // Heal damaged flowers column-by-column
        for (let i = 1; i < 8; i++) {
          if (this.getShroom(this.shcol, this.shrow) === 1) {
            const sh = this.getShroomObj(this.shcol, this.shrow);
            if (sh && sh.health > 0) {
              sh.health = 0;
              this.setShroom(this.shcol, this.shrow, 1);
              const shx = this.shcol * W - 240 + W / 2;
              const shy = this.shrow * H - H;
              this.actualScore += 50 * this.multi;
              this.showScore(50, shx, shy);
              this.audio.playSfx('pop');
            }
          }
          this.shrow--;
          if (this.shrow < 0) {
            this.shcol++;
            this.shrow = 30;
          }
          if (this.shcol > 20) {
            this.gmode = 4;
          }
        }
        break;

      case 4: // Respawn after flower heal
        this.audio.resumeMusic();
        this.newWave();
        this.ship.visible = true;
        this.ship.dead = false;
        this.gmode = 1;
        break;

      case 5: // Start challenging stage
        this.removeAll();
        this.gmode = 6;
        this.onMessage('challenging stage', 30, 350);
        this.gtimer = 0;
        this.chCount = 0;
        this.pCount = 0;
        break;

      case 6: // Delay between challenge centipedes
        this.gtimer++;
        if (this.gtimer > 150) {
          this.gmode = 0;
          this.chCount++;
          if (this.chCount === 8) {
            this.gmode = 7;
          }
        }
        break;

      case 7: // Prepare challenge_score visual display
        this.removeAll();
        this.chscVisibleCount = 0;
        this.chscColors = Array.from({ length: 77 }, () => Math.floor(Math.random() * 4));
        this.chscTick = 0;
        this.gmode = 8;
        this.gtimer = 0;
        break;

      case 8: // Light up hit segments one by one
        this.chscTick++;
        if (this.chscTick % 2 === 0) {
          this.gtimer++;
          if (this.gtimer <= this.pCount && this.gtimer <= 77) {
            this.chscVisibleCount = this.gtimer;
          } else {
            this.gmode = 9;
            this.gtimer = 0;
          }
        }
        break;

      case 9: // Challenge bonus announcements
        this.gtimer++;
        if (this.gtimer === 60) {
          this.onMessage('Challenge segments hit: ' + this.pCount, 30, 250);
        }
        if (this.gtimer === 120) {
          const bonus = this.pCount * this.round * 10;
          this.onMessage(`Bonus score: ${this.pCount} x ${this.round}0 = ${bonus}`, 30, 280);
          this.actualScore += bonus;
        }
        if (this.gtimer === 180) {
          if (this.pCount === 77) {
            this.onMessage(`PERFECT ROUND! Extra bonus = ${this.round},000`, 30, 310);
            this.actualScore += this.round * 1000;
            this.audio.playSfx('woohoo');
          }
        }
        if (this.gtimer === 240) {
          this.gmode = 10;
        }
        break;

      case 10: // Exit challenging stage back to normal waves
        this.gmode = 0;
        this.shroomFill = Math.min(this.shroomFill + 1, 40);
        this.shroomCount = 0;
        this.gstyle = 'normal';
        this.pedeDepth = 0;
        this.chscVisibleCount = 0;
        this.musTune = 'tune02';
        this.audio.playMusic('tune02', 0, 'ascend');
        const hhRound = this.isMusou ? 3 : this.gameMode === 'freeplay' ? 7 : 29;
        if (this.round > hhRound) {
          this.createHauntedHouse();
          if (this.round < 35) this.awardAch('haunted');
        }
        break;

      case 96: // Pause debounce 1
        this.pauseMsgTicks++;
        if (!this.keys.has('KeyP')) this.gmode = 97;
        break;
      case 97: // Paused waiting for P
        this.pauseMsgTicks++;
        if (this.keys.has('KeyP')) this.gmode = 98;
        break;
      case 98: // Unpause debounce
        if (!this.keys.has('KeyP')) {
          this.safe = !this.frozen;
          this.gamePaused = false;
          this.pauseMsgTicks = 0;
          this.gmode = this._prePauseGmode !== undefined ? this._prePauseGmode : 1;
        }
        break;

      case 99: // Game over blur out (100 frames)
        this.blurVal++;
        if (this.blurVal >= 100) this.gmode = 100;
        break;

      case 100: { // Compute final accuracy & hand off to Report Card!
        this.endRound = this.round;
        let bullAcc = (this.accuracy / this.shots) * 100;
        bullAcc -= 80;
        bullAcc *= 5;
        bullAcc = Math.min(Math.max(bullAcc, 0), 100);
        if (this.shots < 500) {
          bullAcc *= this.shots / 500;
        }
        if (this.shots === 1) bullAcc = 0;
        this.gmode = 101;
        this.onFinish({
          mode: this.gameMode,
          score: Math.floor(this.actualScore),
          round: this.endRound,
          accuracy: Math.round(bullAcc * 10) / 10,
          rawAccuracy: bullAcc,
          headshot: this.headshot,
        });
        break;
      }
    }
  }

  _onWaveCleared() {
    this.round++;
    // Stacked power-up buffs persist cleanly across waves!
    this.audio.playSfx('round');
    this.velocity += 0.1;
    this.fleaVel += 0.15;
    if (this.fleaRand > (this.isMusou ? 35 : 50)) this.fleaRand -= this.isMusou ? 5 : 2;
    this.fleaLen = this.isMusou
      ? Math.min(3 + Math.floor(this.round / 2), 6)
      : Math.min(1 + Math.floor(this.round / 5), 5);
    if (this.spiderRand > (this.isMusou ? 45 : 100)) this.spiderRand -= this.isMusou ? 5 : 2;
    this.spVel = Math.min(this.spVel + 0.1, 5);
    this.spLen = this.isMusou
      ? Math.min(3 + Math.floor(this.round / 4), 5)
      : Math.min(1 + Math.floor(this.round / 20), 3);
    this.gooMax = this.isMusou
      ? Math.min(3 + Math.floor(this.round / 6), 5)
      : Math.min(1 + Math.floor(this.round / 30), 4);
    this.shVel = Math.min(this.shVel + 0.01, 15);
    if (this.ufoRand > (this.isMusou ? 150 : 500)) this.ufoRand -= this.isMusou ? 10 : 2;
    if (this.rockRand > (this.isMusou ? 120 : 500)) this.rockRand -= this.isMusou ? 10 : 5;
    this.rockLen = this.isMusou
      ? Math.min(3 + Math.floor(this.round / 4), 6)
      : Math.min(Math.max(Math.floor(this.round / 10) - 2, 1), 5);
    if (this.round > 20 && this.zomVel < 4) this.zomVel += 0.1;
    if (this.round > 30 && this.batVel < 10) this.batVel += 0.1;
    if (this.round > 35 && this.eggRand < 0.02) this.eggRand += 0.001;
    if (this.gameMode === 'timer') {
      this.fleaLen = 2;
      this.spLen = 3;
      this.rockLen = 2;
    }
    if (this.bflyRand > (this.isMusou ? 250 : 750)) this.bflyRand -= 10;

    const bsc = 480 + this.round * 10;
    this.actualScore += bsc * this.multi;
    this.onMessage('round bonus: ' + formatCommas(bsc), 30, 150 + (this.round % 4) * 25);

    if (this.gameMode !== 'timer') {
      this.multi = Math.max(Math.floor(this.round / 10), 1);
      if (this.round % 10 !== 0) {
        const hhMin = this.isMusou ? 3 : this.gameMode === 'freeplay' ? 7 : 29;
        if (this.round > hhMin) {
          if (!this.hhouseOn) {
            this.createHauntedHouse();
            this.awardAch('haunted');
          }
          this.audio.playSfx('haunted');
        }
        this.newWave();
      } else {
        this.musTune = 'titles';
        this.audio.playMusic('titles', 0, 'ascend');
        this.audio.playSfx('cheer');
        this.gmode = 5;
        this.gstyle = 'challenge';
        for (let z = 0; z < 20; z++) {
          for (let zz = 0; zz < 30; zz++) {
            const sh = this.shroomObjs[z][zz];
            if (sh && !sh.removed) {
              sh.stat = 'float';
              sh.xv = (z - 10) * 4 || 4;
              sh.yv = (zz - 15) * 4;
              this.flShroom.push(sh);
              this.shroomObjs[z][zz] = null;
            }
            this.shrooms[z][zz] = 0;
          }
        }
        this.hhouse = null;
        this.hhouseOn = false;
      }
    } else {
      if (this.timerCounter > 3000 && !this.hhouseOn) {
        this.createHauntedHouse();
      }
      if (this.timerCounter > 3000) this.audio.playSfx('haunted');
      this.newWave();
    }
  }

  // ==================== ENTITY UPDATES ====================
  _tickShip() {
    if (this.gamePaused) return;
    const s = this.ship;
    s.shieldFrame = (s.shieldFrame + 1) % 15;
    s.gunkFrame = (s.gunkFrame + 1) % 25;
    s.fricTarget = this.shFriction;

    if (this.hitInvuln > 0) this.hitInvuln--;
    if (this.fireCooldown > 0) this.fireCooldown--;
    if (this.laserSfxCd > 0) this.laserSfxCd--;

    if (this.pupTimers.goo === 0) {
      s.alpha = 1;
      const sx = s.x + 8;
      const sy = s.y + 8;
      for (const g of this.goos) {
        if (g.stat === 'expand' && Math.hypot(sx - g.x, sy - g.y) < 28) {
          s.fricTarget = 250;
        }
      }
      for (const g of this.smGoo) {
        if (Math.hypot(sx - g.x, sy - g.y) < 16) {
          s.fricTarget = 250;
        }
      }
    } else {
      s.alpha = (70 + (10 - (this.pupTimers.goo % 20)) * 3) / 100;
    }

    if (this.hitInvuln > 0) {
      s.alpha = (this.hitInvuln % 6) < 3 ? 0.42 : 1;
    }

    s.gunkVisible = s.fric > this.shFriction;
    if (s.fric < s.fricTarget) s.fric += 40;
    if (s.fric > s.fricTarget) s.fric -= 2;
    if (s.fric < this.shFriction) s.fric = this.shFriction;
    s.maxx = s.fricTarget > this.shFriction ? 0.5 : 15;

    if (s.dead) return;

    const shipx = Math.max(Math.min(this.mouseX - this.cx, RIGHT_EDGE), LEFT_EDGE);
    const shipy = Math.max(Math.min(this.mouseY - this.cy, BOTTOM_EDGE - 10), TOP_EDGE);
    s.xtarget = shipx;
    s.ytarget = shipy;

    // Horizontal move (4 substeps with mushroom collision)
    if (s.x > s.xtarget) {
      let ok = true, count = 0;
      while (ok) {
        const dx = Math.min((s.x - s.xtarget) / s.fric, s.maxx);
        s.x -= dx;
        if (dx > 0.1) s.frm -= 0.3;
        else if (dx > 0.06) s.frm -= 0.1;
        if (s.frm < 1) s.frm = 9;
        if (this.shipShroom(s.x, s.y, 'hor')) {
          s.x = Math.floor(s.x / W) * W + W;
          ok = false;
        }
        if (dx === 0 || ++count > 3) ok = false;
      }
    } else if (s.x < s.xtarget) {
      let ok = true, count = 0;
      while (ok) {
        const dx = Math.min((s.xtarget - s.x) / s.fric, s.maxx);
        s.x += dx;
        if (dx > 0.1) s.frm += 0.3;
        else if (dx > 0.06) s.frm += 0.1;
        if (s.frm >= 10) s.frm = 1;
        if (this.shipShroom(s.x + 16, s.y, 'hor')) {
          s.x = Math.floor(s.x / W) * W + 8;
          ok = false;
        }
        if (dx === 0 || ++count > 3) ok = false;
      }
    }

    // Vertical move
    if (s.y > s.ytarget) {
      let ok = true, count = 0;
      while (ok) {
        const dy = Math.min((s.y - s.ytarget) / s.fric, s.maxx);
        s.y -= dy;
        if (this.shipShroom(s.x, s.y, 'vert')) {
          s.y = Math.floor(s.y / H) * H + H;
          ok = false;
        }
        if (dy === 0 || ++count > 3) ok = false;
      }
    } else if (s.y < s.ytarget) {
      let ok = true, count = 0;
      while (ok) {
        const dy = Math.min((s.ytarget - s.y) / s.fric, s.maxx);
        s.y += dy;
        if (this.shipShroom(s.x, s.y + H, 'vert')) {
          s.y = Math.floor(s.y / H) * H;
          ok = false;
        }
        if (dy === 0 || ++count > 3) ok = false;
      }
    }

    s.depth = 499 + Math.floor(s.y / H) * 500;

    if (this.mdown && this.bulletNo < this.maxBullets && this.safeToClick && this.fireCooldown === 0) {
      this.createBullet(s.x + 8, s.y + 8, this.bulletVel, false, 'bullet', 'normal');
      this.shots++;
      if (this.isMusou) {
        this.fireCooldown = 3; // Permanent 3x attack speed stream (3 concurrent bullets spaced crisply)
        if (this.laserSfxCd === 0) {
          this.audio.playSfx('laser');
          this.laserSfxCd = 3;
        }
      } else {
        this.audio.playSfx('laser');
      }
    }
  }

  _findHomingTarget(bx, by) {
    let best = null;
    let bestD = Infinity;
    const consider = (tx, ty, bonus = 0) => {
      if (tx < -232 || tx > 232 || ty < 4 || ty > 476) return;
      const d = Math.hypot(tx - bx, ty - by) - bonus;
      if (d < bestD) {
        bestD = d;
        best = { x: tx, y: ty };
      }
    };
    for (const seg of this.pede) {
      if (seg.removed || seg.part === 'dead') continue;
      // Slightly prefer heads for juicy homing headshots!
      consider(seg.x + 10, seg.y - 12, seg.part === 'head' ? 28 : 0);
    }
    for (const sp of this.spiders) {
      if (sp.visible) consider(sp.x, sp.y, 15);
    }
    for (const fl of this.fleas) {
      if (fl.stat === 'go') consider(fl.x + 10, fl.y - 12, 10);
    }
    if (this.flyOn && this.fly) consider(this.fly.x, this.fly.y, 12);
    if (this.ufoOn && this.ufo && this.ufo.stat !== 'dead') consider(this.ufo.x, this.ufo.y - 25, 18);
    for (const bt of this.bats) consider(bt.x, bt.y, 12);
    for (const zm of this.zombies) {
      if (zm.stat === 'walk') consider(zm.x, zm.y - 12, 14);
    }
    if (this.dragonOn && this.dragon) consider(this.dragon.x, this.dragon.y, 16);
    for (const sh of this.flShroom) {
      if (sh.stat === 'fly' || sh.stat === 'attack') consider(sh.x + 12, sh.y - 12, 16);
    }
    for (const e of this.eggs) {
      if (!e.boom) consider(e.x, e.y, 8);
    }
    if (this.buttOn && this.butt) consider(this.butt.x, this.butt.y, 5);
    return best;
  }

  _tickBullets() {
    const sBox = this.shipBox();
    const homingActive = this.pupTimers.homing > 0;
    for (let biIdx = this.bullets.length - 1; biIdx >= 0; biIdx--) {
      const b = this.bullets[biIdx];
      this.spawnVfx(b.x, b.y, 'bullfx', 1);
      if (!this.safe && !this.frozen) continue;

      b.age = (b.age || 0) + 1;
      if (homingActive && !b.enemy && !b.isFlare) {
        const target = this._findHomingTarget(b.x, b.y);
        if (target) {
          b.homing = true;
          const dx = target.x - b.x;
          const dy = target.y - b.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 1) {
            const spd = Math.max(Math.hypot(b.xvel, b.yvel), this.bulletVel);
            const desXv = (dx / dist) * spd;
            const desYv = (-dy / dist) * spd; // b.y -= b.yvel
            const nxv = b.xvel + (desXv - b.xvel) * 0.34;
            const nyv = b.yvel + (desYv - b.yvel) * 0.34;
            const nlen = Math.hypot(nxv, nyv) || 1;
            b.xvel = (nxv / nlen) * spd;
            b.yvel = (nyv / nlen) * spd;
            b.rot = Math.atan2(b.xvel, b.yvel) * RAD2DEG;
          }
        }
      }

      let hit = false;
      let offscreen = false;
      if (b.age > 95) {
        hit = true;
        offscreen = true;
      }

      // Substep scaling prevents tunneling even at Lv.3 bulletVel=20
      const spdMag = Math.hypot(b.xvel, b.yvel);
      const subSteps = spdMag > 14 ? 5 : 3;
      const stepRatio = 3 / subSteps;

      for (let sub = 0; sub < subSteps; sub++) {
        if (!hit && (b.y < -32 || b.y > 500 || b.x < -280 || b.x > 280)) {
          hit = true;
          offscreen = true;
        }

        const newCol = Math.floor((b.x + 240) / W);
        const newRow = Math.floor(b.y / H);
        if (b.col !== newCol || b.row !== newRow) {
          b.col = newCol;
          b.row = newRow;
          if (!hit) {
            const cell = this.getShroom(b.col, b.row);
            if (cell === 1) {
              const sh = this.getShroomObj(b.col, b.row);
              const mt = sh ? sh.mushType : 1;
              this.damageShroom(b.col, b.row, this.bulletDamage);
              this.spawnVfx(b.col * W - 240, b.row * H, 'shroom_frag' + mt, 1);
              hit = true;
              this.actualScore += 5 * this.multi;
              this.showScore(5, b.col * W + W / 4 + (Math.random() * W) / 2 - 240, b.row * H - H + 8);
              this.audio.playSfx('chop');
            } else if (cell === 2 && !b.enemy) {
              this.damageShroom(b.col, b.row, this.bulletDamage);
              hit = true;
              this.actualScore += 5 * this.multi;
              this.showScore(5, b.col * W + W / 4 + (Math.random() * W) / 2 - 240, b.row * H - H + 8);
              this.audio.playSfx('ricochet');
            } else if (cell === 99) {
              hit = true;
            }
          }
        }

        const bBox = this.bulletBox(b);

        // Eggs
        if (!hit) {
          for (let i = this.eggs.length - 1; i >= 0; i--) {
            const e = this.eggs[i];
            if (!e.boom && aabbOverlap(bBox, { x1: e.x - 10, y1: e.y - 12, x2: e.x + 10, y2: e.y + 8 })) {
              this.showScore('1,500', e.x, e.y - 16);
              this.actualScore += 1500 * this.multi;
              e.boom = true;
              e.boomAge = 0;
              e.dead = 1; // shot eggs explode harmlessly!
              hit = true;
              this.audio.playSfx('boom');
              break;
            }
          }
        }

        // Flying evil mushrooms
        if (!hit) {
          for (let i = this.flShroom.length - 1; i >= 0; i--) {
            const fs = this.flShroom[i];
            if (fs.stat === 'fly' || fs.stat === 'attack') {
              if (aabbOverlap(bBox, { x1: fs.x, y1: fs.y - 26, x2: fs.x + 26, y2: fs.y })) {
                this.showScore(750, fs.x + 12, fs.y - 16);
                this.actualScore += 750 * this.multi;
                this.spawnVfx(fs.x + 12, fs.y, 'splat', 1);
                this.flShroom.splice(i, 1);
                hit = true;
                this.audio.playSfx('squish');
                break;
              }
            }
          }
        }

        // Fleas
        if (!hit) {
          for (let i = this.fleas.length - 1; i >= 0; i--) {
            const fl = this.fleas[i];
            if (aabbOverlap(bBox, { x1: fl.x - 4, y1: fl.y - 28, x2: fl.x + 26, y2: fl.y })) {
              this.showScore(600, fl.x + 12, fl.y - 16);
              this.actualScore += 600 * this.multi;
              this.spawnVfx(fl.x + 12, fl.y, 'splat', 1);
              this.fleas.splice(i, 1);
              hit = true;
              this.audio.playSfx('hiss');
              break;
            }
          }
        }

        // Spiders
        if (!hit) {
          for (let i = this.spiders.length - 1; i >= 0; i--) {
            const sp = this.spiders[i];
            if (sp.visible && aabbOverlap(bBox, { x1: sp.x - 2, y1: sp.y - 6, x2: sp.x + 28, y2: sp.y + 24 })) {
              this.showScore(500, sp.x + 12, sp.y);
              this.actualScore += 500 * this.multi;
              this.createSmallGoo(sp.x, sp.y);
              this.spawnVfx(sp.x, sp.y, 'splat', 1);
              this.spiders.splice(i, 1);
              hit = true;
              this.audio.playSfx('squish');
              if (this.spiders.length === 0) {
                this.feedbackLines = [];
                this.feedbackAlpha = 0;
                this.feedbackSafe = true;
              }
              break;
            }
          }
        }

        // Butterfly
        if (!hit && this.buttOn && this.butt) {
          const bt = this.butt;
          if (aabbOverlap(bBox, { x1: bt.x - 20, y1: bt.y - 14, x2: bt.x + 20, y2: bt.y + 14 })) {
            this.showScore('2,500', bt.x, bt.y - 8);
            this.actualScore += 2500 * this.multi;
            const bcount = this.store.collectButterfly(bt.wing);
            if (bcount >= 18 && !this.bstore) {
              this.awardAch('flies');
              this.bstore = true;
            }
            this.butt = null;
            this.buttOn = false;
            hit = true;
            this.audio.playSfx('woohoo');
          }
        }

        // Fly
        if (!hit && this.flyOn && this.fly) {
          const fl = this.fly;
          if (aabbOverlap(bBox, { x1: fl.x - 18, y1: fl.y - 14, x2: fl.x + 18, y2: fl.y + 14 })) {
            this.showScore('750', fl.x, fl.y - 8);
            this.actualScore += 750 * this.multi;
            this.spawnVfx(fl.x, fl.y, 'splat', 1);
            this.fly = null;
            this.flyOn = false;
            hit = true;
            this.audio.playSfx('squish');
          }
        }

        // Falling shells (juggling!)
        if (!hit && !b.enemy) {
          for (let i = 0; i < this.shells.length; i++) {
            const sh = this.shells[i];
            if (aabbOverlap(bBox, { x1: sh.x - 16, y1: sh.y - 14, x2: sh.x + 16, y2: sh.y + 14 })) {
              hit = true;
              this.hitShell(sh);
              this.audio.playSfx('ricochet');
              break;
            }
          }
        }

        // UFO
        if (!hit && this.ufoOn && this.ufo) {
          const u = this.ufo;
          if (aabbOverlap(bBox, { x1: u.x - 28, y1: u.y - 54, x2: u.x + 28, y2: u.y - 22 })) {
            if (u.stat !== 'dead') {
              u.stat = 'dead';
              u.beamVisible = false;
              hit = true;
              this.audio.playSfx('ricochet');
            } else {
              this.showScore(50, u.x, u.y - 36);
              this.actualScore += 50 * this.multi;
              hit = true;
              this.audio.playSfx('ricochet');
            }
          }
        }

        // Rocks (Evil Graves)
        if (!hit) {
          for (let i = 0; i < this.rocks.length; i++) {
            const r = this.rocks[i];
            if (r.hit < 3 && aabbOverlap(bBox, { x1: r.x, y1: r.y - 44, x2: r.x + 48, y2: r.y })) {
              hit = true;
              r.hit++;
              r.state = 'hit' + r.hit;
              r.animFrame = 0;
              this.spawnVfx(r.x + 24, r.y - 12, 'rocks', 3);
              // Original shows "350" text and adds 250 * multi
              this.showScore('350', r.x + 24, r.y - 12);
              this.actualScore += 250 * this.multi;
              break;
            }
          }
        }

        // Zombies (Spooks — only hittable when alpha > 75 and not appearing)
        if (!hit) {
          for (let i = this.zombies.length - 1; i >= 0; i--) {
            const zm = this.zombies[i];
            if (zm.stat !== 'appear' && zm.alpha > 75 && aabbOverlap(bBox, { x1: zm.x - 14, y1: zm.y - 30, x2: zm.x + 14, y2: zm.y })) {
              hit = true;
              this.showScore('2,000', zm.x, zm.y - 8);
              this.actualScore += 2000 * this.multi;
              this.spawnVfx(zm.x - 4 + Math.random() * 8, zm.y - 16 + Math.random() * 8, 'spirit', 5);
              this.zombies.splice(i, 1);
              this.audio.playSfx('gdeath');
              break;
            }
          }
        }

        // Bats
        if (!hit) {
          for (let i = this.bats.length - 1; i >= 0; i--) {
            const bt = this.bats[i];
            if (aabbOverlap(bBox, { x1: bt.x - 14, y1: bt.y - 12, x2: bt.x + 14, y2: bt.y + 12 })) {
              hit = true;
              this.showScore('400', bt.x, bt.y - 8);
              this.actualScore += 400 * this.multi;
              this.spawnVfx(bt.x, bt.y, 'splat', 1);
              this.bats.splice(i, 1);
              this.batsOn = Math.max(0, this.batsOn - 1);
              break;
            }
          }
        }

        // Centipede segments!
        if (!hit) {
          for (let i = this.pede.length - 1; i >= 0; i--) {
            const seg = this.pede[i];
            if (seg.part === 'dead') continue;
            if (aabbOverlap(bBox, this.pedeBox(seg))) {
              this.createSmallGoo(seg.x, seg.y);
              const col = Math.floor((b.x + 240) / W);
              const row = Math.floor(seg.y / H) - 1;
              if (this.getShroom(col, row) === 0 && this.gstyle === 'normal' && col >= 0 && col < 20 && row >= 0 && row <= MAX_SHROOM_ROW) {
                this.setShroom(col, row, 1);
                this.createShroom(col, row);
              }
              if (seg.baby && !seg.baby.removed) {
                seg.baby.part = 'head';
                if (seg.baby.dir === 'left') seg.baby.switchDir = 'right';
                if (seg.baby.dir === 'right') seg.baby.switchDir = 'left';
                seg.baby.dir = seg.baby.upDown;
                if (seg.baby.baby && !seg.baby.baby.removed) {
                  seg.baby.baby.tX.push(seg.baby.x);
                  seg.baby.baby.tY.push(seg.baby.y);
                  seg.baby.baby.tDir.push(seg.baby.dir);
                }
              }
              if (seg.daddy) seg.daddy.baby = null;

              // Headshot chain-reaction check (lines 1607-1637)!
              if (seg === seg.grandad) {
                if (!seg.grandad.firstShot) {
                  if (seg.baby && !seg.baby.removed) seg.baby.part = 'dead';
                  this.headshot++;
                }
                if (this.gstyle === 'normal') {
                  this.actualScore += 300 * this.multi;
                  this.showScore(300, seg.x + 12, seg.y - 20);
                  if (seg.baby && !seg.baby.removed) seg.baby.score = 310;
                }
              } else {
                if (seg.grandad) seg.grandad.firstShot = true;
                if (seg.part === 'head') {
                  if (this.gstyle === 'normal') {
                    this.actualScore += 300 * this.multi;
                    this.showScore(300, seg.x + 12, seg.y - 20);
                  }
                } else if (this.gstyle === 'normal') {
                  this.actualScore += 250 * this.multi;
                  this.showScore(250, seg.x + 12, seg.y - 20);
                }
              }

              seg.removed = true;
              this.pede.splice(i, 1);
              this.pCount++;
              hit = true;
              this.audio.playSfx('pede_splat');
              break;
            }
          }
        }

        // Enemy bullet hitting ship
        if (!hit && b.enemy && aabbOverlap(bBox, sBox)) {
          this.dead();
          hit = true;
        }

        b.y -= b.yvel * stepRatio;
        b.x += b.xvel * stepRatio;
      }

      if (hit) {
        if (!b.enemy && b.original) this.bulletNo = Math.max(0, this.bulletNo - 1);
        if (!b.enemy && !offscreen && Math.random() * this.pRandom < 1 && b.y < 250) {
          this.createPowerUp(b.x, b.y + 16);
        }
        if (!b.enemy && b.original && !offscreen) {
          this.accuracy++;
        }
        if (this.pupTimers.burst > 0 && !b.enemy && !b.isFlare && !offscreen) {
          this.createBullet(b.col * W - 240, b.row * H - 2, 4, false, 'bullet2', 'flare', -4);
          this.createBullet(b.col * W - 240 + W, b.row * H - 2, 4, false, 'bullet2', 'flare', 4);
        }
        this.bullets.splice(biIdx, 1);
      }
    }
  }

  _tickShrooms() {
    const sBox = this.shipBox();
    // Grid mushrooms
    for (let c = 0; c < 20; c++) {
      for (let r = 0; r < 30; r++) {
        const sh = this.shroomObjs[c][r];
        if (!sh || sh.removed) continue;
        if (sh.shake > 0 && this.safe) {
          sh.x = sh.col * W - 240 + (Math.random() * sh.shake / 2 - sh.shake / 4);
          sh.shake--;
          if (sh.shake === 0) sh.x = sh.col * W - 240;
        }
        if (sh.vers === 'shield' && sh.shieldFrame < 10) {
          sh.shieldFrame++;
        }
        if (sh.stat === 'appear') {
          if (sh.scale > 100) {
            sh.scale = 100;
            sh.s = 0;
            sh.stat = 'done';
            sh.x = sh.col * W - 240;
          } else {
            sh.scale += sh.s;
            sh.x = sh.col * W - 240 + W / 2 - (24 * sh.scale / 100) / 2;
            sh.s += 1.2;
          }
        } else if (sh.stat === 'done') {
          if (sh.hits > 4 && sh.vers === 'normal') {
            if (sh.shake === 0 && Math.random() < 0.01) sh.shake = 10;
          }
          if (sh.hits > 5 && sh.vers === 'normal') {
            const thresh = this.gameMode === 'timer' ? 0 : this.isMusou ? 1 : this.gameMode === 'freeplay' ? 4 : 10;
            if (this.round > thresh) {
              sh.stat = 'fly';
              this.setShroom(sh.col, sh.row, 0);
              this.setShroomObj(sh.col, sh.row, null);
              sh.depth = 16000 + sh.row * 500 + sh.col;
              sh.evilFrame = 0;
              sh.s = 0.5;
              sh.hasShad = true;
              sh.shadX = 12 + sh.z * 2;
              sh.shadY = 4;
              this.flShroom.push(sh);
            }
          }
        }
      }
    }

    // Detached (flying evil or floating challenge) mushrooms
    for (let i = this.flShroom.length - 1; i >= 0; i--) {
      const sh = this.flShroom[i];
      if (!this.safe) continue;
      if (sh.stat === 'float') {
        sh.x += sh.xv;
        sh.y += sh.yv;
        if (sh.x < -260 || sh.x > 260 || sh.y < -16 || sh.y > 500) {
          this.flShroom.splice(i, 1);
        }
      } else if (sh.stat === 'fly') {
        if (sh.evilFrame < 10) sh.evilFrame++;
        sh.s += 0.5;
        sh.x += Math.random() * 4 - 2;
        sh.y -= 0.5;
        const zt = 480 - sh.y;
        sh.z += (zt - sh.z) / 12;
        if (sh.s > 8) {
          sh.stat = 'attack';
          const deltaX = sh.y - this.ship.y;
          const deltaY = sh.x - this.ship.x;
          const rad = Math.atan2(deltaY, deltaX);
          sh.xv = this.shVel * Math.cos(rad);
          sh.yv = this.shVel * Math.sin(rad);
          this.audio.playSfx('swoosh');
        }
        sh.shadX = 12 + sh.z / 20;
        sh.shadY = 4;
      } else if (sh.stat === 'attack') {
        if (sh.evilFrame < 10) sh.evilFrame++;
        for (let sub = 0; sub < 3; sub++) {
          sh.y -= sh.xv;
          sh.x -= sh.yv;
          const zt = 480 - sh.y;
          sh.z += (zt - sh.z) / 12;
          sh.shadX = 12 + sh.z / 20;
          sh.shadY = 4;
          if (aabbOverlap({ x1: sh.x, y1: sh.y - 24, x2: sh.x + 24, y2: sh.y }, sBox)) {
            this.dead();
          }
        }
        if (sh.x < -280 || sh.x > 280 || sh.y > 500 || sh.y < -16) {
          this.flShroom.splice(i, 1);
        }
      }
    }
  }

  _tickPede() {
    const sBox = this.shipBox();
    // Iterate snapshot safely (segments can chain-kill babies)
    for (let idx = this.pede.length - 1; idx >= 0; idx--) {
      const seg = this.pede[idx];
      if (!seg) continue;

      // Chain-reaction death (lines 516-538)
      if (seg.part === 'dead') {
        if (seg.baby && !seg.baby.removed) {
          seg.baby.part = 'dead';
          seg.baby.score = seg.score + 10;
        }
        seg.removed = true;
        this.pede.splice(idx, 1);
        this.pCount++;
        if (this.gstyle === 'normal') {
          this.actualScore += seg.score * this.multi;
          this.showScore(seg.score, seg.x + 12, seg.y - 20);
        }
        this.createSmallGoo(seg.x, seg.y);
        continue;
      }

      // Allow off-screen newly spawned segments to enter playfield even during long Lv.2/Lv.3 Time Freeze
      const enteringWhileFrozen = this.frozen && !this.gamePaused && !(this.mOffWarning && this.mOffTimer < 180)
        && (seg.x < LEFT_EDGE + 16 || seg.x > RIGHT_EDGE - 16);
      if (!this.safe && !enteringWhileFrozen) continue;

      // Animate legs / bouncing head
      if (seg.part === 'body') {
        if (seg.dir === 'right') {
          seg.legFrm = (seg.legFrm + Math.round(seg.vel)) % 60;
        } else if (seg.dir === 'left') {
          seg.legFrm = ((seg.legFrm - Math.round(seg.vel)) % 60 + 60) % 60;
        }
      } else if (seg.part === 'head') {
        if (seg.dir === 'right') seg.headPose = 'right';
        else if (seg.dir === 'left') seg.headPose = 'left';
        else if (seg.dir === 'down' || seg.dir === 'up') seg.headPose = 'front';
        seg.headY += seg.headYVel;
        seg.headYVel += seg.vel / 10;
        if (seg.headY > -29) {
          seg.headY = -29;
          seg.headYVel = -1.3;
        }
      }

      if (seg.part === 'body') {
        if (seg.dir === 'right') seg.x += seg.vel;
        else if (seg.dir === 'left') seg.x -= seg.vel;
        else if (seg.dir === 'down') {
          seg.y += seg.vel;
          seg.row = Math.floor(seg.y / H) - 1;
          if (seg.row !== seg.oldRow) {
            seg.depth = seg.depthBase + seg.row * 500;
            seg.oldRow = seg.row;
          }
        } else if (seg.dir === 'up') {
          seg.y -= seg.vel;
          seg.row = Math.floor(seg.y / H);
          if (seg.row !== seg.oldRow) {
            seg.depth = seg.depthBase + seg.row * 500;
            seg.oldRow = seg.row;
          }
        }

        if (seg.tX.length > 0) {
          let hit = false;
          let offset = 0;
          if (seg.dir === 'right' && seg.x >= seg.tX[0]) {
            offset = seg.x - seg.tX[0]; seg.x = seg.tX[0]; hit = true;
          } else if (seg.dir === 'left' && seg.x <= seg.tX[0]) {
            offset = Math.abs(seg.x - seg.tX[0]); seg.x = seg.tX[0]; hit = true;
          } else if (seg.dir === 'down' && seg.y >= seg.tY[0]) {
            offset = seg.y - seg.tY[0]; seg.y = seg.tY[0]; hit = true;
          } else if (seg.dir === 'up' && seg.y <= seg.tY[0]) {
            offset = Math.abs(seg.y - seg.tY[0]); seg.y = seg.tY[0]; hit = true;
          }

          if (hit) {
            if (seg.baby && !seg.baby.removed) {
              seg.baby.tX.push(seg.tX[0]);
              seg.baby.tY.push(seg.tY[0]);
              seg.baby.tDir.push(seg.tDir[0]);
              seg.baby.upDown = seg.upDown;
            }
            seg.dir = seg.tDir[0];
            if (seg.dir === 'left') seg.x -= offset;
            else if (seg.dir === 'right') seg.x += offset;
            else if (seg.dir === 'up') seg.y -= offset;
            else if (seg.dir === 'down') seg.y += offset;
            seg.tDir.shift();
            seg.tX.shift();
            seg.tY.shift();
          }
        }
      } else if (seg.part === 'head') {
        this._movePedeHead(seg);
        if (seg.baby && !seg.baby.removed) seg.baby.upDown = seg.upDown;
      }

      // Challenge mode bounds cleanup
      if (this.gstyle === 'challenge') {
        if ((seg.dir === 'left' && seg.x < -400) || (seg.dir === 'right' && seg.x > 400)) {
          seg.removed = true;
          this.pede.splice(idx, 1);
          continue;
        }
      }

      if (aabbOverlap(this.pedeBox(seg), sBox)) {
        this.dead();
      }

      if (seg.x < -480 || seg.x > 480 || seg.y < -16 || seg.y > 500) {
        seg.removed = true;
        this.pede.splice(idx, 1);
      }
    }
  }

  _movePedeHead(seg) {
    const pushTurn = () => {
      if (seg.baby && !seg.baby.removed) {
        seg.baby.tX.push(seg.x);
        seg.baby.tY.push(seg.y);
        seg.baby.tDir.push(seg.dir);
      }
    };

    if (seg.dir === 'right') {
      const oldCol = Math.floor((seg.x + 240) / W);
      seg.x += seg.vel;
      let turned = false;
      if (seg.x > RIGHT_EDGE && this.gstyle === 'normal') {
        turned = true;
        const oldX = seg.x;
        seg.x = RIGHT_EDGE;
        seg.switchDir = 'left';
        seg.dir = seg.upDown;
        pushTurn();
        seg.oldRow = Math.floor(seg.y / H) - 1;
        if (oldX >= seg.x) {
          const offset = Math.abs(oldX - seg.x);
          seg.y += seg.upDown === 'down' ? offset : -offset;
        }
      }
      if (!turned && this.gstyle === 'normal') {
        const col = Math.floor((seg.x + 240) / W);
        if (oldCol !== col && this.getShroom(col + 1, seg.row) > 0) {
          const sh = this.getShroomObj(col + 1, seg.row);
          if (sh) sh.hits++;
          seg.switchDir = 'left';
          seg.dir = seg.upDown;
          const oldX = seg.x;
          seg.x = Math.floor(col * W - 240);
          pushTurn();
          seg.oldRow = Math.floor(seg.y / H) - 1;
          if (oldX >= seg.x) {
            const offset = Math.abs(oldX - seg.x);
            seg.y += seg.upDown === 'down' ? offset : -offset;
          }
        }
      }
    } else if (seg.dir === 'left') {
      const oldCol = Math.floor((seg.x + 240) / W);
      seg.x -= seg.vel;
      let turned = false;
      if (seg.x < LEFT_EDGE && this.gstyle === 'normal') {
        turned = true;
        const oldX = seg.x;
        seg.x = LEFT_EDGE;
        seg.switchDir = 'right';
        seg.dir = seg.upDown;
        pushTurn();
        seg.oldRow = Math.floor(seg.y / H) - 1;
        if (oldX < seg.x) {
          const offset = Math.abs(oldX - seg.x);
          seg.y += seg.upDown === 'down' ? offset : -offset;
        }
      }
      if (!turned && this.gstyle === 'normal') {
        const col = Math.floor((seg.x + 240) / W);
        if (oldCol !== col && this.getShroom(col, seg.row) > 0) {
          const sh = this.getShroomObj(col, seg.row);
          if (sh) sh.hits++;
          seg.switchDir = 'right';
          seg.dir = seg.upDown;
          const oldX = seg.x;
          seg.x = col * W - (240 - W);
          pushTurn();
          seg.oldRow = Math.floor(seg.y / H) - 1;
          if (oldX < seg.x) {
            const offset = Math.abs(seg.x - oldX);
            seg.y += seg.upDown === 'down' ? offset : -offset;
          }
        }
      }
    } else if (seg.dir === 'down') {
      seg.y += seg.vel;
      seg.row = Math.floor(seg.y / H) - 1;
      seg.depth = seg.depthBase + seg.row * 500;
      let turned = false;
      if (seg.y > BOTTOM_EDGE) {
        turned = true;
        const offset = seg.y - BOTTOM_EDGE;
        if (seg.baby && !seg.baby.removed) {
          seg.baby.tY.push(BOTTOM_EDGE);
          seg.baby.tX.push(seg.x);
          seg.baby.tDir.push('up');
        }
        seg.y = BOTTOM_EDGE - offset;
        seg.dir = 'up';
        seg.upDown = 'up';
        seg.row = 0;
        if (this.pedeDepth < 49 && seg.part === 'head') {
          const veloc = Math.min(seg.vel + 0.9, this.maxVelocity);
          this.createPede('down', 1, veloc);
        }
      }
      if (!turned && seg.row !== seg.oldRow) {
        const oldY = seg.y;
        if (seg.switchDir === 'left') {
          if (seg.x > LEFT_EDGE) {
            const col = Math.floor((seg.x + 240) / W);
            if (this.getShroom(col - 1, seg.row) > 0) {
              const sh = this.getShroomObj(col - 1, seg.row);
              if (sh) sh.hits++;
              seg.switchDir = 'right';
              seg.oldRow = seg.row;
            }
          }
          if (seg.switchDir === 'left') {
            seg.dir = 'left';
            seg.y = Math.floor((seg.row + 1) * H);
          }
        } else if (seg.switchDir === 'right') {
          if (seg.x < RIGHT_EDGE) {
            const col = Math.floor((seg.x + 240) / W);
            if (this.getShroom(col + 1, seg.row) > 0) {
              const sh = this.getShroomObj(col + 1, seg.row);
              if (sh) sh.hits++;
              seg.switchDir = 'left';
              seg.oldRow = seg.row;
            }
          }
          if (seg.switchDir === 'right') {
            seg.dir = 'right';
            seg.y = Math.floor((seg.row + 1) * H);
          }
        }
        if (seg.dir === 'left') {
          pushTurn();
          seg.x -= oldY - seg.y;
        } else if (seg.dir === 'right') {
          pushTurn();
          seg.x += oldY - seg.y;
        }
      }
    } else if (seg.dir === 'up') {
      seg.y -= seg.vel;
      seg.row = Math.floor(seg.y / H);
      seg.depth = seg.depthBase + seg.oldRow * 500;
      let turned = false;
      if (seg.y < H) {
        seg.y = H + Math.abs(H - seg.y);
        if (seg.baby && !seg.baby.removed) {
          seg.baby.tY.push(H);
          seg.baby.tX.push(seg.x);
          seg.baby.tDir.push('down');
        }
        seg.dir = 'down';
        seg.upDown = 'down';
        seg.row = 0;
        this.panic = true;
        turned = true;
      }
      if (!turned && seg.row !== seg.oldRow) {
        const oldY = seg.y;
        if (seg.switchDir === 'left') {
          if (seg.x > LEFT_EDGE) {
            const col = Math.floor((seg.x + 240) / W);
            if (this.getShroom(col - 1, seg.row) > 0) {
              const sh = this.getShroomObj(col - 1, seg.row);
              if (sh) sh.hits++;
              seg.switchDir = 'right';
              seg.oldRow = seg.row;
            }
          }
          if (seg.switchDir === 'left') {
            seg.dir = 'left';
            seg.y = Math.floor((seg.row + 1) * H);
          }
        } else if (seg.switchDir === 'right') {
          if (seg.x < RIGHT_EDGE) {
            const col = Math.floor((seg.x + 240) / W);
            if (this.getShroom(col + 1, seg.row) > 0) {
              const sh = this.getShroomObj(col + 1, seg.row);
              if (sh) sh.hits++;
              seg.switchDir = 'left';
              seg.oldRow = seg.row;
            }
          }
          if (seg.switchDir === 'right') {
            seg.dir = 'right';
            seg.y = Math.floor((seg.row + 1) * H);
          }
        }
        if (seg.dir === 'left') {
          pushTurn();
          seg.x -= Math.abs(oldY - seg.y);
        } else if (seg.dir === 'right') {
          pushTurn();
          seg.x += Math.abs(oldY - seg.y);
        }
      }
    }
  }

  _tickSpiders() {
    if (!this.safe) return;
    const sBox = this.shipBox();
    for (let idx = this.spiders.length - 1; idx >= 0; idx--) {
      const sp = this.spiders[idx];
      let steps = Math.floor(this.spVel);
      if (sp.stat === 'preview') steps *= 4;
      for (let i = 0; i < steps; i++) {
        sp.x += sp.xvel;
        sp.y += sp.yvel;
        sp.yvel += 0.1;
        if (sp.y > 464) {
          sp.y = 464;
          sp.yvel = -sp.yvel * 0.95;
        }
        if (sp.yvel < -2 && sp.anim !== 'up_stop') {
          sp.anim = 'up_stop';
          sp.legTick = 0;
        }
        if (sp.yvel < 0 && sp.anim === 'down') sp.anim = 'up';
        if (sp.yvel >= 0 && sp.anim !== 'down') {
          sp.anim = 'down';
          sp.legTick = 0;
        }
        sp.legTick++;

        if (sp.stat === 'preview') {
          this.feedbackSafe = false;
          sp.visible = false;
          if (i % 4 === 0) {
            this.feedbackAlpha = 100;
            this.feedbackLines.push([sp.oldx, sp.oldy, sp.x + 15, sp.y + 15]);
            sp.oldx = sp.x + 15;
            sp.oldy = sp.y + 15;
          }
        } else {
          if (this.feedbackAlpha > 0) {
            this.feedbackAlpha -= 8;
            if (this.feedbackAlpha <= 0) {
              this.feedbackAlpha = 0;
              this.feedbackSafe = true;
            }
          }
          sp.visible = true;
          if (aabbOverlap({ x1: sp.x - 2, y1: sp.y - 6, x2: sp.x + 28, y2: sp.y + 24 }, sBox)) {
            this.dead();
          }
        }
      }

      if (sp.x < -240 - W || sp.x > 240) {
        if (sp.stat === 'real') {
          this.spiders.splice(idx, 1);
        } else {
          sp.x = sp.sx;
          sp.y = sp.sy;
          sp.yvel = sp.syvel;
          sp.stat = 'real';
        }
      }
    }
  }

  _tickFleas() {
    for (let i = this.fleaSigns.length - 1; i >= 0; i--) {
      this.fleaSigns[i].age++;
      if (this.fleaSigns[i].age >= this.fleaSigns[i].maxAge) this.fleaSigns.splice(i, 1);
    }
    if (!this.safe) return;
    const sBox = this.shipBox();
    for (let i = this.fleas.length - 1; i >= 0; i--) {
      const fl = this.fleas[i];
      fl.wingFrame = (fl.wingFrame + 1) % 5;
      fl.timer++;
      if (fl.timer > 10) {
        fl.y += fl.vel;
        if (Math.abs(fl.x - this.ship.x) < W) {
          fl.vel = Math.min(fl.vel + 2, 15);
        }
        if (aabbOverlap({ x1: fl.x - 4, y1: fl.y - 26, x2: fl.x + 24, y2: fl.y }, sBox)) {
          this.dead();
        }
        const row = Math.floor(fl.y / H);
        fl.depth = row * 500 + 200 + fl.depthOffset;
        if (row !== fl.row) {
          fl.row = row;
          if (this.getShroom(fl.col, fl.row) === 0) {
            let rv = 0.1 + (30 - fl.row) / 200;
            if (fl.y >= TOP_EDGE) rv = 0.03;
            if (Math.random() < rv) {
              let canPlace = !(fl.row <= 0 || fl.row > MAX_SHROOM_ROW);
              if (canPlace) {
                for (const seg of this.pede) {
                  if (Math.abs(fl.x - seg.x) < 32 && Math.abs(fl.y - seg.y) < 32) {
                    canPlace = false;
                    break;
                  }
                }
              }
              if (canPlace) {
                this.setShroom(fl.col, fl.row, 1);
                this.createShroom(fl.col, fl.row);
              }
            }
          }
        }
      }
      if (fl.y > BOTTOM_EDGE + H) {
        this.fleas.splice(i, 1);
      }
    }
  }

  _tickButterfly() {
    if (!this.buttOn || !this.butt || !this.safe) return;
    const b = this.butt;
    b.flap = (b.flap + 1) % 44;
    b.xvel += 0.5 - Math.random();
    b.yvel += 0.1 - Math.random() * 0.2;
    b.x += b.xvel;
    b.y += b.yvel;
    b.rot += 4 - Math.random() * 8;
    if (b.x < -300 || b.x > 300 || b.y < -50 || b.y > 500) {
      this.buttOn = false;
      this.butt = null;
    }
  }

  _tickFly() {
    if (!this.flyOn || !this.fly || !this.safe) return;
    const f = this.fly;
    f.wingFrame = (f.wingFrame + 1) % 2;
    f.yvel += 0.05 - Math.random() * 0.1;
    f.y += f.yvel;
    if (f.mod === 'right') {
      const xoff = Math.min((f.xt - f.x) / 8, 16);
      f.x += xoff;
      if (xoff < 1) { f.mod = 'hover'; f.t = 0; }
      f.rot = xoff;
    } else if (f.mod === 'left') {
      const xoff = Math.min((f.x - f.xt) / 8, 16);
      f.x -= xoff;
      if (xoff < 1) { f.mod = 'hover'; f.t = 0; }
      f.rot = -xoff;
    } else if (f.mod === 'hover') {
      f.t++;
      f.rot = 3 - Math.random() * 6;
      if (f.t > 60) {
        f.count++;
        if (f.count > 5) {
          f.mod = 'attack';
        } else {
          f.mod = Math.random() < 0.5 ? 'right' : 'left';
          f.xt = f.mod === 'right'
            ? f.x + Math.random() * (240 - f.x)
            : f.x - Math.random() * (f.x + 240);
        }
        this.audio.playSfx('buzz');
      } else {
        const grnd = this.goos.length === 0 ? 30 : 90;
        if (Math.random() * grnd < 1) this.createGoo(f.x, f.y + 16);
      }
    } else if (f.mod === 'attack') {
      f.yvel = Math.min(f.yvel + 2, 24);
      if (f.y > 500) {
        this.flyOn = false;
        this.fly = null;
        return;
      }
    }
    if (aabbOverlap({ x1: f.x - 16, y1: f.y - 12, x2: f.x + 16, y2: f.y + 12 }, this.shipBox())) {
      this.dead();
    }
  }

  _tickGoos() {
    if (this.safe) {
      for (let i = this.goos.length - 1; i >= 0; i--) {
        const g = this.goos[i];
        if (g.stat === 'spit') {
          const yoff = (g.yt - g.y) / 8;
          g.y += yoff;
          if (yoff < 2) {
            g.stat = 'expand';
            g.depth = g.groundDepth;
            g.age = 0;
          }
        } else {
          g.age++;
          if (g.age >= 249) this.goos.splice(i, 1);
        }
      }
    }
    for (let i = this.smGoo.length - 1; i >= 0; i--) {
      this.smGoo[i].age++;
      if (this.smGoo[i].age >= this.smGoo[i].maxAge) this.smGoo.splice(i, 1);
    }
  }

  _tickUfo() {
    if (!this.ufoOn || !this.ufo || !this.safe) return;
    const u = this.ufo;
    u.beamFrame = (u.beamFrame + 1) % 5;
    u.lightFrame = (u.lightFrame + 1) % 35;

    if (u.stat === 'dead') {
      u.x += u.xvel;
      u.xvel *= 0.8;
      u.y += u.yvel;
      u.yvel += 0.1;
      u.z += u.yvel;
      this.spawnVfx(u.x - 6 + Math.random() * 12, u.y - 40 + Math.random() * 4, 'spirit', 1);
      u.rot += u.xvel > 0 ? u.yvel : -u.yvel;
      if (u.z > 32) {
        this.showScore('1,000', u.x, u.y - 36);
        this.actualScore += 1000 * this.multi;
        this.spawnVfx(u.rot > 0 ? u.x + 20 : u.x - 20, u.y - 20, 'kaboom', 1);
        this.ufo = null;
        this.ufoOn = false;
        this.audio.playSfx('boom');
      }
    } else if (u.stat === 'seek') {
      if (u.scan > 3) {
        u.xt = 0;
        u.yt = -50;
        u.stat = 'hover';
      } else {
        const col = 1 + Math.floor(Math.random() * 17);
        const row = Math.floor(Math.random() * 19);
        if (this.getShroom(col, row) === 1) {
          u.stat = 'hover';
          u.xt = col * W - 240 + W / 2;
          u.yt = row * H;
          u.col = col;
          u.row = row;
        }
      }
    } else if (u.stat === 'hover') {
      u.xvel = (u.xt - u.x) / 16;
      const yoff = (u.yt - u.y) / 16;
      u.x += u.xvel;
      u.y += yoff;
      u.rot = u.xvel / 2;
      if (Math.abs(u.xt - u.x) < 1 && Math.abs(u.yt - u.y) < 1) {
        if (u.scan <= 3) {
          u.stat = 'beam_on';
          u.x = u.xt;
          u.y = u.yt;
          u.t = 0;
          u.xvel = 0;
          this.audio.playSfx('beam');
        } else {
          this.ufo = null;
          this.ufoOn = false;
        }
      }
    } else if (u.stat === 'beam_on') {
      u.t++;
      u.beamVisible = true;
      if (u.beamScaleY < 100) u.beamScaleY += 5;
      if (u.t === 50 && this.getShroom(u.col, u.row) === 1) {
        this.setShroom(u.col, u.row, 2);
        const sh = this.getShroomObj(u.col, u.row);
        if (sh) {
          sh.health = 0;
          sh.vers = 'shield';
          sh.shieldFrame = 0;
          sh.hits = 0;
        }
      }
      if (u.t > 60) {
        u.t = 0;
        u.scan++;
        u.stat = 'beam_up';
      }
    } else if (u.stat === 'beam_up') {
      if (u.beamScaleY > 1) u.beamScaleY -= 15;
      if (u.beamScaleY < 5) {
        u.beamVisible = false;
        u.stat = 'seek';
      }
    }
  }

  _tickShells() {
    if (!this.safe) return;
    const sBox = this.shipBox();
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i];
      if (aabbOverlap({ x1: sh.x - 14, y1: sh.y - 12, x2: sh.x + 14, y2: sh.y + 12 }, sBox)) {
        this.dead();
      }
      sh.x += sh.xvel;
      sh.y += sh.yvel;
      sh.yvel += 0.4;
      sh.rot += sh.xvel;
      if (sh.x < -260 || sh.x > 260 || sh.y > 500) {
        this.shells.splice(i, 1);
      }
    }
  }

  _tickRocks() {
    if (!this.safe) return;
    for (let i = this.rocks.length - 1; i >= 0; i--) {
      const r = this.rocks[i];
      if (r.state === 'emerge') {
        if (r.animFrame < 33) r.animFrame++;
      } else if (r.state === 'hit1' || r.state === 'hit2') {
        if (r.animFrame < 5) r.animFrame++;
      } else if (r.state === 'hit3') {
        r.animFrame++;
        if (r.animFrame >= 11) r.dead = true;
      }
      if (r.dead) {
        this.setShroom(r.col, r.row, 0);
        this.setShroom(r.col + 1, r.row, 0);
        this.createZombie(r.col, r.row);
        this.rocks.splice(i, 1);
      }
    }
  }

  _tickZombies() {
    if (!this.safe) return;
    const sBox = this.shipBox();
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const zm = this.zombies[i];
      zm.alpha += zm.al;
      if (zm.alpha > 95) zm.al = -2;
      if (zm.alpha < 5) zm.al = 2;
      const row = Math.floor(zm.y / H);
      zm.depth = row * 500 + 250 + zm.d;

      if (zm.stat === 'appear') {
        zm.appearAge++;
        if (zm.appearAge >= 40) zm.stat = 'prepare';
      } else if (zm.stat === 'prepare') {
        zm.rot = 0;
        zm.stat = 'attack';
      } else if (zm.stat === 'attack') {
        const dy = Math.abs(this.ship.y - zm.y);
        const dx = this.ship.x - zm.x;
        const rad = Math.atan2(dy, dx);
        zm.rot = Math.max(Math.min(rad * RAD2DEG - 90, 60), -60);
        if (Math.abs(zm.rott - zm.rot) < zm.vel) zm.rott = zm.rot;
        else if (zm.rot > zm.rott) zm.rott += zm.vel;
        else if (zm.rot < zm.rott) zm.rott -= zm.vel;
        const rRad = zm.rott * DEG2RAD;
        zm.y += Math.cos(rRad) * zm.vel;
        zm.x -= Math.sin(rRad) * zm.vel;
        if (zm.y > 500) {
          this.zombies.splice(i, 1);
          continue;
        }
      }
      if (aabbOverlap({ x1: zm.x - 12, y1: zm.y - 26, x2: zm.x + 12, y2: zm.y }, sBox)) {
        this.dead();
      }
    }
  }

  _tickBats() {
    if (!this.safe) return;
    const sBox = this.shipBox();
    for (let i = this.bats.length - 1; i >= 0; i--) {
      const bt = this.bats[i];
      bt.animFrame = (bt.animFrame + 1) % 7;
      const rad = bt.rot * DEG2RAD;
      bt.y += Math.cos(rad) * bt.vel;
      bt.x -= Math.sin(rad) * bt.vel;
      bt.rot += 8 - Math.random() * 16;
      if (bt.y > 500 || bt.y < -20 || bt.x < -260 || bt.x > 260) {
        this.bats.splice(i, 1);
        this.batsOn = Math.max(0, this.batsOn - 1);
        continue;
      }
      if (aabbOverlap({ x1: bt.x - 10, y1: bt.y - 10, x2: bt.x + 10, y2: bt.y + 10 }, sBox)) {
        this.dead();
      }
    }
  }

  _tickDragon() {
    if (!this.dragonOn || !this.dragon || !this.safe) return;
    const d = this.dragon;
    d.x -= 2;
    d.y = d.yset + Math.sin(d.yvel * DEG2RAD) * 20;
    d.yvel = (d.yvel + 4) % 360;
    if (d.x < -400) {
      this.dragonOn = false;
      this.dragon = null;
      return;
    }
    if (this.eggs.length < 5 && d.x < 220 && d.x > -220 && Math.random() < this.eggRand) {
      this.createEgg(d.x, d.y);
    }
  }

  _tickEggs() {
    if (!this.safe) return;
    const sBox = this.shipBox();
    for (let i = this.eggs.length - 1; i >= 0; i--) {
      const e = this.eggs[i];
      if (!e.boom) {
        if (e.sc < 100) e.sc = Math.min(100, e.sc + 10);
        if (!e.tick) {
          e.y += e.yvel;
          e.yvel += 1;
        }
        if (e.y > e.ydest && Math.abs(e.yvel) > 1) {
          e.y = e.ydest;
          e.yvel = -Math.abs(e.yvel) * 0.5;
          this.audio.playSfx('dink');
        }
        e.x += e.xvel;
        if (e.tick) {
          e.xvel *= 0.92;
          e.animAge++;
          if (e.animAge >= 28) {
            e.boom = true;
            e.boomAge = 0;
            this.audio.playSfx('boom');
          }
        } else if (Math.abs(e.y - e.ydest) < 2 && Math.abs(e.yvel) <= 2) {
          e.y = e.ydest;
          e.tick = true;
          e.animAge = 0;
        }
      } else {
        e.boomAge++;
        if (e.boomAge === 5 || e.boomAge === 11 || e.boomAge === 20 || e.boomAge === 26 || e.boomAge === 31) {
          this.spawnVfx(e.x + Math.random() * 20 - 10, e.y + Math.random() * 12 - 6, 'spirit', 3);
        }
        if (e.boomAge >= 20 && e.dead === 0) e.dead = 1;
        if (e.dead === 0 && aabbOverlap({ x1: e.x - 24, y1: e.y - 24, x2: e.x + 24, y2: e.y + 24 }, sBox)) {
          this.dead();
        }
        if (e.boomAge >= 35) {
          this.eggs.splice(i, 1);
        }
      }
    }
  }

  _tickCloudAndZap() {
    if (this.cloudFlashAlpha > 0) {
      this.cloudFlashAlpha = Math.max(0, this.cloudFlashAlpha - 0.05);
    }
    if (!this.safe) return;
    if (this.cloudOn && this.cloud) {
      const c = this.cloud;
      c.y = c.yset + Math.sin(c.yvel * DEG2RAD) * 6 + (Math.random() * c.timer) / 6;
      c.yvel = (c.yvel + 5) % 360;
      c.x -= c.xvel;
      if (c.stat === 'floating') {
        if (Math.random() < 0.06 && !c.bolt) {
          c.stat = 'fire';
          c.timer = 0;
          c.bolt = true;
        }
        if (c.x < -340) {
          this.cloudOn = false;
          this.cloud = null;
        }
      } else if (c.stat === 'fire') {
        c.timer++;
        if (c.timer > 40) {
          c.stat = 'zap';
          c.strikeFrame = 0;
          this.cloudFlashAlpha = 0.75; // Sprite 51 frame 30 PlaceObject3_48_3 flash!
        }
      } else if (c.stat === 'zap') {
        c.timer = 0;
        c.strikeFrame++;
        if (c.strikeFrame === 4) {
          this.createZap(c.x, c.y);
          this.audio.playSfx('lbolt');
        }
        if (c.strikeFrame >= 15) {
          c.stat = 'floating';
        }
      }
    }

    if (this.zapp) {
      const z = this.zapp;
      z.age++;
      if (z.age >= 6) z.zapped = true;
      if (!z.zapped && aabbOverlap({ x1: z.x - 18, y1: z.y - 18, x2: z.x + 18, y2: z.y + 18 }, this.shipBox())) {
        this.dead();
      }
      z.timer = (z.timer + 1) % 3;
      if (z.timer === 0) this.spawnVfx(z.x, z.y, 'spirit', 1);
      if (z.age >= 21) {
        if (this.cloud) this.cloud.bolt = false;
        this.zapp = null;
      }
    }
  }

  _tickPowerUp() {
    if (this.gamePaused || (this.mOffWarning && this.mOffTimer < 180)) return;
    if (this.powerUps.length === 0) return;
    const sBox = this.shipBox();
    for (let i = this.powerUps.length - 1; i >= 0; i--) {
      const p = this.powerUps[i];
      p.age++;
      p.y += p.yvel;
      p.x += p.xvel;
      if (p.yvel < 12) p.yvel += 0.3;
      if (p.x < -210) { p.x = -210; p.xvel = Math.abs(p.xvel); }
      if (p.x > 200) { p.x = 200; p.xvel = -Math.abs(p.xvel); }
      if (aabbOverlap({ x1: p.x - 14, y1: p.y - 14, x2: p.x + 14, y2: p.y + 14 }, sBox)) {
        this.powerUps.splice(i, 1);
        this.givePup(p.stat);
        continue;
      }
      if (p.y > 500) {
        this.powerUps.splice(i, 1);
      }
    }
  }

  _tickVfxAndPopups() {
    for (let i = this.vfxList.length - 1; i >= 0; i--) {
      const v = this.vfxList[i];
      v.x += v.xvel;
      v.y += v.yvel;
      v.yvel += v.yacc;
      v.rot += v.rvel;
      v.age++;
      if (v.age >= v.maxAge) this.vfxList.splice(i, 1);
    }
    for (let i = this.scorePopups.length - 1; i >= 0; i--) {
      const p = this.scorePopups[i];
      p.age++;
      if (p.age >= p.maxAge) this.scorePopups.splice(i, 1);
    }
  }

  _tickHud() {
    // Achievements & Extra Lives (PlaceObject2_814)
    if (this.gameMode === 'survivor' && this.actualScore > 250000 && !this.ach250ks) {
      this.awardAch('250ks');
      this.ach250ks = true;
    }
    if (this.gameMode === 'arcade') {
      if (this.actualScore > 100000 && !this.ach100k) { this.awardAch('100k'); this.ach100k = true; }
      if (this.actualScore > 500000 && !this.ach500k) { this.awardAch('500k'); this.ach500k = true; }
      if (this.actualScore > 1000000 && !this.achMill) { this.awardAch('millarcade'); this.achMill = true; }
      if (this.actualScore > this.nextLives) {
        this.lives++;
        this.onMessage('extra life', 15, 50);
        this.audio.playSfx('yeah');
        this.nextLives += this.nextUp;
        this.nextUp += 20000;
      }
    }

    // Score rolling (exact multi-speed catchup)
    this.scoreHudX += (this.scoreHudTarget - this.scoreHudX) / 8;
    const diff = this.actualScore - this.displayScore;
    if (diff > 3000) this.displayScore += 399;
    if (this.actualScore - this.displayScore > 800) this.displayScore += 39;
    if (this.actualScore - this.displayScore > 400) this.displayScore += 16;
    if (this.actualScore - this.displayScore > 25) this.displayScore += 3;
    if (this.displayScore < this.actualScore) this.displayScore++;
    if (this.displayScore > this.actualScore) this.displayScore = this.actualScore;

    // Round & Timer HUD slide-ins
    if (this.gameMode !== 'timer') {
      this.roundHudX += (4 - this.roundHudX) / 8;
    } else {
      this.timerHudX += (240 - this.timerHudX) / 8;
    }

    // Life display shake
    if (this.gameMode === 'arcade') {
      if (this.lifeDisplayed !== this.lives) {
        this.lifeDisplayed = this.lives;
        this.lifeShake = 30;
      }
      if (this.lifeShake > 0) this.lifeShake--;
    }
  }

  // ==================== RENDER ====================
  render(ctx) {
    if (this.blurVal > 0) {
      // Fast hardware-friendly blur dissolve matching Flash BlurFilter(blurVal, blurVal, 1)
      const downSize = Math.max(20, Math.round(480 / (1 + this.blurVal * 0.28)));
      if (this._blurCanvas.width !== downSize || this._blurCanvas.height !== downSize) {
        this._blurCanvas.width = downSize;
        this._blurCanvas.height = downSize;
      }
      const bctx = this._blurCtx;
      bctx.setTransform(downSize / 480, 0, 0, downSize / 480, 0, 0);
      bctx.clearRect(0, 0, 480, 480);
      bctx.imageSmoothingEnabled = true;
      bctx.imageSmoothingQuality = 'medium';
      this._renderPlayfield(bctx);

      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - Math.pow(this.blurVal / 100, 1.7));
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this._blurCanvas, 0, 0, downSize, downSize, 0, 0, 480, 480);
      ctx.restore();
    } else {
      this._renderPlayfield(ctx);
    }

    // Thundercloud strike brief bright flash (Sprite 51 frame 30 PlaceObject3_48_3)
    if (this.cloudFlashAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = this.cloudFlashAlpha * 0.45;
      ctx.fillStyle = '#eef7ff';
      ctx.fillRect(0, 0, 480, 480);
      ctx.restore();
    }

    // 14. Off-screen mouse warning banner (before foreground pencils)
    if (this.mOffX > -190) {
      this.assets.drawAnim(ctx, 'm_off_panel', 0, this.mOffX, 174.1);
      const secLeft = Math.max(0, Math.floor((180 - this.mOffTimer) / 30));
      ctx.save();
      ctx.font = '900 26px "Trebuchet MS", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ee1111';
      ctx.fillText(String(secLeft), this.mOffX, 337);
      ctx.restore();
    }
  }

  _renderPlayfield(ctx) {
    ctx.save();
    ctx.translate(this.cx, this.cy);

    // 1. Spider trajectory preview line (feedback)
    if (this.feedbackLines.length > 0 && this.feedbackAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, this.feedbackAlpha / 100));
      ctx.strokeStyle = '#ccceee';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const [x1, y1, x2, y2] of this.feedbackLines) {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 2. Ground layer: expanded goos, small_goo, zappo, flea_sign
    for (const g of this.goos) {
      if (g.stat === 'expand') this._drawGoo(ctx, g);
    }
    for (const g of this.smGoo) {
      const len = this.assets.getAnimLength('small_goo');
      const fi = Math.min(len - 1, Math.floor((g.age / g.maxAge) * len));
      this.assets.drawAnim(ctx, 'small_goo', fi, g.x, g.y);
    }
    if (this.zapp) {
      const zlen = this.assets.getAnimLength('zappo');
      const zfi = Math.min(zlen - 1, Math.floor((this.zapp.age / 21) * zlen));
      this.assets.drawAnim(ctx, 'zappo', zfi, this.zapp.x, this.zapp.y);
    }
    for (const fs of this.fleaSigns) {
      const flen = this.assets.getAnimLength('flea_sign');
      const ffi = Math.min(flen - 1, Math.floor((fs.age / fs.maxAge) * flen));
      this.assets.drawAnim(ctx, 'flea_sign', ffi, fs.x, fs.y);
    }

    // 3. Depth-sorted main playfield drawables
    const drawList = [];

    for (let c = 0; c < 20; c++) {
      for (let r = 0; r < 30; r++) {
        const sh = this.shroomObjs[c][r];
        if (sh && !sh.removed) drawList.push({ d: sh.depth, fn: () => this._drawShroom(ctx, sh) });
      }
    }
    for (const seg of this.pede) {
      if (!seg.removed) drawList.push({ d: seg.depth, fn: () => this._drawPedeSeg(ctx, seg) });
    }
    for (const fl of this.fleas) {
      drawList.push({ d: fl.depth, fn: () => this._drawFlea(ctx, fl) });
    }
    for (const sp of this.spiders) {
      if (sp.visible) drawList.push({ d: sp.depth, fn: () => this._drawSpider(ctx, sp) });
    }
    for (const r of this.rocks) {
      drawList.push({ d: r.depth, fn: () => this._drawRock(ctx, r) });
    }
    for (const zm of this.zombies) {
      drawList.push({ d: zm.depth, fn: () => this._drawZombie(ctx, zm) });
    }
    if (this.hhouseOn && this.hhouse) {
      drawList.push({ d: this.hhouse.depth, fn: () => this.assets.drawAnim(ctx, 'hhouse', 0, this.hhouse.x, this.hhouse.y) });
    }
    if (this.ship.visible) {
      drawList.push({ d: this.ship.depth, fn: () => this._drawShip(ctx) });
    }

    drawList.sort((a, b) => a.d - b.d);
    for (const item of drawList) item.fn();

    // 4. Flying evil mushrooms & floating challenge mushrooms
    for (const sh of this.flShroom) {
      this._drawShroom(ctx, sh);
    }

    // 5. Falling shells
    for (const sh of this.shells) {
      this.assets.drawAnim(ctx, 'shell', 0, sh.x, sh.y, { rot: sh.rot });
    }

    // 6. Bats + shadows
    for (const bt of this.bats) {
      this.assets.drawAnim(ctx, 'fly_shad', 0, bt.x, bt.y + 13 - Math.random() * 2, { scaleX: 0.5, scaleY: 0.5 });
      this.assets.drawAnim(ctx, 'bat', bt.animFrame, bt.x, bt.y, { rot: bt.rot });
    }

    // 7. Bullets & bullet VFX trail
    for (const v of this.vfxList) {
      if (v.part === 'bullfx') this._drawVfx(ctx, v);
    }
    for (const b of this.bullets) {
      if (b.homing) {
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.rot * DEG2RAD);
        ctx.fillStyle = 'rgba(0, 195, 255, 0.35)';
        ctx.beginPath();
        ctx.ellipse(0, 0, 5.5, 10, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      this.assets.drawAnim(ctx, b.bname, 0, b.x, b.y, { rot: b.rot });
    }

    // 8. Power-up orbs (exact 3D coin-spin scaleX matching Sprite 241!)
    for (const p of this.powerUps) {
      const spinX = Math.max(0.05, Math.abs(Math.cos((p.age / 30) * Math.PI)));
      if (p.stat === 10) {
        // Custom HD vector Homing Shot orb (cyan-indigo crosshair coin)
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.scale(spinX, 1);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, 11.5, 0, Math.PI * 2);
        ctx.fill();
        const grd = ctx.createRadialGradient(-3, -3, 1, 0, 0, 10);
        grd.addColorStop(0, '#3ae8ff');
        grd.addColorStop(1, '#0068c8');
        ctx.fillStyle = grd;
        ctx.beginPath();
        ctx.arc(0, 0, 9.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
        ctx.moveTo(0, -8); ctx.lineTo(0, -3.5);
        ctx.moveTo(0, 3.5); ctx.lineTo(0, 8);
        ctx.moveTo(-8, 0); ctx.lineTo(-3.5, 0);
        ctx.moveTo(3.5, 0); ctx.lineTo(8, 0);
        ctx.stroke();
        ctx.fillStyle = '#fff066';
        ctx.beginPath();
        ctx.arc(0, 0, 1.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        this.assets.drawAnim(ctx, 'pup', p.stat - 1, p.x, p.y, { scaleX: spinX, scaleY: 1 });
      }
    }

    // 9. Air enemies: Fly, Butterfly, Spitting Goo, UFO, Eggs, Dragon, Cloud
    if (this.flyOn && this.fly) {
      const f = this.fly;
      this.assets.drawAnim(ctx, 'fly_shad', 0, f.x, f.y + 13);
      this.assets.drawAnim(ctx, 'fly', f.wingFrame, f.x, f.y, { rot: f.rot });
    }
    if (this.buttOn && this.butt) {
      this._drawButterfly(ctx, this.butt);
    }
    for (const g of this.goos) {
      if (g.stat === 'spit') this._drawGoo(ctx, g);
    }
    if (this.ufoOn && this.ufo) {
      this._drawUfo(ctx, this.ufo);
    }
    for (const e of this.eggs) {
      if (!e.tick && !e.boom) {
        this.assets.drawAnim(ctx, 'egg_shad', 0, e.x, e.ydest);
      }
      if (!e.boom) {
        const sc = e.sc / 100;
        if (!e.tick) {
          this.assets.drawAnim(ctx, 'egg_idle', 0, e.x, e.y, { scaleX: sc, scaleY: sc });
        } else {
          const len = this.assets.getAnimLength('egg_tick');
          const fi = Math.min(len - 1, Math.floor((e.animAge / 28) * len));
          this.assets.drawAnim(ctx, 'egg_tick', fi, e.x, e.y, { scaleX: sc, scaleY: sc });
        }
      } else {
        const len = this.assets.getAnimLength('egg_boom');
        const fi = Math.min(len - 1, Math.floor((e.boomAge / 35) * len));
        this.assets.drawAnim(ctx, 'egg_boom', fi, e.x, e.y);
      }
    }
    if (this.dragonOn && this.dragon) {
      this.assets.drawAnim(ctx, 'dragon', 0, this.dragon.x, this.dragon.y);
    }
    if (this.cloudOn && this.cloud) {
      const c = this.cloud;
      if (c.stat === 'zap') {
        const len = this.assets.getAnimLength('cloud_strike');
        const jx = c.strikeFrame >= 3 ? Math.random() * 1.5 - 0.75 : 0;
        const jy = c.strikeFrame >= 3 ? Math.random() * 3 - 1.5 : 0;
        this.assets.drawAnim(ctx, 'cloud_strike', Math.min(len - 1, c.strikeFrame), c.x + jx, c.y + jy);
      } else {
        this.assets.drawAnim(ctx, 'cloud_idle', 0, c.x, c.y);
      }
    }

    // 10. All other VFX (explosions, splats, fragments, smoke)
    for (const v of this.vfxList) {
      if (v.part !== 'bullfx') this._drawVfx(ctx, v);
    }

    // 11. Floating shot_score popups (exact ease-out quadratic rise -7.8 -> -31.8)
    ctx.save();
    ctx.font = 'bold 12px "Trebuchet MS", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const p of this.scorePopups) {
      const progress = p.age / p.maxAge;
      const alpha = progress < 0.65 ? 1 : 1 - (progress - 0.65) / 0.35;
      const ease = 1 - Math.pow(1 - progress, 2);
      const py = p.y - 4 - ease * 24;
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#000000';
      ctx.strokeText(p.text, p.x, py);
      ctx.fillStyle = p.color || '#ffffff';
      ctx.fillText(p.text, p.x, py);
    }
    ctx.restore();

    // 12. Challenge score visual centipede board (gmode 7/8/9)
    if (this.gmode === 8 || this.gmode === 9) {
      const coords = this.assets.manifest.challengeCoords;
      ctx.save();
      ctx.translate(-175, 80);
      ctx.scale(0.8, 0.8);
      for (let i = 0; i < this.chscVisibleCount && i < coords.length; i++) {
        const [cx2, cy2] = coords[i];
        this.assets.drawAnim(ctx, 'pede_art', this.chscColors[i] || 0, cx2, cy2);
      }
      ctx.restore();
    }

    // 13. Time-freeze cyan-green aura overlay
    if (this.frozen && this.gfa > 0) {
      ctx.save();
      ctx.globalAlpha = (this.gfa / 100) * 0.22;
      ctx.fillStyle = '#38b571';
      ctx.fillRect(-240, 0, 480, 480);
      ctx.restore();
    }

    ctx.restore(); // undo translate(cx, cy)
  }

  /** Drawn AFTER foreground pencils, matching Flash depths 463..469 */
  renderHud(ctx) {
    ctx.save();
    ctx.lineJoin = 'round';

    // Score (top-right, depth 463)
    ctx.font = '900 22px "Trebuchet MS", "Arial Black", sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    const scoreTxt = formatCommas(this.displayScore);
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#111111';
    ctx.strokeText(scoreTxt, this.scoreHudX - 2, 4);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(scoreTxt, this.scoreHudX - 2, 4);

    // Top-left Mode / Lives indicator
    if (this.gameMode === 'arcade') {
      const ox = this.lifeShake > 0 ? (Math.random() * this.lifeShake) / 10 - this.lifeShake / 20 : 0;
      const oy = this.lifeShake > 0 ? (Math.random() * this.lifeShake) / 10 - this.lifeShake / 20 : 0;
      const lx = 39 + ox;
      const ly = 5 + oy;
      if (this.lives > 3) {
        this.assets.drawAnim(ctx, 'ship', 4, lx, ly);
        ctx.font = '900 16px "Trebuchet MS", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = '#111111';
        ctx.strokeText('x' + this.lives, lx + 20, ly + 1);
        ctx.fillStyle = '#ffffff';
        ctx.fillText('x' + this.lives, lx + 20, ly + 1);
      } else {
        for (let i = 0; i < this.lives; i++) {
          this.assets.drawAnim(ctx, 'ship', 4, lx + i * 18, ly);
        }
      }
    } else if (this.gameMode === 'freeplay') {
      ctx.fillStyle = 'rgba(14, 74, 82, 0.85)';
      ctx.strokeStyle = '#4ad295';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(40, 5, 68, 18, 9);
      ctx.fill();
      ctx.stroke();
      ctx.font = '900 10px "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#d4ffea';
      ctx.fillText('∞ 畅玩', 74, 14.5);
    } else if (this.gameMode === 'musou') {
      ctx.fillStyle = 'rgba(110, 22, 10, 0.88)';
      ctx.strokeStyle = '#ff9d2e';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(40, 5, 86, 18, 9);
      ctx.fill();
      ctx.stroke();
      ctx.font = '900 10px "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffe680';
      ctx.fillText('⚡×3 无双 ∞', 83, 14.5);
    }

    // Round counter (bottom-left, depth 467, all non-timer modes)
    if (this.gameMode !== 'timer') {
      ctx.font = '900 22px "Trebuchet MS", "Arial Black", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      const rTxt = formatCommas(this.round);
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#111111';
      ctx.strokeText(rTxt, this.roundHudX, 476);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(rTxt, this.roundHudX, 476);
    } else {
      // Countdown Timer (top-center, depth 469)
      const frameLeft = this.gameOver ? 0 : Math.max(0, 3600 - this.timerCounter);
      const min = Math.floor(frameLeft / 1800);
      const secNum = Math.floor((frameLeft % 1800) / 30);
      const sec = secNum < 10 ? '0' + secNum : String(secNum);
      const tTxt = `${min}:${sec}`;
      ctx.font = '900 22px "Trebuchet MS", "Arial Black", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#111111';
      ctx.strokeText(tTxt, this.timerHudX, 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(tTxt, this.timerHudX, 4);
    }

    // Active Stacked Power-Up indicator pills (all active buffs visible simultaneously!)
    const buffSpecs = [
      { k: 'triple', lbl: 'TRIPLE', col: '#3bb54a' },
      { k: 'homing', lbl: 'HOMING', col: '#0098e6' },
      { k: 'shield', lbl: 'SHIELD', col: '#d926a9' },
      { k: 'frozen', lbl: 'FREEZE', col: '#28c78a' },
      { k: 'burst',  lbl: 'BURST',  col: '#9138e0' },
      { k: 'goo',    lbl: 'NO-GOO', col: '#1ba39c' },
    ];
    const activeBuffs = buffSpecs.filter((b) => this.pupTimers[b.k] > 0);
    if (activeBuffs.length > 0) {
      const fmtSec = (frames) => {
        const s = Math.ceil(frames / 36);
        if (s >= 60) return `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s`;
        return `${s}s`;
      };
      const pillW = 76;
      const gap = 4;
      const maxPerRow = 3;
      const startY = this.gameMode === 'timer' ? 30 : 6;
      activeBuffs.forEach((b, idx) => {
        const row = Math.floor(idx / maxPerRow);
        const col = idx % maxPerRow;
        const rowCount = Math.min(maxPerRow, activeBuffs.length - row * maxPerRow);
        const rowW = rowCount * pillW + (rowCount - 1) * gap;
        const px = 240 - rowW / 2 + col * (pillW + gap);
        const py = startY + row * 17;
        const pct = Math.max(0, Math.min(1, this.pupTimers[b.k] / Math.max(1, this.pupMaxTimers[b.k])));
        ctx.fillStyle = 'rgba(18, 32, 46, 0.78)';
        ctx.beginPath();
        ctx.roundRect(px, py, pillW, 14, 7);
        ctx.fill();
        ctx.fillStyle = b.col;
        ctx.beginPath();
        ctx.roundRect(px + 1.5, py + 1.5, (pillW - 3) * pct, 11, 5.5);
        ctx.fill();
        ctx.font = '800 8.5px "Trebuchet MS", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(`${b.lbl} ${fmtSec(this.pupTimers[b.k])}`, px + pillW / 2, py + 7.5);
      });
    }

    // Show subtle resume reminder only after initial "Game Paused" banner finishes sliding off
    if (this.gamePaused && this.pauseMsgTicks > 95) {
      ctx.fillStyle = 'rgba(18, 28, 38, 0.78)';
      ctx.beginPath();
      ctx.roundRect(130, 224, 220, 32, 10);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 13px "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('已暂停 · 点击继续或按 P 键', 240, 240);
    }

    ctx.restore();
  }

  // ==================== INDIVIDUAL SPRITE DRAWERS ====================
  _drawShip(ctx) {
    const s = this.ship;
    ctx.save();
    ctx.globalAlpha = s.alpha;
    if (s.shieldVisible) {
      this.assets.drawAnim(ctx, 'ship_shield', s.shieldFrame, s.x + 8, s.y + 8.2);
    }
    const frameIdx = Math.max(0, Math.min(8, Math.floor(s.frm) - 1));
    this.assets.drawAnim(ctx, 'ship', frameIdx, s.x, s.y);
    if (s.gunkVisible) {
      this.assets.drawAnim(ctx, 'ship_gunk', s.gunkFrame, s.x + 0.4, s.y - 1.4);
    }
    ctx.restore();
  }

  _drawShroom(ctx, sh) {
    if (sh.hasShad) {
      this.assets.drawAnim(ctx, 'shroom_shad', 0, sh.x + sh.shadX, sh.y + sh.shadY);
    }
    const sc = sh.scale / 100;
    const opts = sc !== 1 ? { scaleX: sc, scaleY: sc } : null;
    if (sh.stat === 'fly' || sh.stat === 'attack') {
      this.assets.drawAnim(ctx, `mush${sh.mushType}_evil`, Math.min(10, sh.evilFrame), sh.x, sh.y, opts);
    } else if (sh.vers === 'shield') {
      this.assets.drawAnim(ctx, `mush${sh.mushType}_shield`, Math.min(10, sh.shieldFrame), sh.x, sh.y, opts);
    } else {
      const dmgIdx = Math.min(3, Math.floor(sh.health / 5));
      this.assets.drawAnim(ctx, `mush${sh.mushType}_dmg`, dmgIdx, sh.x, sh.y, opts);
    }
  }

  _drawPedeSeg(ctx, seg) {
    if (seg.part === 'body') {
      const legData = this.assets.manifest.pedeLegFrames[Math.floor(seg.legFrm) % 60];
      const footKey = this.assets.getAnimKey('pede_foot', 0);
      ctx.save();
      ctx.translate(seg.x, seg.y - 22.5);
      if (legData && footKey) {
        this.assets.drawKeyMatrix(ctx, footKey, legData[0]);
        this.assets.drawKeyMatrix(ctx, footKey, legData[1]);
      }
      this.assets.drawAnim(ctx, 'pede_art', seg.artFrame, 0, legData ? legData[2] : 0);
      ctx.restore();
    } else if (seg.part === 'head') {
      // pede_head frames: [0:right1, 1:left1, 2:front1, 3:right2, 4:left2, 5:front2]
      const base = seg.headType === 2 ? 3 : 0;
      const off = seg.headPose === 'left' ? 1 : seg.headPose === 'front' ? 2 : 0;
      this.assets.drawAnim(ctx, 'pede_head', base + off, seg.x, seg.y + seg.headY);
    }
  }

  _drawSpider(ctx, sp) {
    const animName = sp.anim === 'down' ? 'spider_legs_down' : 'spider_legs_up';
    const len = this.assets.getAnimLength(animName);
    const fi = Math.min(len - 1, Math.floor(sp.legTick / 2));
    this.assets.drawAnim(ctx, animName, fi, sp.x, sp.y);
    this.assets.drawAnim(ctx, 'spider_body', sp.skin, sp.x - 2.5, sp.y - 5.25);
  }

  _drawFlea(ctx, fl) {
    this.assets.drawAnim(ctx, 'flea_wings', fl.wingFrame, fl.x, fl.y);
    this.assets.drawAnim(ctx, 'flea_body', fl.skin, fl.x - 4.0, fl.y - 24.9);
  }

  _drawButterfly(ctx, bt) {
    this.assets.drawAnim(ctx, 'fly_shad', 0, bt.x, bt.y + 14 - Math.random() * 2);
    const flap = this.assets.manifest.butterflyFlap[bt.flap % 44] || [1, 1];
    ctx.save();
    ctx.translate(bt.x, bt.y);
    ctx.rotate(bt.rot * DEG2RAD);
    this.assets.drawAnim(ctx, 'bfly_rwing', bt.wing - 1, 1.8, 0, { scaleX: flap[0] });
    this.assets.drawAnim(ctx, 'bfly_lwing', bt.wing - 1, -1.8, 0, { scaleX: flap[1] });
    this.assets.drawKey(ctx, 'bfly_body', 0, 0);
    ctx.restore();
  }

  _drawGoo(ctx, g) {
    if (g.stat === 'spit') {
      this.assets.drawAnim(ctx, 'goo_yuk_spit', 0, g.x, g.y);
    } else {
      const len = this.assets.getAnimLength('goo_yuk_grow');
      // First 35 frames grow 1:1, then remaining frames map across fade
      let fi;
      if (g.age < 35) fi = Math.min(len - 1, g.age);
      else fi = Math.min(len - 1, 35 + Math.floor(((g.age - 35) / 214) * (len - 35)));
      this.assets.drawAnim(ctx, 'goo_yuk_grow', fi, g.x, g.y);
    }
  }

  _drawUfo(ctx, u) {
    const shadY = u.stat !== 'dead' ? u.y - 24 : u.y - 16 - u.z;
    this.assets.drawAnim(ctx, 'fly_shad', 0, u.x, shadY);
    ctx.save();
    ctx.translate(u.x, u.y);
    ctx.rotate(u.rot * DEG2RAD);
    if (u.beamVisible) {
      this.assets.drawAnim(ctx, 'ufo_beam', u.beamFrame, 0, -37, { scaleY: u.beamScaleY / 100 });
    }
    this.assets.drawKey(ctx, 'ufo_body', 0, 0);
    const lx = u.lightFrame < 18 ? -19.85 : 13.9;
    const ly = u.lightFrame < 18 ? -40.5 : -48.35;
    this.assets.drawAnim(ctx, 'ufo_light', u.lightFrame % Math.max(1, this.assets.getAnimLength('ufo_light')), lx, ly);
    ctx.restore();
  }

  _drawRock(ctx, r) {
    if (r.state === 'emerge') {
      const len = this.assets.getAnimLength('rock_emerge');
      const fi = Math.min(len - 1, Math.floor((r.animFrame / 33) * len));
      this.assets.drawAnim(ctx, 'rock_emerge', fi, r.x, r.y);
    } else {
      const len = this.assets.getAnimLength('rock_' + r.state);
      this.assets.drawAnim(ctx, 'rock_' + r.state, Math.min(len - 1, r.animFrame), r.x, r.y);
    }
  }

  _drawZombie(ctx, zm) {
    ctx.save();
    ctx.globalAlpha = Math.max(0.05, Math.min(1, zm.alpha / 100));
    if (zm.stat === 'appear') {
      const sc = Math.min(1, zm.appearAge / 35);
      this.assets.drawKey(ctx, 'ghost_swirl', zm.x, zm.y - 12, { rot: zm.appearAge * 12, scaleX: sc, scaleY: sc, alpha: 0.7 });
      this.assets.drawAnim(ctx, 'ghost_skin', zm.skin, zm.x, zm.y - 12, { scaleX: sc, scaleY: sc });
    } else {
      this.assets.drawAnim(ctx, 'ghost_skin', zm.skin, zm.x, zm.y - 12);
    }
    ctx.restore();
  }

  _drawVfx(ctx, v) {
    const animName = v.part === 'rocks' ? 'rocks_vfx' : v.part;
    const len = this.assets.getAnimLength(animName);
    if (len === 0) return;
    const fi = Math.min(len - 1, Math.floor((v.age / v.maxAge) * len));
    this.assets.drawAnim(ctx, animName, fi, v.x, v.y, { rot: v.rot });
  }
}
