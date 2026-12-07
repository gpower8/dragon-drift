import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TRACKS, VEHICLES, WHEELS, AI_NAMES, POWERS } from './data.js';
import { Track, buildTrackMeshes, buildHorizon, rng, HALF_W, WALL_D } from './track.js';
import { FX } from './fx.js';
import { Racer } from './racer.js';
import {
  Coin, ItemBox, Barrel, SpikeStrip, Saw, Crab, Plant, Chomper, Ramp, BoostPad, Rocket, Mine, Dragon,
} from './entities.js';
import { buildScenery, buildStartArch } from './models.js';
import { audio } from './audio.js';
import { save } from './save.js';

const _v = new THREE.Vector3();
const _look = new THREE.Vector3();

function d2(a, b) { return (a.x - b.x) ** 2 + (a.z - b.z) ** 2; }

export class Race {
  constructor(opts) {
    this.opts = opts;
    this.trackIndex = opts.trackIndex;
    this.def = TRACKS[opts.trackIndex];
    this.theme = this.def.theme;
    this.diff = opts.difficulty;
    this.laps = opts.laps || 3;
    this.cb = opts.callbacks;
    this.camera = opts.camera;
    this.low = opts.lowQuality;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this.theme.sky);
    this.scene.fog = new THREE.Fog(this.theme.fog, 140, 560);
    this.track = new Track(this.def);
    this.fx = new FX(this.scene, this.low);
    this.fx.camera = this.camera;

    this.time = 0;          // race clock (starts at GO)
    this.clock = 0;         // total time incl. countdown
    this.countdown = 3.6;
    this.started = false;
    this.done = false;
    this.coins = 0;
    this.hitsTaken = 0;
    this.slow = 1;
    this.finishOrder = 0;
    this.unlockTimer = 1;
    this.lastLapShown = 0;
    this.lastPlace = 6;
    this.rocketStart = false;
    this.gasHeldAt = -1;

    this.coinsArr = []; this.items = []; this.barrels = []; this.spikes = []; this.saws = [];
    this.crabs = []; this.plants = []; this.chompers = []; this.ramps = []; this.pads = [];
    this.dragons = []; this.projectiles = [];

    this.buildWorld();
    this.populate();
    this.spawnRacers();
    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this.introCam(0, true);
  }

  // ---------- world ----------
  buildWorld() {
    const th = this.theme, scene = this.scene, tr = this.track;
    const night = !!th.night;
    this.hemi = new THREE.HemisphereLight(th.hemiTop, th.hemiBottom, night ? 2.1 : 1.9);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(th.sun, night ? 1.8 : 2.4);
    this.sun.position.set(60, 120, 40);
    if (!this.low) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(2048, 2048);
      const c = this.sun.shadow.camera;
      c.left = -70; c.right = 70; c.top = 70; c.bottom = -70; c.near = 10; c.far = 300;
      this.sun.shadow.bias = -0.0008;
    }
    scene.add(this.sun, this.sun.target);

    this.trackMesh = buildTrackMeshes(tr, th);
    scene.add(this.trackMesh);
    scene.add(buildHorizon(tr, th));

    const arch = buildStartArch(WALL_D * 2 + 2);
    arch.position.copy(tr.pos[0]);
    arch.rotation.y = tr.heading[0];
    scene.add(arch);

    // scenery, merged into a few big meshes for speed
    const r = rng(this.def.id.length * 131 + 7);
    const holder = new THREE.Group();
    const count = this.low ? 70 : 130;
    let placed = 0, tries = 0;
    while (placed < count && tries < count * 20) {
      tries++;
      const a = r() * Math.PI * 2, dist = r() * (tr.radius + 170);
      const x = tr.center.x + Math.cos(a) * dist, z = tr.center.z + Math.sin(a) * dist;
      const dc = tr.distToCenter(x, z);
      if (dc < WALL_D + 7) continue;
      const type = th.scenery[(r() * th.scenery.length) | 0];
      if ((type === 'mesa') && dc < WALL_D + 30) continue;
      const g = buildScenery(type);
      g.position.set(x, 0, z);
      g.rotation.y = r() * 6.28;
      holder.add(g);
      placed++;
    }
    if (night) {
      // giant volcano in the distance
      const vg = new THREE.Group();
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(25, 110, 110, 10, 1, true), new THREE.MeshLambertMaterial({ color: 0x3a2228, flatShading: true }));
      cone.position.y = 55;
      const lava = new THREE.Mesh(new THREE.CircleGeometry(25, 10), new THREE.MeshBasicMaterial({ color: 0xff5a00 }));
      lava.rotation.x = -Math.PI / 2; lava.position.y = 105;
      vg.add(cone, lava);
      vg.position.set(tr.center.x + tr.radius + 160, 0, tr.center.z - 60);
      scene.add(vg);
      this.volcanoTop = new THREE.Vector3(vg.position.x, 108, vg.position.z);
    }
    this.mergeStatic(holder);
  }

  mergeStatic(holder) {
    holder.updateMatrixWorld(true);
    const buckets = new Map();
    const loose = [];
    holder.traverse(o => {
      if (!o.isMesh) return;
      if (Array.isArray(o.material) || o.isInstancedMesh || o.isSkinnedMesh) { loose.push(o); return; }
      let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      g.morphAttributes = {};
      const key = o.material.uuid;
      if (!buckets.has(key)) buckets.set(key, { mat: o.material, geos: [], shadow: o.castShadow });
      buckets.get(key).geos.push(g);
    });
    for (const { mat, geos, shadow } of buckets.values()) {
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = shadow && !this.low;
      m.receiveShadow = true;
      this.scene.add(m);
    }
    for (const o of loose) {
      const m = o.clone();
      o.getWorldPosition(m.position); o.getWorldQuaternion(m.quaternion); o.getWorldScale(m.scale);
      this.scene.add(m);
    }
  }

  populate() {
    const tr = this.track, pop = this.def.pop, n = tr.n;
    const r = rng(this.def.id.length * 977 + 3);
    const SLOT = 15; // samples (30 units)
    const slots = [];
    for (let s = SLOT * 3; s < n - SLOT * 2; s += SLOT) slots.push(s);
    // shuffle
    for (let i = slots.length - 1; i > 0; i--) { const j = (r() * (i + 1)) | 0; [slots[i], slots[j]] = [slots[j], slots[i]]; }
    const straightness = s => { let m = 0; for (let k = -6; k <= 12; k++) m = Math.max(m, Math.abs(tr.curv[tr.wrap(s + k)])); return m; };
    const take = (wantStraight) => {
      if (!slots.length) return -1;
      if (wantStraight) {
        let bi = -1, bv = Infinity;
        for (let i = 0; i < slots.length; i++) { const v = straightness(slots[i]); if (v < bv) { bv = v; bi = i; } }
        return slots.splice(bi, 1)[0];
      }
      return slots.pop();
    };
    // item rows at fixed fractions so they are spread out
    for (let i = 0; i < pop.items; i++) {
      const target = Math.round(((i + 0.5) / pop.items) * n * 0.9 + n * 0.05);
      let bi = 0, bd = Infinity;
      slots.forEach((s, k) => { const d = Math.abs(s - target); if (d < bd) { bd = d; bi = k; } });
      const s = slots.splice(bi, 1)[0];
      if (s === undefined) break;
      for (const lat of [-6.6, -2.2, 2.2, 6.6]) this.items.push(new ItemBox(this, s, lat));
    }
    for (let i = 0; i < pop.ramps; i++) { const s = take(true); if (s < 0) break; this.ramps.push(new Ramp(this, s, (r() - 0.5) * 6)); }
    for (let i = 0; i < pop.pads; i++) { const s = take(true); if (s < 0) break; this.pads.push(new BoostPad(this, s, (r() * 2 - 1) * 4.5)); }
    for (let i = 0; i < pop.crabs; i++) { const s = take(false); if (s < 0) break; this.crabs.push(new Crab(this, s)); }
    for (let i = 0; i < pop.spikes; i++) {
      const s = take(false); if (s < 0) break;
      const side = r() < 0.5 ? -1 : 1;
      // usually one side of the road, sometimes the middle (go around either side)
      // narrow strips: there is always lots of room to go around
      if (r() < 0.3) this.spikes.push(new SpikeStrip(this, s, 0, 4));
      else this.spikes.push(new SpikeStrip(this, s, side * 5.5, 4.5));
    }
    for (let i = 0; i < pop.saws; i++) { const s = take(false); if (s < 0) break; this.saws.push(new Saw(this, s)); }
    for (let i = 0; i < pop.barrels; i++) {
      const s = take(false); if (s < 0) break;
      const lat = (r() * 2 - 1) * (HALF_W - 2);
      const k = 1 + ((r() * 2) | 0);
      for (let j = 0; j < k; j++) {
        tr.pointAt(s + j, lat + (r() - 0.5) * 3, _v);
        this.barrels.push(new Barrel(this, _v.x, _v.z));
      }
      // one on the shoulder too
      tr.pointAt(s + 3, (r() < 0.5 ? -1 : 1) * (HALF_W + 3), _v);
      this.barrels.push(new Barrel(this, _v.x, _v.z));
    }
    for (let i = 0; i < pop.coins; i++) {
      const s = take(false); if (s < 0) break;
      const lat = (r() * 2 - 1) * (HALF_W - 2.5), wave = r() < 0.5;
      for (let j = 0; j < 6; j++) this.coinsArr.push(new Coin(this, s + j * 1.5, wave ? lat * Math.cos(j * 0.6) : lat));
    }
    // chompers sit at the edges (no slot)
    for (let i = 0; i < pop.chompers; i++) {
      const s = SLOT * 3 + ((r() * (n - SLOT * 5)) | 0);
      this.chompers.push(new Chomper(this, s, r() < 0.5 ? -1 : 1));
    }
    // plants: mostly shoulders, some on the road edges
    const types = this.theme.plants.map(t => (t === 'chomperOnly' ? 'mushroom' : t));
    for (let i = 0; i < (this.low ? Math.round(pop.plants * 0.7) : pop.plants); i++) {
      const s = SLOT * 2 + ((r() * (n - SLOT * 3)) | 0);
      const side = r() < 0.5 ? -1 : 1;
      const onRoad = r() < 0.3;
      const lat = side * (onRoad ? HALF_W - 0.8 - r() * 2.5 : HALF_W + 2 + r() * (WALL_D - HALF_W - 3.5));
      tr.pointAt(s, lat, _v);
      this.plants.push(new Plant(this, _v.x, _v.z, types[(r() * types.length) | 0]));
    }
    for (let i = 0; i < pop.dragons; i++) {
      const s = Math.round(((i + 0.35) / pop.dragons) * n);
      this.dragons.push(new Dragon(this, s, r() < 0.5 ? -1 : 1));
    }
    // hazard list the AI uses to dodge
    this.hazards = [];
    let hid = 0;
    for (const sp of this.spikes) this.hazards.push({ id: hid++, kind: 'spike', idx: sp.idx, lo: sp.lat - sp.w / 2 - 1.6, hi: sp.lat + sp.w / 2 + 1.6 });
    for (const b of this.barrels) {
      const pr = tr.project(b.x, b.z, -1);
      if (Math.abs(pr.lateral) < HALF_W + 1) this.hazards.push({ id: hid++, kind: 'barrel', idx: pr.idx, lat: pr.lateral, ref: b });
    }
    for (const c of this.crabs) this.hazards.push({ id: hid++, kind: 'crab', idx: c.idx, ref: c });
  }

  spawnRacers() {
    const p = this.opts.player;
    const tr = this.track;
    this.racers = [];
    const ais = [...AI_NAMES].sort(() => Math.random() - 0.5).slice(0, 5);
    const diffUp = { easy: 0, normal: 1, hard: 3 }[this.diff.id];
    const base = 50 + this.trackIndex * 1.8;
    ais.forEach((a, i) => {
      const veh = VEHICLES[(Math.random() * VEHICLES.length) | 0];
      const wh = WHEELS[(Math.random() * WHEELS.length) | 0];
      const racer = new Racer(this, {
        name: a.name, color: a.color, vehicleId: veh.id, wheelId: wh.id,
        upgrades: { engine: diffUp, turbo: diffUp, handling: diffUp, armor: diffUp },
        skill: 0.93 + Math.random() * 0.1 + (i === 0 ? 0.03 : 0),
      });
      racer.stats.maxSpeed = base;
      racer.stats.turn = Math.max(racer.stats.turn, 2.4);
      this.racers.push(racer);
    });
    this.player = new Racer(this, {
      name: 'YOU', isPlayer: true, vehicleId: p.vehicleId, wheelId: p.wheelId, color: p.color, upgrades: p.upgrades, power: p.power,
    });
    this.racers.push(this.player);
    // grid: 3 rows of 2, player at the back
    this.racers.forEach((r, i) => {
      const row = Math.floor(i / 2), col = i % 2;
      const idx = tr.wrap(-4 - row * 5);
      tr.pointAt(idx, col ? 3.6 : -3.6, _v);
      r.place3(_v.x, _v.z, tr.heading[idx]);
    });
  }

  // ---------- helpers used by entities/racers ----------
  pop(text, kind = 'white', dur = 1.0) { this.cb.pop?.(text, kind, dur); }
  stat(name, v) {
    if (name === 'topSpeed') { save.stats.topSpeed = Math.max(save.stats.topSpeed || 0, v); return; }
    save.stats[name] = (save.stats[name] || 0) + v;
  }
  addCoins(n, msg) {
    const v = Math.round(n * this.player.stats.coinMul);
    this.coins += v;
    if (msg) this.pop(msg, 'gold', 0.9);
  }
  collectCoin(x, z) {
    this.addCoins(1, null);
    this.stat('trackCoins', 1);
    this.player.addMeter(1.5);
    audio.play('coin', { pitch: 0.95 + Math.random() * 0.15 });
    this.fx.sparkle(x, 1.2, z, 0xffd400, 6, 4);
  }
  nearCamera(r) { return d2(r, this.camera.position) < 110 * 110; }
  nearestRacerDist(me) {
    let best = Infinity;
    for (const r of this.racers) if (r !== me) best = Math.min(best, Math.sqrt(d2(r, me)));
    return best;
  }

  // explosion with knockback
  blast(x, z, radius, owner, size = 1, byPlayer = false) {
    const fx = this.fx;
    fx.explosion(x, 0.5, z, size);
    const p = this.player;
    const dist = Math.sqrt((p.x - x) ** 2 + (p.z - z) ** 2);
    if (dist < 140) {
      audio.play(size >= 1 ? 'explosion' : 'smallBoom', { volume: Math.max(0.15, 1 - dist / 140) });
      fx.addShake(Math.max(0, 0.9 - dist / 60) * size);
    }
    for (const r of this.racers) {
      if (r.flying && r.y > 4) continue;
      if ((r.x - x) ** 2 + (r.z - z) ** 2 < (radius + 1.2 * r.scale) ** 2) {
        r.hit('launch', owner && owner !== r ? owner : null);
      }
    }
    const R2 = (radius + 1) ** 2;
    for (const b of this.barrels) if (b.alive && (b.x - x) ** 2 + (b.z - z) ** 2 < R2 + 4) b.explode(byPlayer);
    for (const c of this.crabs) if (c.alive && (c.x - x) ** 2 + (c.z - z) ** 2 < R2) c.smash(byPlayer);
    for (const pl of this.plants) if (pl.alive && (pl.x - x) ** 2 + (pl.z - z) ** 2 < R2) pl.smash(null, byPlayer);
  }

  standings() {
    return [...this.racers].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
  }

  rollItem(r) {
    const frac = (r.place - 1) / Math.max(1, this.racers.length - 1);
    const table = frac < 0.2
      ? { mine: 32, shield: 25, nitro: 20, rocket: 18, shockwave: 5 }
      : frac < 0.6
        ? { rocket: 30, mine: 15, nitro: 22, shield: 13, shockwave: 13, triple: 7 }
        : { rocket: 25, triple: 22, nitro: 25, shockwave: 15, shield: 10, mine: 3 };
    // bots never get rockets
    if (!r.isPlayer) { delete table.rocket; delete table.triple; }
    let total = 0; for (const k in table) total += table[k];
    let x = Math.random() * total;
    for (const k in table) { x -= table[k]; if (x <= 0) return k; }
    return 'nitro';
  }

  useItem(r, it) {
    const isP = r.isPlayer;
    if (it === 'rocket') this.fireRocket(r, 1);
    else if (it === 'triple') { r.tripleLeft = 3; r.tripleTimer = 0; }
    else if (it === 'mine') { this.projectiles.push(new Mine(this, r)); if (isP) audio.play('mine'); }
    else if (it === 'nitro') { r.boost(2.2, 2); if (isP) { audio.play('boost2'); this.pop('NITRO!', 'blue'); } }
    else if (it === 'shield') { r.shieldTime = 8; if (isP) audio.play('shield'); }
    else if (it === 'shockwave') {
      this.fx.flash(r.x, 1, r.z, 9, 0x9af0ff);
      this.fx.explosion(r.x, 0.5, r.z, 0.8, 'blue');
      if (isP || this.nearCamera(r)) audio.play('shockwave', { volume: isP ? 1 : 0.5 });
      if (isP) this.fx.addShake(0.5);
      this.sweep(r, 22, true);
    }
  }

  // knock away everything around a racer
  sweep(r, radius, launchRacers) {
    const R2 = radius * radius;
    if (launchRacers) for (const o of this.racers) if (o !== r && d2(o, r) < R2) o.hit('launch', r);
    for (const c of this.crabs) if (c.alive && d2(c, r) < R2) c.smash(r.isPlayer);
    for (const pl of this.plants) if (pl.alive && d2(pl, r) < R2) pl.smash(null, r.isPlayer);
    for (const b of this.barrels) if (b.alive && d2(b, r) < R2) b.explode(r.isPlayer);
    for (const ch of this.chompers) if (ch.alive && d2(ch, r) < R2) {
      ch.alive = false; ch.timer = 20; ch.mesh.visible = false;
      this.fx.burst(ch.x, 2, ch.z, [0x3fae3a, 0xff4f7a], 20, 10, 0.5);
      if (r.isPlayer) this.stat('plants', 1);
    }
  }

  fireRocket(r, k) {
    const st = this.standings();
    const i = st.indexOf(r);
    const target = i - k >= 0 ? st[i - k] : (i > 0 ? st[0] : null);
    this.projectiles.push(new Rocket(this, r, target === r ? null : target, r.tripleLeft > 0 || k > 1 ? k : 0));
    if (r.isPlayer || this.nearCamera(r)) audio.play('rocket', { volume: r.isPlayer ? 1 : 0.5 });
  }

  // ---------- superpowers ----------
  activateSuper(r, id) {
    const pw = POWERS.find(p => p.id === id);
    this.pop(`${pw.icon} ${pw.name.toUpperCase()}!`, 'super', 1.6);
    audio.play('super');
    this.fx.flash(r.x, 1, r.z, 6, parseInt(pw.color.slice(1), 16));
    this.fx.addShake(0.4);
    r.superId = id;
    r.endDrift(true);
    if (id === 'megaboost') { r.superTime = 4; r.boost(4, 3); audio.play('boost3'); }
    else if (id === 'giant') { r.superTime = 7; audio.play('giant'); }
    else if (id === 'tornado') { r.superTime = 6; r.attachTornado(); audio.play('tornado'); }
    else if (id === 'freeze') { r.superTime = 6; audio.play('freeze'); this.cb.tint?.('freeze'); }
    else if (id === 'hyper') { r.superTime = 5; r.boost(5, 3); }
    else if (id === 'wings') { r.superTime = 6.5; r.attachWings(); audio.play('wings'); }
    else if (id === 'lightning') {
      r.superTime = 0.8;
      audio.play('lightning');
      for (const o of this.racers) {
        if (o === r || o.finished || o.progress <= r.progress) continue;
        this.fx.bolt(o.x, o.z);
        o.graceTime = 0; o.shieldTime = 0;
        o.hit('launch', r);
      }
      let stunned = 0;
      for (const d of this.dragons) {
        if (d2(d.mesh.position, r) < 260 * 260 && d.stunNow()) stunned++;
      }
      if (stunned) {
        this.stat('dragonsStunned', stunned);
        this.addCoins(20 * stunned, `🐉 DRAGON ZAPPED! +${20 * stunned}`);
      }
      this.fx.addShake(0.8);
    }
  }

  endSuper(r) {
    if (r.superId === 'tornado') r.detachTornado();
    if (r.superId === 'wings') { r.detachWings(); r.air = true; r.vy = 0; }
    if (r.superId === 'freeze') this.cb.tint?.(null);
    r.superId = null;
    r.superTime = 0;
    r.graceTime = Math.max(r.graceTime, 1);
  }

  // ---------- main loop ----------
  update(dt, input) {
    this.clock += dt;
    const p = this.player;
    if (!this.started) {
      const before = this.countdown;
      this.countdown -= dt;
      const steps = [3, 2, 1];
      for (const s of steps) if (before > s - 0.4 + 0.4 && this.countdown <= s - 0.4 + 0.4) { this.cb.countdown?.(s); audio.play('countdown'); }
      // rocket start: gas pressed during the last second
      if (input.throttle > 0 && this.gasHeldAt < 0) this.gasHeldAt = this.countdown;
      if (input.throttle === 0) this.gasHeldAt = -1;
      if (this.countdown <= 0) {
        this.started = true;
        this.cb.countdown?.(0);
        audio.play('go');
        if (input.throttle > 0 && this.gasHeldAt <= 1.4) { p.boost(1.3, 2); this.pop('ROCKET START!', 'orange'); audio.play('boost2'); }
      }
      this.introCam(dt);
    } else if (!this.done) this.time += dt;

    // player controls
    let pin = input;
    if (p.autopilot || p.finished) pin = p.aiInput(dt);
    else {
      if (input.item) p.useItem();
      if (input.super) p.activateSuper();
      if (input.driftPressed && p.air) p.tryTrick();
    }
    const slowOthers = p.superId === 'freeze' ? 0.25 : 1;
    this.slow = slowOthers;

    // physics
    for (const r of this.racers) {
      if (r === p) { r.update(dt, pin); continue; }
      const rubber = THREE.MathUtils.clamp((p.progress - r.progress) / 420, -0.14, 0.12) + (this.diff.id === 'easy' && r.progress > p.progress ? -0.05 : 0);
      r.speedMul = this.diff.ai * r.skill * (1 + rubber);
      const inp = r.started === false ? { throttle: 0, brake: 0, steer: 0 } : r.aiInput(dt * slowOthers);
      r.update(dt * slowOthers, inp);
      r.aiVisuals();
    }
    this.collideRacers();
    this.superEffects(dt);

    // entities
    const t = this.clock;
    const es = dt * slowOthers;
    for (const c of this.coinsArr) c.update(dt, t);
    for (const b of this.items) b.update(dt, t);
    for (const b of this.barrels) b.update(dt);
    for (const s of this.spikes) s.update(dt);
    for (const s of this.saws) s.update(es);
    for (const c of this.crabs) c.update(es);
    for (const pl of this.plants) pl.update(dt);
    for (const c of this.chompers) c.update(es);
    for (const r of this.ramps) r.update(dt);
    for (const b of this.pads) b.update(dt);
    for (const d of this.dragons) d.update(es);
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.update(pr.owner === p ? dt : es);
      if (!pr.alive) this.projectiles.splice(i, 1);
    }
    if (this.volcanoTop && Math.random() < dt * 20) {
      const v = this.volcanoTop;
      this.fx.glow.spawn(v.x + (Math.random() - 0.5) * 20, v.y, v.z + (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 8, 20 + Math.random() * 20, (Math.random() - 0.5) * 8, 2, 3, Math.random() < 0.5 ? 0xff5a00 : 0xffcc33, { gravity: 15, ground: false });
    }

    // standings + laps
    const st = this.standings();
    st.forEach((r, i) => { r.place = i + 1; });
    for (const r of this.racers) {
      if (!r.finished && this.started && r.laps >= this.laps) {
        r.finished = true;
        r.finishTime = this.time;
        if (r === p) this.playerFinished();
      }
    }
    if (this.started && !p.finished) {
      const lap = Math.max(1, p.laps + 1);
      if (lap > this.lastLapShown) {
        if (this.lastLapShown > 0) {
          if (lap === this.laps) { this.pop('FINAL LAP!', 'super', 1.5); audio.play('finalLap'); audio.setMusicIntensity(1); }
          else { this.pop(`LAP ${lap}`, 'white'); audio.play('lap'); }
        }
        this.lastLapShown = lap;
      }
      if (p.place < this.lastPlace && this.clock > 5) audio.play('pass', { volume: 0.6 });
      this.lastPlace = p.place;
      this.stat('topSpeed', Math.round(p.speed * 4.6));
    }

    this.unlockTimer -= dt;
    if (this.unlockTimer <= 0) { this.unlockTimer = 0.7; this.cb.checkUnlocks?.(); }

    this.fx.update(dt);
    this.updateCamera(dt);
    // sun follows player for shadows
    this.sun.position.set(p.x + 50, 110, p.z + 30);
    this.sun.target.position.set(p.x, 0, p.z);

    audio.setEngine(Math.max(0, p.speed) / 52, p.boostTime > 0, p.drifting);
  }

  collideRacers() {
    const rs = this.racers;
    for (let i = 0; i < rs.length; i++) {
      for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i], b = rs[j];
        if (Math.abs(a.y - b.y) > 2.5 * Math.max(a.scale, b.scale)) continue;
        const rad = 1.25 * a.scale + 1.25 * b.scale;
        const dx = b.x - a.x, dz = b.z - a.z;
        const dd = dx * dx + dz * dz;
        if (dd > rad * rad || dd < 1e-6) continue;
        const d = Math.sqrt(dd), nx = dx / d, nz = dz / d, push = (rad - d) / 2;
        a.x -= nx * push; a.z -= nz * push; b.x += nx * push; b.z += nz * push;
        const bully = (x) => x.superId === 'giant' || x.superId === 'hyper';
        if (bully(a) && !bully(b)) { b.hit('launch', a); continue; }
        if (bully(b) && !bully(a)) { a.hit('launch', b); continue; }
        if (a.stats.spikeBump && !b.stats.spikeBump && b.hit('spin', a)) continue;
        if (b.stats.spikeBump && !a.stats.spikeBump && a.hit('spin', b)) continue;
        const sa = a.speed, sb = b.speed;
        a.speed = sa * 0.92 + sb * 0.05; b.speed = sb * 0.92 + sa * 0.05;
        if ((a.isPlayer || b.isPlayer) && Math.abs(sa - sb) > 8) { audio.play('wall', { volume: 0.5 }); this.fx.sparkle(a.x + nx * 1.2, 0.8, a.z + nz * 1.2, 0xffd27a, 8, 6); }
      }
    }
  }

  superEffects(dt) {
    const p = this.player;
    if (!p.superId) return;
    if (p.superId === 'tornado') {
      this.sweep(p, 14, true);
      for (let i = 0; i < 3; i++) {
        const a = Math.random() * 6.28, rr = 3 + Math.random() * 9;
        this.fx.solid.spawn(p.x + Math.cos(a) * rr, Math.random() * 10, p.z + Math.sin(a) * rr, -Math.sin(a) * 18, 6, Math.cos(a) * 18, 0.6, 0.5, 0xc8c8c8, { ground: false });
      }
    }
    if (p.superId === 'giant') {
      this.sweep(p, 5.5, false);
      if (Math.random() < dt * 4) this.fx.addShake(0.1);
    }
    if (p.superId === 'hyper') this.sweep(p, 3.5, false);
  }

  playerFinished() {
    const p = this.player;
    p.autopilot = true;
    p.endDrift(false);
    if (p.superId) this.endSuper(p);
    this.done = true;
    const place = p.place;
    audio.play(place <= 3 ? 'finish' : 'lose');
    this.pop(place === 1 ? '🏆 YOU WIN! 🏆' : `FINISHED ${ordinal(place)}!`, 'super', 2.5);
    this.finishCam = 0;
    setTimeout(() => this.cb.finish?.(this.results()), 3500);
  }

  results() {
    const st = this.standings();
    return {
      place: this.player.place,
      time: this.time,
      coins: this.coins,
      hitsTaken: this.hitsTaken,
      order: st.map(r => ({ name: r.name, isPlayer: r.isPlayer, color: r.color, vehicle: r.vehicleId, finished: r.finished, time: r.finishTime })),
    };
  }

  // ---------- camera ----------
  introCam(dt, snap = false) {
    const p = this.player;
    const k = THREE.MathUtils.clamp(1 - this.countdown / 3.6, 0, 1);
    const e = k * k * (3 - 2 * k);
    // swing from the front-side of the car to behind it
    const ang = p.heading + Math.PI * (1 - e) * 0.9 + 0.0001;
    const dist = 9 + (1 - e) * 10;
    const h = 3.6 + (1 - e) * 6;
    this.camPos.set(p.x - Math.sin(ang) * dist, h, p.z - Math.cos(ang) * dist);
    this.camLook.set(p.x, 1.2, p.z);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  updateCamera(dt) {
    if (!this.started) return;
    const p = this.player, cam = this.camera;
    if (this.done) {
      // orbit around the car
      this.finishCam += dt;
      const a = p.heading + Math.PI + this.finishCam * 0.5;
      _v.set(p.x - Math.sin(a) * 11, p.y + 4.5, p.z - Math.cos(a) * 11);
      cam.position.lerp(_v, Math.min(1, dt * 3));
      cam.lookAt(p.x, p.y + 1, p.z);
      return;
    }
    const sc = p.scale;
    const dir = p.spinTime > 0 ? p.moveAngle : p.heading * 0.6 + (p.heading + angleDelta(p.moveAngle, p.heading)) * 0.4;
    const fwdX = Math.sin(dir), fwdZ = Math.cos(dir);
    const speedK = Math.min(1.4, Math.max(0, p.speed) / 50);
    const dist = (7.6 + speedK * 1.6) * (sc > 1.2 ? 1.3 : 1) + (p.superId === 'wings' ? 3 : 0);
    const h = (3.3 + speedK * 0.4) * (sc > 1.2 ? 1.5 : 1) + p.y * 0.6;
    _v.set(p.x - fwdX * dist, h, p.z - fwdZ * dist);
    this.camPos.lerp(_v, Math.min(1, dt * 7));
    _look.set(p.x + fwdX * 6, 1.4 * sc + p.y * 0.8, p.z + fwdZ * 6);
    this.camLook.lerp(_look, Math.min(1, dt * 10));
    cam.position.copy(this.camPos);
    const sh = this.fx.shake;
    if (sh > 0) cam.position.add(_v.set((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh));
    cam.lookAt(this.camLook);
    // FOV kick when fast
    const portrait = cam.aspect < 1;
    const base = portrait ? 78 : 64;
    const target = base + speedK * 8 + (p.boostTime > 0 ? 9 : 0);
    cam.fov += (target - cam.fov) * Math.min(1, dt * 4);
    cam.updateProjectionMatrix();
  }

  hud() {
    const p = this.player;
    return {
      place: p.place, total: this.racers.length,
      lap: Math.min(this.laps, Math.max(1, p.laps + 1)), laps: this.laps,
      speed: Math.max(0, Math.round(p.speed * 4.6)),
      coins: this.coins,
      item: p.item, rolling: p.itemRoll > 0, triple: p.tripleLeft,
      meter: p.meter, superActive: p.superId, superLeft: p.superTime,
      driftLevel: p.drifting ? p.driftLevel : -1,
      boosting: p.boostTime > 0,
      time: this.time,
    };
  }

  dispose() {
    for (const pr of this.projectiles) pr.remove?.();
    for (const d of this.dragons) d.remove();
    this.scene.traverse(o => {
      if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
    });
    this.fx.clear();
    this.scene.clear();
  }
}

function angleDelta(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function ordinal(n) { return n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : (n % 10 < 4 ? n % 10 : 0)] || 'th'); }
