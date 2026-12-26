/**
 * Persistent local storage for XP, 36 International Butterflies, 9 Stackable 3-Tier Power-Ups
 * (including Homing Bullets), Achievements, Stage Size Preference, and 5-Mode High Scores.
 *
 * 3-Tier Power-Up Scaling:
 * - Lv.1 XP = Original XP / 100  | Base duration = 3s (108 frames @ 36 FPS)
 * - Lv.2 XP = Lv.1 XP × 10       | Freeze: +1s (4s)  | Other timed skills: ×2 (6s)
 * - Lv.3 XP = Lv.2 XP × 10       | Freeze: +2s (6s)  | Other timed skills: ×2 (12s)
 * All power-up effects stack simultaneously!
 */
const STORAGE_KEY = 'pede_off_v13_save';

export const FPS = 36;
export const BASE_SKILL_SEC = 3;

export const POWERUP_ITEMS = [
  { key: 'p_triple',   id: 'btn_triple', title: 'Triple shot (三连发)',       origXp: 150000, xpCosts: [1500, 15000, 150000], x: -67.6, y: 38.35, kind: 'timed' },
  { key: 'p_bspeed',   id: 'btn_bspeed', title: 'Bullet speed (弹速强化)',    origXp: 10000,  xpCosts: [100,  1000,  10000],  x: -35.2, y: 38.35, kind: 'bspeed' },
  { key: 'p_clock',    id: 'btn_time',   title: 'Freeze time (时间静止)',     origXp: 100000, xpCosts: [1000, 10000, 100000], x: -2.8,  y: 38.35, kind: 'freeze' },
  { key: 'p_burst',    id: 'btn_burst',  title: 'Starburst (星爆散射)',       origXp: 200000, xpCosts: [2000, 20000, 200000], x: 30.35, y: 38.35, kind: 'timed' },
  { key: 'p_homing',   id: 'btn_homing', title: 'Homing shot (子弹追踪)',     origXp: 120000, xpCosts: [1200, 12000, 120000], x: 72.6,  y: 38.35, kind: 'timed', customIcon: true },
  { key: 'p_shield',   id: 'btn_shield', title: 'Invulnerability (无敌护盾)', origXp: 35000,  xpCosts: [350,  3500,  35000],  x: -67.6, y: 70.35, kind: 'timed' },
  { key: 'p_sh_speed', id: 'btn_speed',  title: 'Ship speed (移速强化)',      origXp: 20000,  xpCosts: [200,  2000,  20000],  x: -35.2, y: 70.35, kind: 'shspeed' },
  { key: 'p_goo',      id: 'btn_goo',    title: 'Goo shield (免减速护盾)',    origXp: 70000,  xpCosts: [700,  7000,  70000],  x: -2.8,  y: 70.35, kind: 'timed' },
  { key: 'p_more',     id: 'btn_more',   title: 'Drop rate (高爆率道具)',     origXp: 50000,  xpCosts: [500,  5000,  50000],  x: 30.35, y: 70.35, kind: 'more' },
  { key: 'all',        id: 'btn_all',    title: 'All power-ups (全道具升级)', origXp: 300000, xpCosts: [3000, 30000, 300000], x: 72.6,  y: 70.35, kind: 'all' },
];

export const ALL_SKILL_KEYS = [
  'p_triple', 'p_bspeed', 'p_clock', 'p_burst', 'p_homing',
  'p_shield', 'p_sh_speed', 'p_goo', 'p_more',
];

export const ITEM_BY_KEY = Object.fromEntries(POWERUP_ITEMS.map((it) => [it.key, it]));

export const ACHIEVEMENTS = [
  { id: '100k',       label: '100,000 in Arcade mode' },
  { id: '500k',       label: '500,000 in Arcade mode' },
  { id: 'millarcade', label: 'One million in Arcade mode' },
  { id: '250ks',      label: '250,000 in Survivor mode!' },
  { id: 'multiten',   label: 'Earned the x10 multiplier' },
  { id: 'haunted',    label: 'Saw the Haunted House' },
  { id: 'flies',      label: 'Collected 18 butterflies!' },
];

/**
 * Duration in seconds for timed skills:
 * - All skills start at 3s (Lv.1)
 * - Freeze time (p_clock): Lv.1 = 3s, Lv.2 = 4s (+1s), Lv.3 = 6s (+2s)
 * - Other timed skills:    Lv.1 = 3s, Lv.2 = 6s (×2), Lv.3 = 12s (×2)
 */
export function skillDurationSec(itemKey, lv) {
  const tier = Math.max(1, Math.min(3, lv || 1));
  if (itemKey === 'p_clock') {
    if (tier === 1) return 3;
    if (tier === 2) return 4; // +1s
    return 6;                 // +2s
  }
  if (tier === 1) return 3;
  if (tier === 2) return 6;   // ×2
  return 12;                  // ×2 again
}

export function skillDurationFrames(itemKey, lv) {
  return skillDurationSec(itemKey, lv) * FPS;
}

export function skillTierSummary(itemKey, lv) {
  const item = ITEM_BY_KEY[itemKey];
  if (!item) return '';
  if (item.kind === 'freeze') {
    return lv === 1 ? '3s' : lv === 2 ? '4s (+1s)' : '6s (+2s)';
  }
  if (item.kind === 'timed') {
    return lv === 1 ? '3s' : lv === 2 ? '6s (×2)' : '12s (×4)';
  }
  if (item.kind === 'bspeed') {
    return lv === 1 ? '弹速上限 14' : lv === 2 ? '弹速上限 17' : '弹速上限 20';
  }
  if (item.kind === 'shspeed') {
    return lv === 1 ? '高灵敏度 Lv.1' : lv === 2 ? '极速响应 Lv.2' : '瞬移手感 Lv.3';
  }
  if (item.kind === 'more') {
    return lv === 1 ? '掉率 2.5×' : lv === 2 ? '掉率 5×' : '掉率 10×';
  }
  return lv === 1 ? '全 Lv.1 (基础3s)' : lv === 2 ? '全 Lv.2 (时停+1s/其他×2)' : '全 Lv.3 (时停+2s/其他×4)';
}

function defaultSave() {
  return {
    xp: 0,
    bfly: 'x'.repeat(36),
    freeLevels: {}, // { p_triple: 0..3, ..., all: 0..3 }
    achievements: {},
    mhide: true,
    stageScalePct: 100, // Adjustable stage size (55..100%)
    scores: {
      arcade: [],
      survivor: [],
      timer: [],
      freeplay: [],
      musou: [],
    },
  };
}

export class SaveStore {
  constructor() {
    this.data = this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const def = defaultSave();
        const freeLevels = { ...(parsed.freeLevels || {}) };
        if (parsed.freeUnlocks && typeof parsed.freeUnlocks === 'object') {
          for (const [k, v] of Object.entries(parsed.freeUnlocks)) {
            if (v && !freeLevels[k]) freeLevels[k] = 1;
          }
        }
        const merged = {
          ...def,
          ...parsed,
          freeLevels,
          achievements: { ...def.achievements, ...(parsed.achievements || {}) },
          scores: {
            arcade: parsed.scores?.arcade || [],
            survivor: parsed.scores?.survivor || [],
            timer: parsed.scores?.timer || [],
            freeplay: parsed.scores?.freeplay || [],
            musou: parsed.scores?.musou || [],
          },
        };
        if (typeof merged.bfly !== 'string' || merged.bfly.length < 36) {
          merged.bfly = (merged.bfly || '').padEnd(36, 'x').slice(0, 36);
        }
        if (typeof merged.stageScalePct !== 'number' || merged.stageScalePct < 50 || merged.stageScalePct > 100) {
          merged.stageScalePct = 100;
        }
        return merged;
      }
    } catch (_) {}
    return defaultSave();
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch (_) {}
  }

  get xp() { return this.data.xp; }
  addXp(amount) {
    this.data.xp += Math.max(0, Math.floor(amount));
    this.save();
  }

  get mhide() { return this.data.mhide; }
  set mhide(v) {
    this.data.mhide = !!v;
    this.save();
  }

  get stageScalePct() { return this.data.stageScalePct ?? 100; }
  set stageScalePct(pct) {
    this.data.stageScalePct = Math.max(50, Math.min(100, Math.round(pct)));
    this.save();
  }

  hasButterfly(wing1to36) {
    return this.data.bfly.charAt(wing1to36 - 1) === 'z';
  }

  collectButterfly(wing1to36) {
    const idx = wing1to36 - 1;
    if (idx < 0 || idx >= 36) return 0;
    const arr = this.data.bfly.split('');
    arr[idx] = 'z';
    this.data.bfly = arr.join('');
    this.save();
    return this.butterflyCount();
  }

  butterflyCount() {
    let c = 0;
    for (let i = 0; i < 36; i++) if (this.data.bfly[i] === 'z') c++;
    return c;
  }

  _xpLevelFor(itemKey) {
    const item = ITEM_BY_KEY[itemKey];
    if (!item) return 0;
    const xp = this.data.xp;
    if (xp >= item.xpCosts[2]) return 3;
    if (xp >= item.xpCosts[1]) return 2;
    if (xp >= item.xpCosts[0]) return 1;
    return 0;
  }

  getItemLevel(itemKey) {
    const u = this.data.freeLevels || {};
    const allLv = Math.max(this._xpLevelFor('all'), u.all || 0);
    if (itemKey === 'all') {
      let minLv = 3;
      for (const k of ALL_SKILL_KEYS) {
        minLv = Math.min(minLv, Math.max(this._xpLevelFor(k), u[k] || 0, allLv));
      }
      return minLv;
    }
    return Math.min(3, Math.max(this._xpLevelFor(itemKey), u[itemKey] || 0, allLv));
  }

  getLevels() {
    return {
      p_speed:    this.getItemLevel('p_bspeed'),
      p_bspeed:   this.getItemLevel('p_bspeed'),
      p_sh_speed: this.getItemLevel('p_sh_speed'),
      p_shield:   this.getItemLevel('p_shield'),
      p_more:     this.getItemLevel('p_more'),
      p_goo:      this.getItemLevel('p_goo'),
      p_clock:    this.getItemLevel('p_clock'),
      p_triple:   this.getItemLevel('p_triple'),
      p_burst:    this.getItemLevel('p_burst'),
      p_homing:   this.getItemLevel('p_homing'),
      all:        this.getItemLevel('all'),
    };
  }

  getFlags() {
    const lv = this.getLevels();
    return {
      p_speed:    lv.p_bspeed >= 1,
      p_sh_speed: lv.p_sh_speed >= 1,
      p_shield:   lv.p_shield >= 1,
      p_more:     lv.p_more >= 1,
      p_goo:      lv.p_goo >= 1,
      p_clock:    lv.p_clock >= 1,
      p_triple:   lv.p_triple >= 1,
      p_burst:    lv.p_burst >= 1,
      p_homing:   lv.p_homing >= 1,
      timer_mode: lv.all >= 1,
      levels:     lv,
    };
  }

  isItemActive(itemKey) {
    return this.getItemLevel(itemKey) >= 1;
  }

  setFreeLevel(itemKey, lv) {
    const clamped = Math.max(0, Math.min(3, Math.floor(lv)));
    if (!this.data.freeLevels) this.data.freeLevels = {};
    this.data.freeLevels[itemKey] = clamped;
    this.save();
  }

  upgradeItemFree(itemKey) {
    const cur = this.getItemLevel(itemKey);
    if (cur < 3) {
      this.setFreeLevel(itemKey, cur + 1);
      return cur + 1;
    }
    return cur;
  }

  unlockItem(itemKey) {
    return this.upgradeItemFree(itemKey);
  }

  resetFreeUnlocks() {
    this.data.freeLevels = {};
    delete this.data.freeUnlocks;
    this.save();
  }

  awardAchievement(id) {
    if (this.data.achievements[id]) return false;
    this.data.achievements[id] = true;
    this.save();
    return true;
  }

  hasAchievement(id) {
    return !!this.data.achievements[id];
  }

  recordScore(mode, entry) {
    const list = this.data.scores[mode] || [];
    list.push({ ...entry, ts: Date.now() });
    list.sort((a, b) => b.score - a.score);
    this.data.scores[mode] = list.slice(0, 10);
    this.save();
    return this.data.scores[mode];
  }

  getScores(mode) {
    return this.data.scores[mode] || [];
  }
}

export function formatCommas(n) {
  return Math.floor(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
