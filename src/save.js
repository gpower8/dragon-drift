import { VEHICLES, POWERS, ACHIEVEMENTS, TRACKS } from './data.js';

const KEY = 'dragonDrift.save.v1';

function fresh() {
  return {
    coins: 300,
    vehicle: 'zoomer',
    wheel: 'basic',
    owned: { zoomer: true },
    ownedWheels: { basic: true },
    paint: {},              // vehicleId -> color
    upgrades: {},           // vehicleId -> {engine, turbo, handling, armor}
    power: 'megaboost',
    powersSeen: { megaboost: true },
    achievements: {},       // id -> true
    unlockedTracks: { jungle: true },
    best: {},               // trackId -> best place (1-based)
    bestTime: {},           // trackId -> seconds
    stats: { races: 0, wins: 0, crabs: 0, plants: 0, driftTime: 0, ultraBoosts: 0, itemHits: 0, barrels: 0, trackCoins: 0, tricks: 0, topSpeed: 0, dragonsStunned: 0, volcanoWins: 0, tracksWon: 0 },
    wonTracks: {},
    settings: { sound: true, music: true, quality: null, difficulty: 'normal', autoGas: null },
  };
}

export const save = load();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const data = JSON.parse(raw);
      const base = fresh();
      // merge so new fields appear for old saves
      return {
        ...base, ...data,
        stats: { ...base.stats, ...(data.stats || {}) },
        settings: { ...base.settings, ...(data.settings || {}) },
      };
    }
  } catch { /* corrupted or unavailable storage */ }
  return fresh();
}

export function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* ignore */ }
}

export function resetSave() {
  const f = fresh();
  for (const k of Object.keys(save)) delete save[k];
  Object.assign(save, f);
  persist();
}

export function getUpgrades(vehicleId) {
  if (!save.upgrades[vehicleId]) save.upgrades[vehicleId] = { engine: 0, turbo: 0, handling: 0, armor: 0 };
  return save.upgrades[vehicleId];
}

export function getPaint(vehicleId) {
  return save.paint[vehicleId] || VEHICLES.find(v => v.id === vehicleId).color;
}

export function isPowerUnlocked(p) {
  if (!p.unlock) return true;
  return (save.stats[p.unlock.stat] || 0) >= p.unlock.goal;
}

// Check achievements + powers. Returns list of newly unlocked things: {kind, name, icon, reward}
export function checkUnlocks() {
  const out = [];
  for (const a of ACHIEVEMENTS) {
    if (save.achievements[a.id]) continue;
    if ((save.stats[a.stat] || 0) >= a.goal) {
      save.achievements[a.id] = true;
      save.coins += a.reward;
      out.push({ kind: 'achievement', name: a.name, icon: '🏆', reward: a.reward, desc: a.desc });
    }
  }
  for (const p of POWERS) {
    if (save.powersSeen[p.id]) continue;
    if (isPowerUnlocked(p)) {
      save.powersSeen[p.id] = true;
      out.push({ kind: 'power', name: p.name, icon: p.icon, desc: p.desc, id: p.id });
    }
  }
  if (out.length) persist();
  return out;
}

export function trackUnlocked(i) {
  return !!save.unlockedTracks[TRACKS[i].id];
}
