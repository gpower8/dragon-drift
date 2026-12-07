import * as THREE from 'three';
import {
  buildCrab, buildDragon, buildPlant, buildChomper, buildItemBox, buildCoin, buildBarrel, buildSpikeStrip,
  buildSaw, buildSawRail, buildRamp, buildBoostPad, buildMine, buildRocket, buildFireball,
} from './models.js';
import { HALF_W, WALL_D, angleDiff } from './track.js';
import { audio } from './audio.js';

const _v = new THREE.Vector3();
const LEAF = { bush: [0x3fae3a, 0x2a8a2a, 0x6ad04a], flower: [0xff4fb5, 0xffd400, 0xff7ad0, 0x4caf3c], mushroom: [0xe8322a, 0xffffff, 0xf0e0c0], cactus: [0x3a9a4a, 0x2a7a3a, 0xff8ad0] };

function d2(ax, az, bx, bz) { return (ax - bx) ** 2 + (az - bz) ** 2; }

// Places a group at a track sample, oriented along the track.
function placeOnTrack(group, track, idx, lateral, y = 0) {
  track.pointAt(idx, lateral, _v);
  group.position.set(_v.x, y, _v.z);
  group.rotation.y = track.heading[track.wrap(idx)];
  return group;
}

export class Coin {
  constructor(race, idx, lateral) {
    this.race = race;
    this.mesh = buildCoin();
    placeOnTrack(this.mesh, race.track, idx, lateral, 1.2);
    this.x = this.mesh.position.x; this.z = this.mesh.position.z;
    this.alive = true; this.timer = 0;
    race.scene.add(this.mesh);
  }
  update(dt, t) {
    if (!this.alive) {
      this.timer -= dt;
      if (this.timer <= 0) { this.alive = true; this.mesh.visible = true; }
      return;
    }
    this.mesh.rotation.y = t * 3 + this.x;
    for (const r of this.race.racers) {
      const rad = r.superId === 'tornado' ? 14 : 2.3 * r.scale;
      if (r.y < 4.5 + (r.superId === 'wings' ? 4 : 0) && d2(r.x, r.z, this.x, this.z) < rad * rad) {
        this.alive = false; this.mesh.visible = false; this.timer = 9;
        if (r.isPlayer) this.race.collectCoin(this.x, this.z);
        break;
      }
    }
  }
}

export class ItemBox {
  constructor(race, idx, lateral) {
    this.race = race;
    this.mesh = buildItemBox();
    placeOnTrack(this.mesh, race.track, idx, lateral, 1.4);
    this.x = this.mesh.position.x; this.z = this.mesh.position.z;
    this.alive = true; this.timer = 0;
    race.scene.add(this.mesh);
  }
  update(dt, t) {
    if (!this.alive) {
      this.timer -= dt;
      const k = Math.max(0, 1 - this.timer / 0.4);
      if (this.timer <= 0.4) { this.mesh.visible = true; this.mesh.scale.setScalar(k); }
      if (this.timer <= 0) { this.alive = true; this.mesh.scale.setScalar(1); }
      return;
    }
    this.mesh.rotation.y = t * 1.5;
    this.mesh.rotation.x = Math.sin(t * 1.3) * 0.3;
    this.mesh.position.y = 1.4 + Math.sin(t * 3 + this.x) * 0.2;
    for (const r of this.race.racers) {
      if (r.y < 5 && d2(r.x, r.z, this.x, this.z) < (2.3 * r.scale) ** 2) {
        this.alive = false; this.mesh.visible = false; this.timer = 2.5;
        this.race.fx.sparkle(this.x, 1.4, this.z, 0xffffff, 12, 7);
        r.giveItem();
        break;
      }
    }
  }
}

export class Barrel {
  constructor(race, x, z) {
    this.race = race;
    this.mesh = buildBarrel();
    this.mesh.position.set(x, 0, z);
    this.mesh.rotation.y = Math.random() * 6;
    this.x = x; this.z = z;
    this.alive = true; this.timer = 0; this.fuse = -1; this.byPlayer = false;
    race.scene.add(this.mesh);
  }
  explode(byPlayer) {
    if (!this.alive || this.fuse >= 0) return;
    this.fuse = 0.12; this.byPlayer = byPlayer;
  }
  update(dt) {
    if (!this.alive) {
      this.timer -= dt;
      if (this.timer < 1) { this.mesh.visible = true; this.mesh.scale.setScalar(Math.max(0.01, 1 - this.timer)); }
      if (this.timer <= 0) { this.alive = true; this.mesh.scale.setScalar(1); }
      return;
    }
    if (this.fuse >= 0) {
      this.fuse -= dt;
      this.mesh.scale.setScalar(1 + (0.12 - this.fuse) * 3);
      if (this.fuse < 0) {
        this.alive = false; this.mesh.visible = false; this.timer = 14;
        this.race.blast(this.x, this.z, 6.5, this.byPlayer ? this.race.player : null, 1.2, true);
        if (this.byPlayer) this.race.stat('barrels', 1);
      }
      return;
    }
    for (const r of this.race.racers) {
      if (r.y < 2.5 && d2(r.x, r.z, this.x, this.z) < (2.1 * r.scale) ** 2) { this.explode(r.isPlayer); break; }
    }
  }
}

export class SpikeStrip {
  constructor(race, idx, lateral, width) {
    this.race = race;
    this.mesh = buildSpikeStrip(width);
    placeOnTrack(this.mesh, race.track, idx, lateral, 0.02);
    this.idx = idx; this.lat = lateral; this.w = width;
    race.scene.add(this.mesh);
  }
  update() {
    const t = this.race.track;
    for (const r of this.race.racers) {
      if (r.y > 1 || Math.abs(r.idx - this.idx) > 3 && Math.abs(r.idx - this.idx) < t.n - 3) continue;
      const pr = t.project(r.x, r.z, r.idx);
      const along = t.dist[pr.idx] + pr.along - t.dist[this.idx];
      if (Math.abs(along) < 1.3 && Math.abs(pr.lateral - this.lat) < this.w / 2 + 0.9) {
        if (r.stats.spikeImmune || r.flying) {
          if (r.isPlayer && Math.random() < 0.3) this.race.fx.sparkle(r.x, 0.4, r.z, 0xdddddd, 4, 5);
          continue;
        }
        if (r.hit('spin')) {
          this.race.fx.sparkle(r.x, 0.5, r.z, 0xffffff, 16, 9);
          if (r.isPlayer) { audio.play('spike'); this.race.pop('OUCH! SPIKES!', 'red'); }
        }
      }
    }
  }
}

export class Saw {
  constructor(race, idx) {
    this.race = race;
    this.rail = buildSawRail(HALF_W * 2 + 2);
    placeOnTrack(this.rail, race.track, idx, 0, 0.02);
    const s = buildSaw();
    this.mesh = s.group; this.blade = s.blade;
    race.scene.add(this.rail, this.mesh);
    this.idx = idx;
    this.phase = Math.random() * 6;
    this.speed = 0.9 + Math.random() * 0.5;
    this.t = 0;
  }
  update(dt) {
    this.t += dt;
    const lat = Math.sin(this.t * this.speed + this.phase) * (HALF_W - 1);
    placeOnTrack(this.mesh, this.race.track, this.idx, lat, 0);
    this.blade.rotation.x += dt * 18;
    const x = this.mesh.position.x, z = this.mesh.position.z;
    for (const r of this.race.racers) {
      if (r.y > 2.5 || r.flying) continue;
      if (d2(r.x, r.z, x, z) < (2.2 * r.scale) ** 2) {
        if (r.superId === 'giant' || r.superId === 'hyper') continue;
        if (r.hit('big')) {
          this.race.fx.sparkle(x, 1.2, z, 0xffee88, 25, 12);
          if (r.isPlayer) { audio.play('saw'); this.race.pop('BUZZ SAW!', 'red'); this.race.fx.addShake(0.3); }
        }
      }
    }
  }
}

export class Crab {
  constructor(race, idx) {
    this.race = race;
    const c = buildCrab();
    this.model = c;
    this.mesh = c.group;
    race.scene.add(this.mesh);
    this.idx = idx;
    this.range = HALF_W + 3;
    this.lat = (Math.random() * 2 - 1) * this.range;
    this.dir = Math.random() < 0.5 ? -1 : 1;
    this.speed = 2.5 + Math.random() * 2.5;
    this.alive = true; this.timer = 0; this.t = Math.random() * 10;
    this.snapCool = 0;
    this.pause = 0;
    placeOnTrack(this.mesh, race.track, idx, this.lat, 0);
    this.x = this.mesh.position.x; this.z = this.mesh.position.z;
  }
  smash(byPlayer) {
    if (!this.alive) return;
    this.alive = false; this.timer = 11;
    this.mesh.visible = false;
    const fx = this.race.fx;
    fx.burst(this.x, 1, this.z, [0xff5a1a, 0xff8a3a, 0xffffff, 0xcc3300], 26, 12, 0.6);
    fx.flash(this.x, 1, this.z, 2.5, 0xff7a3a);
    if (byPlayer) {
      audio.play('crab');
      this.race.stat('crabs', 1);
      this.race.addCoins(5, 'CRAB SMASHED! +5');
      this.race.player.addMeter(10);
      fx.addShake(0.2);
    }
  }
  update(dt) {
    this.t += dt;
    if (!this.alive) {
      this.timer -= dt;
      if (this.timer < 1.2) {
        this.mesh.visible = true;
        const k = Math.max(0.01, 1 - this.timer / 1.2);
        this.mesh.scale.setScalar(k);
      }
      if (this.timer <= 0) { this.alive = true; this.mesh.scale.setScalar(1); }
      return;
    }
    if (this.pause > 0) this.pause -= dt;
    else {
      this.lat += this.dir * this.speed * dt;
      if (Math.abs(this.lat) > this.range) { this.dir *= -1; this.lat = Math.sign(this.lat) * this.range; this.pause = 0.6 + Math.random(); }
    }
    placeOnTrack(this.mesh, this.race.track, this.idx, this.lat, 0);
    this.x = this.mesh.position.x; this.z = this.mesh.position.z;
    this.model.update(this.t, this.pause <= 0);
    this.snapCool -= dt;
    for (const r of this.race.racers) {
      if (r.y > 2.5 || r.flying) continue;
      if (d2(r.x, r.z, this.x, this.z) < (2.3 * r.scale) ** 2) {
        if (r.canSmash || r.speed < 0) { this.smash(r.isPlayer); return; }
        if (r.hit('spin')) {
          this.model.setSnap(1);
          this.race.fx.sparkle(r.x, 1, r.z, 0xffffff, 10, 6);
          if (r.isPlayer) { audio.play('chomp'); this.race.pop('PINCHED BY A CRAB!', 'red'); this.race.pop('(Boost or use a big car to smash them!)', 'small', 1.6); }
        }
      }
    }
  }
}

export class Plant {
  constructor(race, x, z, type) {
    this.race = race;
    this.type = type;
    this.mesh = buildPlant(type);
    this.mesh.position.set(x, 0, z);
    this.mesh.rotation.y = Math.random() * 6;
    this.x = x; this.z = z;
    this.alive = true; this.timer = 0;
    this.wobble = 0;
    race.scene.add(this.mesh);
  }
  smash(r, byPlayer = false) {
    if (!this.alive) return;
    this.alive = false; this.timer = 18; this.mesh.visible = false;
    this.race.fx.burst(this.x, 1.2, this.z, LEAF[this.type] || LEAF.bush, 22, 9, 0.45, 10);
    if (r && !r.canSmash) r.speed *= 0.86;
    if (r?.isPlayer || byPlayer) {
      audio.play('plant', { pitch: 0.9 + Math.random() * 0.3 });
      this.race.stat('plants', 1);
      this.race.addCoins(1, null);
      this.race.player.addMeter(3);
    }
  }
  update(dt) {
    if (!this.alive) {
      this.timer -= dt;
      if (this.timer < 1.5) {
        this.mesh.visible = true;
        this.mesh.scale.setScalar(Math.max(0.01, 1 - this.timer / 1.5));
      }
      if (this.timer <= 0) { this.alive = true; this.mesh.scale.setScalar(1); }
      return;
    }
    for (const r of this.race.racers) {
      if (r.y > 3 || r.flying) continue;
      if (d2(r.x, r.z, this.x, this.z) < (1.9 * r.scale) ** 2) { this.smash(r); break; }
    }
  }
}

export class Chomper {
  constructor(race, idx, side) {
    this.race = race;
    const c = buildChomper();
    this.model = c; this.mesh = c.group;
    placeOnTrack(this.mesh, race.track, idx, side * (HALF_W + 1.8), 0);
    this.mesh.rotation.y += side > 0 ? -Math.PI / 2 : Math.PI / 2; // face the road (right vector is -X local)
    this.mesh.rotation.y += Math.PI;
    this.x = this.mesh.position.x; this.z = this.mesh.position.z;
    race.track.pointAt(idx, side * (HALF_W - 1.5), _v);
    this.bx = _v.x; this.bz = _v.z;
    this.alive = true; this.timer = 0;
    this.t = Math.random() * 3; this.cycle = 2.2 + Math.random();
    race.scene.add(this.mesh);
  }
  update(dt) {
    if (!this.alive) {
      this.timer -= dt;
      if (this.timer < 1.5) { this.mesh.visible = true; this.mesh.scale.setScalar(Math.max(0.01, 1 - this.timer / 1.5)); }
      if (this.timer <= 0) { this.alive = true; this.mesh.scale.setScalar(1); }
      return;
    }
    this.t += dt;
    const ph = (this.t % this.cycle) / this.cycle;
    // open slowly, snap shut fast
    const bite = ph < 0.75 ? 1 - ph / 0.75 : Math.min(1, (ph - 0.75) / 0.06);
    this.model.setBite(bite);
    const snapping = ph > 0.75 && ph < 0.85;
    for (const r of this.race.racers) {
      if (r.y > 3 || r.flying) continue;
      const dd = d2(r.x, r.z, this.bx, this.bz);
      if (r.canSmash && d2(r.x, r.z, this.x, this.z) < (2.6 * r.scale) ** 2) {
        this.alive = false; this.timer = 20; this.mesh.visible = false;
        this.race.fx.burst(this.x, 2, this.z, [0x3fae3a, 0xff4f7a, 0xffffff], 30, 10, 0.6);
        if (r.isPlayer) { audio.play('plant'); this.race.stat('plants', 1); this.race.addCoins(3, 'CHOMPER SMASHED! +3'); r.addMeter(6); }
        return;
      }
      if (snapping && dd < 4.2 * 4.2) {
        if (r.hit('spin')) {
          if (r.isPlayer) { audio.play('chomp'); this.race.pop('CHOMP!', 'green'); }
        }
      }
    }
  }
}

export class Ramp {
  constructor(race, idx, lateral) {
    this.race = race;
    this.mesh = buildRamp();
    placeOnTrack(this.mesh, race.track, idx, lateral, 0);
    this.idx = idx; this.lat = lateral;
    race.scene.add(this.mesh);
  }
  update() {
    const t = this.race.track;
    for (const r of this.race.racers) {
      if (r.flying) continue;
      let di = r.idx - this.idx;
      if (di > t.n / 2) di -= t.n; if (di < -t.n / 2) di += t.n;
      if (Math.abs(di) > 6) { if (r.onRamp === this) { r.onRamp = null; r.groundY = 0; } continue; }
      const pr = t.project(r.x, r.z, r.idx);
      const along = t.dist[pr.idx] + pr.along - t.dist[this.idx];
      const inLat = Math.abs(pr.lateral - this.lat) < 4.2;
      if (inLat && along > -3.5 && along < 3.5) {
        r.onRamp = this;
        r.groundY = 1.8 * (along + 3.5) / 7;
        if (!r.air && r.y < r.groundY) r.y = r.groundY;
      } else if (r.onRamp === this) {
        r.onRamp = null;
        r.groundY = 0;
        if (along >= 3.5 && r.speed > 12 && inLat) r.launchFromRamp(7 + r.speed * 0.17);
      }
    }
  }
}

export class BoostPad {
  constructor(race, idx, lateral) {
    this.race = race;
    this.mesh = buildBoostPad();
    placeOnTrack(this.mesh, race.track, idx, lateral, 0.03);
    this.idx = idx; this.lat = lateral;
    this.tex = this.mesh.userData.texture;
    race.scene.add(this.mesh);
  }
  update(dt) {
    if (this.tex) this.tex.offset.y -= dt * 2;
    const t = this.race.track;
    for (const r of this.race.racers) {
      if (r.air || r.flying) continue;
      let di = r.idx - this.idx;
      if (di > t.n / 2) di -= t.n; if (di < -t.n / 2) di += t.n;
      if (Math.abs(di) > 2) continue;
      if (Math.abs(r.lateral - this.lat) < 3.3) {
        if (r.boostTime < 1.0) {
          r.boost(1.2, 1);
          if (r.isPlayer) { audio.play('boost'); this.race.pop('BOOST PAD!', 'blue', 0.8); }
        }
      }
    }
  }
}

// ---------- projectiles ----------
export class Rocket {
  constructor(race, owner, target, delayIndex = 0) {
    this.race = race; this.owner = owner; this.target = target;
    this.mesh = buildRocket();
    race.scene.add(this.mesh);
    const h = owner.heading + (delayIndex ? (delayIndex - 2) * 0.12 : 0);
    this.x = owner.x + Math.sin(h) * 3; this.z = owner.z + Math.cos(h) * 3;
    this.heading = h;
    this.speed = Math.max(owner.speed + 30, 85);
    this.life = 6; this.idx = owner.idx; this.alive = true;
  }
  update(dt) {
    const race = this.race, t = race.track;
    this.life -= dt;
    let tx, tz;
    const tg = this.target;
    if (tg && !tg.finished && d2(tg.x, tg.z, this.x, this.z) < 70 * 70) { tx = tg.x; tz = tg.z; }
    else {
      t.pointAt(t.wrap(this.idx + 10), tg ? THREE.MathUtils.clamp(tg.lateral, -HALF_W, HALF_W) : 0, _v);
      tx = _v.x; tz = _v.z;
    }
    const desired = Math.atan2(tx - this.x, tz - this.z);
    const diff = angleDiff(desired, this.heading);
    this.heading += THREE.MathUtils.clamp(diff, -4 * dt, 4 * dt);
    this.x += Math.sin(this.heading) * this.speed * dt;
    this.z += Math.cos(this.heading) * this.speed * dt;
    const pr = t.project(this.x, this.z, this.idx);
    this.idx = pr.idx;
    this.mesh.position.set(this.x, 1.1, this.z);
    this.mesh.rotation.y = this.heading;
    race.fx.glow.spawn(this.x - Math.sin(this.heading) * 1.2, 1.1, this.z - Math.cos(this.heading) * 1.2, 0, 0.5, 0, 0.3, 0.6, Math.random() < 0.5 ? 0xff8a00 : 0xffee66, { ground: false });
    if (Math.random() < 0.3) race.fx.solid.spawn(this.x, 1.1, this.z, 0, 0.5, 0, 0.5, 0.3, 0xdddddd, { grow: 0.8, ground: false });
    if (Math.abs(pr.lateral) > WALL_D || this.life <= 0) return this.boom();
    for (const r of race.racers) {
      if (r === this.owner && this.life > 5.6) continue;
      if (r.flying && r.y > 4) continue;
      if (d2(r.x, r.z, this.x, this.z) < (2.4 * r.scale) ** 2) return this.boom();
    }
    for (const b of race.barrels) if (b.alive && d2(b.x, b.z, this.x, this.z) < 4) return this.boom();
    for (const c of race.crabs) if (c.alive && d2(c.x, c.z, this.x, this.z) < 6) { c.smash(this.owner.isPlayer); return this.boom(); }
  }
  boom() {
    this.alive = false;
    this.race.scene.remove(this.mesh);
    this.race.blast(this.x, this.z, 5.5, this.owner, 1, this.owner.isPlayer);
  }
  remove() { this.race.scene.remove(this.mesh); }
}

export class Mine {
  constructor(race, owner) {
    this.race = race; this.owner = owner;
    this.mesh = buildMine();
    this.x = owner.x - Math.sin(owner.heading) * 4;
    this.z = owner.z - Math.cos(owner.heading) * 4;
    this.mesh.position.set(this.x, 0.6, this.z);
    race.scene.add(this.mesh);
    this.arm = 0.6; this.life = 25; this.alive = true; this.t = 0;
    this.light = this.mesh.userData.light;
  }
  update(dt) {
    this.t += dt; this.arm -= dt; this.life -= dt;
    this.mesh.rotation.y += dt;
    if (this.light) this.light.material.emissiveIntensity = Math.sin(this.t * 10) > 0 ? 2 : 0.1;
    if (this.life <= 0) return this.boom();
    if (this.arm > 0) return;
    for (const r of this.race.racers) {
      if (r.flying) continue;
      if (d2(r.x, r.z, this.x, this.z) < (2.3 * r.scale) ** 2) return this.boom();
    }
  }
  boom() {
    this.alive = false;
    this.race.scene.remove(this.mesh);
    this.race.blast(this.x, this.z, 5.5, this.owner, 1, this.owner.isPlayer);
  }
  remove() { this.race.scene.remove(this.mesh); }
}

// ---------- dragons ----------
export class Dragon {
  constructor(race, idx, side) {
    this.race = race;
    const d = buildDragon();
    this.model = d; this.mesh = d.group;
    this.mesh.scale.setScalar(1.3);
    race.scene.add(this.mesh);
    race.track.pointAt(idx, side * 45, _v);
    this.cx = _v.x; this.cz = _v.z;
    this.r = 40 + Math.random() * 25;
    this.alt = 22 + Math.random() * 8;
    this.ang = Math.random() * 6;
    this.angSpeed = (Math.random() < 0.5 ? -1 : 1) * (0.28 + Math.random() * 0.1);
    this.cool = 3 + Math.random() * 3;
    this.stun = 0;
    this.t = Math.random() * 10;
    this.fireballs = [];
    this.roared = 0;
  }
  update(dt) {
    const race = this.race;
    this.t += dt;
    if (this.stun > 0) {
      this.stun -= dt;
      this.mesh.rotation.z = Math.sin(this.t * 8) * 0.5;
      this.mesh.position.y = this.alt - 6 + Math.sin(this.t * 3);
      this.model.update(this.t, 0.3);
      if (Math.random() < 0.3) race.fx.glow.spawn(this.mesh.position.x, this.mesh.position.y + 3, this.mesh.position.z, (Math.random() - 0.5) * 3, 2, (Math.random() - 0.5) * 3, 0.5, 0.5, 0xfff04a, { ground: false });
    } else {
      this.ang += this.angSpeed * dt;
      const x = this.cx + Math.cos(this.ang) * this.r, z = this.cz + Math.sin(this.ang) * this.r;
      const nx = this.cx + Math.cos(this.ang + this.angSpeed * 0.1) * this.r, nz = this.cz + Math.sin(this.ang + this.angSpeed * 0.1) * this.r;
      this.mesh.position.set(x, this.alt + Math.sin(this.t * 1.5) * 1.5, z);
      this.mesh.rotation.y = Math.atan2(nx - x, nz - z);
      this.mesh.rotation.z = -Math.sign(this.angSpeed) * 0.25;
      this.model.update(this.t, 1);
      this.cool -= dt;
      if (this.cool <= 0) this.tryFire();
    }
    for (let i = this.fireballs.length - 1; i >= 0; i--) {
      const f = this.fireballs[i];
      f.t += dt;
      const k = Math.min(1, f.t / f.dur);
      const x = f.sx + (f.tx - f.sx) * k, z = f.sz + (f.tz - f.sz) * k;
      const y = f.sy * (1 - k) + Math.sin(k * Math.PI) * 6 + 0.8 * k;
      f.mesh.position.set(x, y, z);
      f.mesh.rotation.x += dt * 5;
      f.warn.material.opacity = 0.35 + Math.sin(f.t * 20) * 0.25;
      f.warn.scale.setScalar(0.5 + k * 0.6);
      race.fx.glow.spawn(x, y, z, (Math.random() - 0.5) * 2, 1, (Math.random() - 0.5) * 2, 0.4, 1.0, Math.random() < 0.5 ? 0xff5a00 : 0xffcc33, { ground: false });
      if (k >= 1) {
        race.scene.remove(f.mesh, f.warn);
        this.fireballs.splice(i, 1);
        race.blast(f.tx, f.tz, 7, null, 1.3, false);
      }
    }
  }
  tryFire() {
    const race = this.race;
    const p = race.player;
    const pos = this.mesh.position;
    // pick target: usually the player, sometimes a random nearby racer
    let target = null;
    const cands = race.racers.filter(r => !r.finished && d2(r.x, r.z, pos.x, pos.z) < 130 * 130);
    if (!cands.length) { this.cool = 1; return; }
    target = cands.includes(p) && Math.random() < 0.45 ? p : cands[(Math.random() * cands.length) | 0];
    this.cool = 3.2 + Math.random() * 3 - (race.def.id === 'volcano' ? 0.8 : 0);
    const lead = 1.5;
    let tx = target.x + Math.sin(target.moveAngle) * target.speed * lead;
    let tz = target.z + Math.cos(target.moveAngle) * target.speed * lead;
    tx += (Math.random() - 0.5) * 6; tz += (Math.random() - 0.5) * 6;
    this.model.mouth.getWorldPosition(_v);
    const fb = buildFireball();
    fb.position.copy(_v);
    const warn = new THREE.Mesh(new THREE.RingGeometry(4.5, 7, 28), new THREE.MeshBasicMaterial({ color: 0xff2a00, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }));
    warn.rotation.x = -Math.PI / 2;
    warn.position.set(tx, 0.15, tz);
    race.scene.add(fb, warn);
    this.fireballs.push({ mesh: fb, warn, sx: _v.x, sy: _v.y, sz: _v.z, tx, tz, t: 0, dur: 1.5 });
    const dist = Math.sqrt(d2(p.x, p.z, pos.x, pos.z));
    if (dist < 160) {
      const vol = Math.max(0.15, 1 - dist / 160);
      if (performance.now() - this.roared > 6000) { audio.play('roar', { volume: vol }); this.roared = performance.now(); }
      else audio.play('fireball', { volume: vol });
      if (target === p) race.pop('🐉 DRAGON FIRE! DODGE!', 'red', 1.2);
    }
  }
  stunNow() {
    if (this.stun > 0) return false;
    this.stun = 6;
    for (const f of this.fireballs) this.race.scene.remove(f.mesh, f.warn);
    this.fireballs = [];
    this.race.fx.bolt(this.mesh.position.x, this.mesh.position.z, this.mesh.position.y + 40);
    return true;
  }
  remove() { for (const f of this.fireballs) this.race.scene.remove(f.mesh, f.warn); }
}
