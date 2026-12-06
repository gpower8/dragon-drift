import * as THREE from 'three';
import { VEHICLES, WHEELS, UPGRADES, MAX_UPGRADE, upgradeCost, PAINTS, ITEMS, POWERS, ACHIEVEMENTS, TRACKS, DIFFICULTIES, PLACE_REWARD } from './data.js';
import { save, persist, resetSave, getUpgrades, getPaint, isPowerUnlocked, checkUnlocks, trackUnlocked } from './save.js';
import { Input } from './input.js';
import { audio } from './audio.js';
import { Race, ordinal } from './race.js';
import { Showroom } from './showroom.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };

// ---------- renderer ----------
const canvas = $('game');
const input = new Input();
const isTouch = input.isTouch;
if (isTouch) document.body.classList.add('touch');
if (save.settings.quality === null) save.settings.quality = isTouch || Math.min(screen.width, screen.height) < 700 ? 'low' : 'high';
if (save.settings.autoGas === null) save.settings.autoGas = isTouch;
input.autoGas = save.settings.autoGas;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: save.settings.quality === 'high', powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
function applyQuality() {
  const high = save.settings.quality === 'high';
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, high ? 2 : 1.5));
  renderer.shadowMap.enabled = high;
  renderer.shadowMap.type = THREE.PCFShadowMap;
}
applyQuality();

const camera = new THREE.PerspectiveCamera(64, 1, 0.3, 900);
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  showroom?.layout(currentScreen);
  $('rotateHint').classList.toggle('hidden', !(race && isTouch && h > w));
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 200));

// ---------- audio ----------
try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* ignore */ }
audio.setMuted(!save.settings.sound);
audio.setMusicEnabled(save.settings.music);
const unlockAudio = () => audio.unlock();
window.addEventListener('pointerdown', unlockAudio, { capture: true });
window.addEventListener('keydown', unlockAudio, { capture: true });
audio.startMusic(4);

// ---------- showroom ----------
let showroom = new Showroom(camera);
let race = null;
let paused = false;
let currentScreen = 'title';
let lastRace = null; // {trackIndex}
const raceUnlocks = [];

// ---------- screens ----------
function show(name) {
  currentScreen = name;
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('on', s.id === 'scr-' + name));
  document.querySelectorAll('.menu-only').forEach(s => s.classList.toggle('hidden', !!race));
  if (name === 'tracks') renderTracks();
  if (name === 'garage') { garage.previewVehicle = save.vehicle; garage.previewWheel = save.wheel; renderGarage(); }
  if (name === 'powers') renderPowers();
  if (name === 'trophies') renderTrophies();
  if (name !== 'garage') showroom.setCar(save.vehicle, save.wheel, getPaint(save.vehicle));
  showroom.layout(name);
  updateCoins();
}
document.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => { audio.play('click'); show(b.dataset.goto); }));

function updateCoins() { $('coinCount').textContent = save.coins.toLocaleString(); }

// ---------- toasts ----------
function toast(html, dur = 3200) {
  const t = el('div', 'toast', html);
  $('toasts').appendChild(t);
  while ($('toasts').children.length > 3) $('toasts').firstChild.remove();
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, dur);
}

function announceUnlocks(list) {
  for (const u of list) {
    raceUnlocks.push(u);
    audio.play('unlock');
    if (u.kind === 'power') toast(`<b>${u.icon} NEW SUPERPOWER!</b>${u.name} — equip it in Superpowers`, 4200);
    else toast(`<b>🏆 ${u.name}</b>${u.desc} · +${u.reward} coins`, 3600);
  }
  updateCoins();
}

// ---------- track select ----------
let selDiff = save.settings.difficulty;
function renderTracks() {
  const list = $('trackList');
  list.innerHTML = '';
  TRACKS.forEach((t, i) => {
    const unlocked = trackUnlocked(i);
    const best = save.best[t.id];
    const medal = best === 1 ? '🥇' : best === 2 ? '🥈' : best === 3 ? '🥉' : best ? `Best: ${ordinal(best)}` : '';
    const c = el('button', `track-card t-${t.id}${unlocked ? '' : ' locked'}`, `
      <div class="emoji">${t.emoji}</div>
      <div class="name">${t.name}</div>
      <div class="desc">${unlocked ? t.desc : '🔒 ' + t.unlockText}</div>
      <div class="best">${[medal, save.bestTime[t.id] ? fmtTime(save.bestTime[t.id]) : '', '🐉'.repeat(t.pop.dragons)].filter(Boolean).join(' · ')}</div>`);
    c.addEventListener('click', () => {
      if (!unlocked) { audio.play('error'); toast(`<b>🔒 Locked</b>${t.unlockText}`); return; }
      audio.play('click');
      startRace(i);
    });
    list.appendChild(c);
  });
  const seg = $('diffBtns');
  seg.innerHTML = '';
  for (const d of DIFFICULTIES) {
    const b = el('button', d.id === selDiff ? 'on' : '', `${d.name}${d.coinMul !== 1 ? ` <small>(x${d.coinMul} 🪙)</small>` : ''}`);
    b.addEventListener('click', () => { selDiff = d.id; save.settings.difficulty = d.id; persist(); audio.play('click'); renderTracks(); });
    seg.appendChild(b);
  }
}

// ---------- garage ----------
const garage = { tab: 'cars', previewVehicle: save.vehicle, previewWheel: save.wheel };
document.querySelectorAll('#garageTabs button').forEach(b => b.addEventListener('click', () => {
  audio.play('click');
  garage.tab = b.dataset.tab;
  garage.previewVehicle = save.vehicle; garage.previewWheel = save.wheel;
  document.querySelectorAll('#garageTabs button').forEach(x => x.classList.toggle('on', x === b));
  renderGarage();
}));

function statBars(v, upg) {
  const rows = [['Speed', 'speed', 'engine'], ['Accel', 'accel', 'engine'], ['Handling', 'handling', 'handling'], ['Armor', 'armor', 'armor']];
  return `<div class="stat-bars">${rows.map(([label, k, u]) => {
    const base = v.stats[k] / 10 * 100;
    const extra = upg ? (upg[u] || 0) * (k === 'accel' ? 0 : 3) : 0;
    return `<span>${label}</span><div class="stat-bar" style="display:flex"><div style="width:${base * 0.8}%"></div><div class="up" style="width:${extra * 0.8}%"></div></div>`;
  }).join('')}</div>`;
}

function buy(price, onOk) {
  if (save.coins < price) {
    audio.play('error');
    toast(`<b>Not enough coins!</b>You need ${(price - save.coins).toLocaleString()} more. Win races to earn more!`);
    return false;
  }
  save.coins -= price;
  onOk();
  persist();
  audio.play('buy');
  updateCoins();
  showroom.celebrate();
  return true;
}

function renderGarage() {
  const body = $('garageBody');
  body.innerHTML = '';
  if (garage.tab === 'cars') {
    const row = el('div', 'shop-row');
    for (const v of VEHICLES) {
      const owned = save.owned[v.id];
      const it = el('button', `shop-item${garage.previewVehicle === v.id ? ' sel' : ''}${save.vehicle === v.id ? ' equipped' : ''}`,
        `<div class="nm">${v.name}</div><div class="pr ${owned ? 'owned' : ''}">${save.vehicle === v.id ? '✅ DRIVING' : owned ? 'OWNED' : '🪙 ' + v.price.toLocaleString()}</div>`);
      it.addEventListener('click', () => { audio.play('click'); garage.previewVehicle = v.id; renderGarage(); });
      row.appendChild(it);
    }
    body.appendChild(row);
    const v = VEHICLES.find(x => x.id === garage.previewVehicle);
    const owned = save.owned[v.id];
    const d = el('div', 'shop-detail', `<div class="d-info"><div class="d-name">${v.name}</div><div class="d-desc">${v.desc}</div>${v.perk ? `<div class="d-perk">★ ${v.perk}</div>` : ''}${statBars(v, owned ? getUpgrades(v.id) : null)}</div>`);
    const btn = el('button', 'big-btn ' + (owned ? 'blue' : 'go'), save.vehicle === v.id ? '✅ DRIVING' : owned ? 'DRIVE IT' : `BUY 🪙 ${v.price.toLocaleString()}`);
    btn.disabled = save.vehicle === v.id;
    btn.addEventListener('click', () => {
      if (owned) { save.vehicle = v.id; persist(); audio.play('click'); renderGarage(); return; }
      buy(v.price, () => { save.owned[v.id] = true; save.vehicle = v.id; toast(`<b>🚗 You got the ${v.name}!</b>`); });
      renderGarage();
    });
    d.appendChild(btn);
    body.appendChild(d);
    showroom.setCar(v.id, save.wheel, getPaint(v.id));
  } else if (garage.tab === 'wheels') {
    const row = el('div', 'shop-row');
    for (const w of WHEELS) {
      const owned = save.ownedWheels[w.id];
      const it = el('button', `shop-item${garage.previewWheel === w.id ? ' sel' : ''}${save.wheel === w.id ? ' equipped' : ''}`,
        `<div class="nm">${w.name}</div><div class="pr ${owned ? 'owned' : ''}">${save.wheel === w.id ? '✅ ON' : owned ? 'OWNED' : '🪙 ' + w.price.toLocaleString()}</div>`);
      it.addEventListener('click', () => { audio.play('click'); garage.previewWheel = w.id; renderGarage(); });
      row.appendChild(it);
    }
    body.appendChild(row);
    const w = WHEELS.find(x => x.id === garage.previewWheel);
    const owned = save.ownedWheels[w.id];
    const d = el('div', 'shop-detail', `<div class="d-info"><div class="d-name">${w.name}</div><div class="d-desc">${w.desc}</div><div class="d-perk">★ ${w.bonus}</div><div class="d-desc">Wheels work on every car you own.</div></div>`);
    const btn = el('button', 'big-btn ' + (owned ? 'blue' : 'go'), save.wheel === w.id ? '✅ ON YOUR CAR' : owned ? 'PUT THEM ON' : `BUY 🪙 ${w.price.toLocaleString()}`);
    btn.disabled = save.wheel === w.id;
    btn.addEventListener('click', () => {
      if (owned) { save.wheel = w.id; persist(); audio.play('click'); renderGarage(); return; }
      buy(w.price, () => { save.ownedWheels[w.id] = true; save.wheel = w.id; toast(`<b>🛞 New wheels: ${w.name}!</b>`); });
      renderGarage();
    });
    d.appendChild(btn);
    body.appendChild(d);
    showroom.setCar(save.vehicle, w.id, getPaint(save.vehicle));
  } else if (garage.tab === 'upgrades') {
    const v = VEHICLES.find(x => x.id === save.vehicle);
    const upg = getUpgrades(v.id);
    body.appendChild(el('div', 'panel-sub', `Upgrading your <b>${v.name}</b>. Each car has its own upgrades.`));
    const grid = el('div', 'upg-grid');
    for (const u of UPGRADES) {
      const lvl = upg[u.id] || 0;
      const cost = upgradeCost(lvl);
      const box = el('div', 'upg', `<div class="ico">${u.icon}</div><div style="flex:1"><div class="title" style="font-family:Bungee">${u.name}</div><div class="sub" style="font-size:12px;color:var(--muted)">${u.desc}</div><div class="pips">${Array.from({ length: MAX_UPGRADE }, (_, i) => `<div class="pip ${i < lvl ? 'on' : ''}"></div>`).join('')}</div></div>`);
      const b = el('button', 'small-btn', lvl >= MAX_UPGRADE ? 'MAX' : `🪙 ${cost}`);
      b.disabled = lvl >= MAX_UPGRADE;
      b.addEventListener('click', () => { buy(cost, () => { upg[u.id] = lvl + 1; }); renderGarage(); });
      box.appendChild(b);
      grid.appendChild(box);
    }
    body.appendChild(grid);
    showroom.setCar(save.vehicle, save.wheel, getPaint(save.vehicle));
  } else if (garage.tab === 'paint') {
    body.appendChild(el('div', 'panel-sub', 'Paint is free! Pick a color for your car.'));
    const wrap = el('div', 'paints');
    const cur = getPaint(save.vehicle);
    for (const c of PAINTS) {
      const s = el('button', 'swatch' + (c === cur ? ' on' : ''));
      s.style.background = c;
      s.addEventListener('click', () => { save.paint[save.vehicle] = c; persist(); audio.play('click'); renderGarage(); });
      wrap.appendChild(s);
    }
    body.appendChild(wrap);
    showroom.setCar(save.vehicle, save.wheel, cur);
  }
}

// ---------- powers / trophies ----------
function renderPowers() {
  const list = $('powerList');
  list.innerHTML = '';
  for (const p of POWERS) {
    const unlocked = isPowerUnlocked(p);
    const eq = save.power === p.id;
    const prog = p.unlock ? Math.min(1, (save.stats[p.unlock.stat] || 0) / p.unlock.goal) : 1;
    const cur = p.unlock ? Math.floor(Math.min(save.stats[p.unlock.stat] || 0, p.unlock.goal)) : 0;
    const c = el('div', `card${unlocked ? '' : ' locked'}${eq ? ' equipped' : ''}`, `
      <div class="ico" style="background:${unlocked ? p.color + '55' : ''}">${p.icon}</div>
      <div class="info"><div class="title">${p.name}</div><div class="sub">${p.desc}</div>
      ${unlocked ? '' : `<div class="sub" style="color:#ffe27a">🔒 ${p.unlockText} (${cur}/${p.unlock.goal})</div><div class="prog"><div style="width:${prog * 100}%"></div></div>`}</div>`);
    if (unlocked) {
      const b = el('button', 'small-btn' + (eq ? ' blue' : ''), eq ? 'EQUIPPED' : 'EQUIP');
      b.disabled = eq;
      b.addEventListener('click', () => { save.power = p.id; persist(); audio.play('click'); renderPowers(); });
      c.appendChild(b);
    }
    list.appendChild(c);
  }
}

function renderTrophies() {
  const list = $('trophyList');
  list.innerHTML = '';
  for (const a of ACHIEVEMENTS) {
    const done = !!save.achievements[a.id];
    const v = Math.min(save.stats[a.stat] || 0, a.goal);
    const c = el('div', `card${done ? ' done' : ''}`, `
      <div class="ico">${done ? '🏆' : '🔒'}</div>
      <div class="info"><div class="title">${a.name}</div><div class="sub">${a.desc}</div>
      <div class="sub" style="color:#ffe27a">Reward: 🪙 ${a.reward}${done ? ' ✅' : ` · ${Math.floor(v)}/${a.goal}`}</div>
      ${done ? '' : `<div class="prog"><div style="width:${(v / a.goal) * 100}%"></div></div>`}</div>`);
    list.appendChild(c);
  }
}

// ---------- settings ----------
$('btnSettings').addEventListener('click', () => {
  audio.play('click');
  $('setSound').checked = save.settings.sound;
  $('setMusic').checked = save.settings.music;
  $('setQuality').checked = save.settings.quality === 'high';
  $('setAutoGas').checked = save.settings.autoGas;
  $('settings').classList.remove('hidden');
});
$('setSound').addEventListener('change', e => { save.settings.sound = e.target.checked; audio.setMuted(!e.target.checked); persist(); });
$('setMusic').addEventListener('change', e => { save.settings.music = e.target.checked; audio.setMusicEnabled(e.target.checked); persist(); });
$('setQuality').addEventListener('change', e => { save.settings.quality = e.target.checked ? 'high' : 'low'; applyQuality(); persist(); });
$('setAutoGas').addEventListener('change', e => { save.settings.autoGas = e.target.checked; input.autoGas = e.target.checked; persist(); });
$('btnCloseSettings').addEventListener('click', () => { audio.play('click'); $('settings').classList.add('hidden'); });
$('btnReset').addEventListener('click', () => {
  const b = $('btnReset');
  if (b.dataset.armed) { resetSave(); location.reload(); return; }
  b.dataset.armed = '1'; b.textContent = 'Tap again to really erase everything';
  setTimeout(() => { delete b.dataset.armed; b.textContent = 'Reset all progress'; }, 3000);
});
const fsBtn = $('btnFullscreen');
if (!document.fullscreenEnabled) fsBtn.classList.add('hidden');
fsBtn.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else { await document.documentElement.requestFullscreen(); try { await screen.orientation.lock('landscape'); } catch { /* ignore */ } }
  } catch { /* ignore */ }
});

// ---------- race ----------
function fmtTime(t) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

function startRace(trackIndex) {
  $('loading').style.display = 'flex';
  $('loading').style.opacity = '1';
  setTimeout(() => {
    try {
      if (race) { race.dispose(); race = null; }
      raceUnlocks.length = 0;
      const diff = DIFFICULTIES.find(d => d.id === selDiff) || DIFFICULTIES[1];
      race = new Race({
        trackIndex, difficulty: diff, camera, lowQuality: save.settings.quality !== 'high',
        player: { vehicleId: save.vehicle, wheelId: save.wheel, color: getPaint(save.vehicle), upgrades: getUpgrades(save.vehicle), power: isPowerUnlocked(POWERS.find(p => p.id === save.power)) ? save.power : 'megaboost' },
        callbacks: {
          pop, countdown: showCountdown, finish: onFinish,
          checkUnlocks: () => { const u = checkUnlocks(); if (u.length) announceUnlocks(u); },
          tint: (k) => { $('tint').className = k || ''; },
        },
      });
      lastRace = { trackIndex };
      paused = false;
      document.body.classList.add('racing');
      document.querySelectorAll('.screen').forEach(s => s.classList.remove('on'));
      document.querySelectorAll('.menu-only').forEach(s => s.classList.add('hidden'));
      $('hud').classList.remove('hidden');
      $('touch').classList.toggle('hidden', !isTouch);
      $('pause').classList.add('hidden');
      $('pops').innerHTML = '';
      $('countdown').innerHTML = '';
      $('tint').className = '';
      hudCache = {};
      buildMinimap();
      audio.setMusicIntensity(0);
      audio.startMusic(TRACKS[trackIndex].theme.music);
      audio.startEngine();
      camera.fov = 64; camera.updateProjectionMatrix();
      camera.clearViewOffset();
      input.clearEdges();
      resize();
      const pw = POWERS.find(p => p.id === race.player.power);
      $('superLabel').textContent = `${pw.icon} ${pw.name.toUpperCase()}`;
      $('tSuper').firstChild.textContent = pw.icon;
    } catch (err) {
      console.error(err);
      toast('<b>Oops!</b>Something went wrong loading the race.');
      race = null;
      show('title');
    }
    $('loading').style.opacity = '0';
    setTimeout(() => { $('loading').style.display = 'none'; }, 400);
  }, 60);
}

function exitRace() {
  document.body.classList.remove('racing');
  if (race) { race.dispose(); race = null; }
  paused = false;
  audio.stopEngine();
  audio.startMusic(4);
  $('hud').classList.add('hidden');
  $('touch').classList.add('hidden');
  $('pause').classList.add('hidden');
  $('tint').className = '';
  $('rotateHint').classList.add('hidden');
}

function pop(text, kind = 'white', dur = 1.0) {
  const box = $('pops');
  const p = el('div', 'pop ' + kind, text);
  p.style.animation = `popIn 0.35s cubic-bezier(.2,1.8,.4,1), popOut 0.3s ease-in ${dur}s forwards`;
  box.appendChild(p);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => p.remove(), (dur + 0.35) * 1000);
}

function showCountdown(n) {
  const c = $('countdown');
  c.className = n === 0 ? 'go' : '';
  c.innerHTML = `<span class="n">${n === 0 ? 'GO!' : n}</span>`;
}

function onFinish(res) {
  if (!race) return;
  const track = TRACKS[race.trackIndex];
  const diff = race.diff;
  const placeCoins = Math.round(PLACE_REWARD[res.place - 1] * diff.coinMul);
  const noHit = res.hitsTaken === 0 ? 100 : 0;
  const total = res.coins + placeCoins + noHit;
  save.coins += total;
  save.stats.races++;
  if (res.place === 1) {
    save.stats.wins++;
    if (track.id === 'volcano') save.stats.volcanoWins++;
    save.wonTracks[track.id] = true;
    save.stats.tracksWon = Object.keys(save.wonTracks).length;
  }
  if (!save.best[track.id] || res.place < save.best[track.id]) save.best[track.id] = res.place;
  if (!save.bestTime[track.id] || res.time < save.bestTime[track.id]) save.bestTime[track.id] = res.time;
  let trackUnlockMsg = null;
  const next = TRACKS[race.trackIndex + 1];
  if (res.place <= 3 && next && !save.unlockedTracks[next.id]) {
    save.unlockedTracks[next.id] = true;
    trackUnlockMsg = `${next.emoji} NEW TRACK: ${next.name}!`;
  }
  persist();
  const newly = checkUnlocks();
  if (newly.length) announceUnlocks(newly);

  $('resTitle').textContent = res.place === 1 ? '🏆 YOU WIN! 🏆' : res.place <= 3 ? `${ordinal(res.place)} PLACE! 🎉` : `${ordinal(res.place)} place`;
  const ol = $('resOrder');
  ol.innerHTML = '';
  res.order.forEach((r, i) => {
    const veh = VEHICLES.find(v => v.id === r.vehicle);
    const li = el('li', r.isPlayer ? 'me' : '', `<span class="pos">${ordinal(i + 1)}</span><span class="dot" style="background:${r.color}"></span><span style="flex:1">${r.isPlayer ? 'YOU' : r.name}</span><small style="opacity:.7">${veh?.name || ''}</small>`);
    ol.appendChild(li);
  });
  $('resCoins').innerHTML = `
    <div class="line"><span>🏁 ${ordinal(res.place)} place${diff.coinMul !== 1 ? ` (x${diff.coinMul})` : ''}</span><span>+${placeCoins}</span></div>
    <div class="line"><span>🪙 Coins & smashing</span><span>+${res.coins}</span></div>
    ${noHit ? `<div class="line"><span>🛡️ Never got hit!</span><span>+${noHit}</span></div>` : ''}
    <div class="line"><span>⏱️ Time</span><span>${fmtTime(res.time)}</span></div>
    <div class="line total"><span>TOTAL</span><span>+${total} 🪙</span></div>`;
  const un = $('resUnlocks');
  un.innerHTML = '';
  if (trackUnlockMsg) un.appendChild(el('div', 'unlock', trackUnlockMsg));
  for (const u of raceUnlocks) un.appendChild(el('div', 'unlock', u.kind === 'power' ? `${u.icon} NEW SUPERPOWER: <b>${u.name}</b>` : `🏆 ${u.name} (+${u.reward} 🪙)`));
  const cheapest = VEHICLES.filter(v => !save.owned[v.id]).sort((a, b) => a.price - b.price)[0];
  if (cheapest && save.coins >= cheapest.price) un.appendChild(el('div', 'unlock', `🚗 You can afford the <b>${cheapest.name}</b>! Visit the shop!`));

  const hasNext = next && save.unlockedTracks[next.id];
  $('btnNext').classList.toggle('hidden', !hasNext);
  exitRace();
  lastRace = { trackIndex: TRACKS.indexOf(track) };
  updateCoins();
  document.querySelectorAll('.menu-only').forEach(s => s.classList.remove('hidden'));
  currentScreen = 'results';
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('on', s.id === 'scr-results'));
  showroom.setCar(save.vehicle, save.wheel, getPaint(save.vehicle));
  showroom.layout('results');
  if (res.place <= 3) showroom.celebrate();
}

$('btnNext').addEventListener('click', () => { audio.play('click'); startRace(Math.min(TRACKS.length - 1, lastRace.trackIndex + 1)); });
$('btnRetry').addEventListener('click', () => { audio.play('click'); startRace(lastRace.trackIndex); });
$('btnResGarage').addEventListener('click', () => { audio.play('click'); show('garage'); });
$('btnResMenu').addEventListener('click', () => { audio.play('click'); show('title'); });

function setPaused(v) {
  if (!race || race.done) return;
  paused = v;
  $('pause').classList.toggle('hidden', !v);
  if (v) audio.stopEngine(); else audio.startEngine();
}
$('btnPause').addEventListener('click', () => { audio.play('click'); setPaused(true); });
$('btnResume').addEventListener('click', () => { audio.play('click'); setPaused(false); });
$('btnRestart').addEventListener('click', () => { audio.play('click'); const i = race.trackIndex; exitRace(); startRace(i); });
$('btnQuit').addEventListener('click', () => { audio.play('click'); exitRace(); show('title'); });
document.addEventListener('visibilitychange', () => { if (document.hidden && race && !race.done) setPaused(true); });

input.bindTouch($('touch'));

// ---------- HUD ----------
let hudCache = {};
function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
function updateHud() {
  const h = race.hud();
  if (hudCache.place !== h.place) {
    const pl = $('hudPlace').parentElement;
    pl.className = 'place p' + h.place;
    void pl.offsetWidth;
    pl.classList.add('bump');
    hudCache.place = h.place;
    $('hudPlace').textContent = h.place;
    $('hudPlaceSuf').textContent = ordinal(h.place).replace(/\d+/, '');
  }
  setText('hudTotal', h.total);
  setText('hudLap', h.lap);
  setText('hudLaps', h.laps);
  setText('hudTime', fmtTime(h.time));
  setText('hudCoins', h.coins);
  setText('hudSpeed', h.speed);
  const sp = $('hudSpeed').parentElement;
  sp.classList.toggle('fast', h.speed > 280);
  const icon = h.rolling ? Object.values(ITEMS)[Math.floor(performance.now() / 80) % 6].icon : h.item ? ITEMS[h.item].icon : h.triple ? '🚀' : '';
  setText('itemIcon', icon);
  const slot = $('itemSlot');
  const slotCls = 'item-slot' + (h.rolling ? ' rolling' : h.item ? ' has' : '');
  if (hudCache.slot !== slotCls) { slot.className = slotCls; hudCache.slot = slotCls; $('tItem').classList.toggle('has', !!h.item); }
  const meterW = h.superActive ? Math.max(0, h.superLeft / 7) * 100 : h.meter;
  const mw = Math.round(meterW) + '%';
  if (hudCache.meter !== mw) { $('superFill').style.width = mw; hudCache.meter = mw; }
  const ready = h.meter >= 100 && !h.superActive;
  if (hudCache.ready !== ready) {
    hudCache.ready = ready;
    $('superFill').parentElement.parentElement.classList.toggle('ready', ready);
    $('tSuper').classList.toggle('ready', ready);
    if (ready && !isTouch) pop('Press Q for SUPERPOWER!', 'small', 1.5);
  }
  const dm = $('driftMeter');
  const dcls = h.driftLevel >= 0 ? `on l${h.driftLevel}` : '';
  if (hudCache.drift !== dcls) {
    hudCache.drift = dcls;
    dm.className = dcls;
    dm.textContent = ['DRIFT…', '🔵 BOOST READY', '🟠 SUPER BOOST', '🟣 ULTRA BOOST!'][Math.max(0, h.driftLevel)];
  }
  drawMinimap();
}

// ---------- minimap ----------
let mini = null;
function buildMinimap() {
  const tr = race.track;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of tr.pos) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
  const size = 300, pad = 22;
  const s = (size - pad * 2) / Math.max(maxX - minX, maxZ - minZ);
  const ox = pad + ((size - pad * 2) - (maxX - minX) * s) / 2, oz = pad + ((size - pad * 2) - (maxZ - minZ) * s) / 2;
  // top-down view: +x to the right, +z down
  const map = (x, z) => [ox + (x - minX) * s, oz + (z - minZ) * s];
  const bg = document.createElement('canvas');
  bg.width = bg.height = size;
  const g = bg.getContext('2d');
  g.lineJoin = g.lineCap = 'round';
  const path = () => { g.beginPath(); tr.pos.forEach((p, i) => { const [x, y] = map(p.x, p.z); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); };
  path(); g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 22; g.stroke();
  path(); g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 14; g.stroke();
  path(); g.strokeStyle = '#3d3f46'; g.lineWidth = 9; g.stroke();
  const [sx, sy] = map(tr.pos[0].x, tr.pos[0].z);
  g.fillStyle = '#fff'; g.fillRect(sx - 6, sy - 6, 12, 12);
  g.fillStyle = '#000'; g.fillRect(sx - 6, sy - 6, 6, 6); g.fillRect(sx, sy, 6, 6);
  mini = { bg, map, ctx: $('minimap').getContext('2d') };
}
function drawMinimap() {
  if (!mini) return;
  const g = mini.ctx;
  g.clearRect(0, 0, 300, 300);
  g.drawImage(mini.bg, 0, 0);
  for (const d of race.dragons) {
    const [x, y] = mini.map(d.mesh.position.x, d.mesh.position.z);
    g.font = '26px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('🐉', x, y);
  }
  for (const r of race.racers) {
    if (r.isPlayer) continue;
    const [x, y] = mini.map(r.x, r.z);
    g.beginPath(); g.arc(x, y, 8, 0, 7); g.fillStyle = r.color; g.fill(); g.lineWidth = 3; g.strokeStyle = '#000'; g.stroke();
  }
  const p = race.player;
  const [x, y] = mini.map(p.x, p.z);
  g.save(); g.translate(x, y); g.rotate(-p.heading + Math.PI);
  g.beginPath(); g.moveTo(0, -14); g.lineTo(10, 10); g.lineTo(-10, 10); g.closePath();
  g.fillStyle = '#fff27a'; g.fill(); g.lineWidth = 4; g.strokeStyle = '#000'; g.stroke();
  g.restore();
}

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  try {
    if (race) {
      const inp = input.poll();
      if (inp.pause && !race.done) setPaused(!paused);
      if (!paused) race.update(dt, inp);
      if (race) {
        renderer.render(race.scene, camera);
        updateHud();
      }
    } else {
      input.poll();
      showroom.update(dt);
      renderer.render(showroom.scene, camera);
    }
  } catch (err) {
    console.error(err);
  }
}

// boot
resize();
show('title');
requestAnimationFrame(frame);
setTimeout(() => { $('loading').style.opacity = '0'; setTimeout(() => { $('loading').style.display = 'none'; }, 400); }, 150);
const first = checkUnlocks();
if (first.length) announceUnlocks(first);

// debug hooks for automated testing
window.__dd = { get race() { return race; }, save, startRace, show, input };
