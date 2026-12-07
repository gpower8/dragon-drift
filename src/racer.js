import * as THREE from 'three';
import { VEHICLES } from './data.js';
import { buildCar, buildShield, buildWings, buildTornado, makeTextSprite } from './models.js';
import { HALF_W, CURB_W, WALL_D, angleDiff } from './track.js';
import { audio } from './audio.js';

const DRIFT_LEVELS = [0.85, 1.8, 2.9];
const DRIFT_BOOST = [0, 0.75, 1.3, 2.0];
const SPARK_COLORS = [0xdddddd, 0x3fc8ff, 0xff9a1a, 0xd05cff];
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const RAINBOW = [0xff3b3b, 0xff8a00, 0xffd400, 0x7ad13a, 0x2fd4ff, 0xc45cff];

export function computeStats(vehicleId, wheelId, upg) {
  const v = VEHICLES.find(x => x.id === vehicleId);
  const s = v.stats;
  const st = {
    maxSpeed: 40 + s.speed * 2.2 + upg.engine * 1.7,
    accel: 15 + s.accel * 2.4,
    turn: 1.5 + s.handling * 0.11 + upg.handling * 0.07,
    armor: s.armor + upg.armor,
    boostMul: 1 + upg.turbo * 0.06,
    boostLen: 1,
    driftMul: 1,
    coinMul: 1,
    meterMul: 1,
    offroad: 0.62,
    smash: false,
    spikeImmune: false,
    spikeBump: false,
    hover: false,
  };
  if (vehicleId === 'drifter') st.driftMul = 1.4;
  if (vehicleId === 'monster') { st.smash = true; st.offroad = 0.8; }
  if (vehicleId === 'rocket') st.boostLen = 1.3;
  if (vehicleId === 'spiketank') { st.spikeImmune = true; st.spikeBump = true; st.smash = true; }
  if (vehicleId === 'hover') { st.hover = true; st.spikeImmune = true; st.offroad = 0.97; }
  if (vehicleId === 'dragon') st.meterMul = 2;
  if (wheelId === 'slicks') st.maxSpeed *= 1.04;
  if (wheelId === 'knobby') st.offroad = Math.max(st.offroad, 0.92);
  if (wheelId === 'neon') st.turn *= 1.12;
  if (wheelId === 'spiked') st.spikeImmune = true;
  if (wheelId === 'flame') st.boostMul += 0.2;
  if (wheelId === 'gold') st.coinMul = 1.5;
  if (wheelId === 'monster') { st.armor += 3; st.smash = true; }
  return st;
}

export class Racer {
  constructor(race, opts) {
    this.race = race;
    this.name = opts.name;
    this.isPlayer = !!opts.isPlayer;
    this.vehicleId = opts.vehicleId;
    this.wheelId = opts.wheelId;
    this.color = opts.color;
    this.stats = computeStats(opts.vehicleId, opts.wheelId, opts.upgrades || { engine: 0, turbo: 0, handling: 0, armor: 0 });
    this.skill = opts.skill ?? 1;
    this.power = opts.power || null;

    const car = buildCar(opts.vehicleId, opts.wheelId, opts.color);
    this.model = car;
    this.root = new THREE.Group();
    this.root.add(car.group);
    race.scene.add(this.root);
    this.shield = buildShield();
    this.shield.visible = false;
    this.root.add(this.shield);
    this.shield.position.y = 1.2;
    if (!this.isPlayer) {
      this.tag = makeTextSprite(opts.name, opts.color);
      this.tag.position.y = 3.2;
      this.tag.scale.multiplyScalar(0.6);
      this.root.add(this.tag);
    }

    // physics state
    this.x = 0; this.z = 0; this.y = 0; this.vy = 0;
    this.heading = 0; this.moveAngle = 0; this.speed = 0;
    this.steerVis = 0;
    this.drifting = false; this.driftDir = 0; this.driftTime = 0; this.driftLevel = 0;
    this.boostTime = 0; this.boostKind = 1;
    this.spinTime = 0; this.spinAngle = 0; this.spinRate = 0;
    this.flip = 0; this.flipRate = 0;
    this.graceTime = 0; this.shieldTime = 0;
    this.air = false; this.airTime = 0; this.bigAir = false; this.trick = false; this.trickSpin = 0;
    this.groundY = 0; this.onRamp = null; this.rampTop = false;
    this.item = null; this.itemRoll = 0; this.itemHold = 0; this.tripleLeft = 0; this.tripleTimer = 0;
    this.meter = 0;
    this.superId = null; this.superTime = 0;
    this.idx = 0; this.lateral = 0; this.laps = -1; this.progress = 0; this.prevIdx = 0;
    this.finished = false; this.finishTime = 0; this.place = 0;
    this.speedMul = 1;
    this.hitSmoke = 0;
    this.aiLane = 0; this.aiLaneTimer = 0; this.aiCurveTime = 0;
    this.autopilot = !this.isPlayer;
    this.wallCooldown = 0;
    this.visualYaw = 0;
    this.scale = 1;
    this.wings = null; this.tornado = null;
    this.lastHitBy = null;
  }

  get invincible() {
    return this.shieldTime > 0 || this.graceTime > 0 || (this.superId && this.superId !== 'lightning' && this.superId !== 'freeze');
  }
  get canSmash() {
    return this.stats.smash || this.boostTime > 0 || this.shieldTime > 0 || (this.superId && this.superId !== 'freeze');
  }
  get flying() { return this.superId === 'wings' || this.y > 3.2; }
  get topSpeed() { return this.stats.maxSpeed * this.speedMul; }

  place3(x, z, heading) {
    this.x = x; this.z = z; this.heading = heading; this.moveAngle = heading;
    const pr = this.race.track.project(x, z, -1);
    this.idx = pr.idx; this.prevIdx = pr.idx; this.lateral = pr.lateral;
    this.laps = pr.idx > this.race.track.n / 2 ? -1 : 0;
    this.updateProgress();
    this.syncModel(0);
  }

  updateProgress() {
    const t = this.race.track;
    const s = t.dist[this.idx];
    this.progress = this.laps * t.length + s;
  }

  // ---------- hits ----------
  hit(kind, by = null) {
    if (this.finished && !this.isPlayer) return false;
    if (this.invincible) {
      if (this.shieldTime > 0 && this.graceTime <= 0 && !this.superId) {
        this.shieldTime = 0; this.graceTime = 0.8;
        if (this.isPlayer) { audio.play('shield', { pitch: 0.7 }); this.race.pop('SHIELD SAVED YOU!', 'blue'); }
        this.race.fx.sparkle(this.x, this.y + 1.5, this.z, 0x7fe8ff, 25, 10);
      }
      return false;
    }
    const armorMul = Math.max(0.55, 1.25 - this.stats.armor * 0.045);
    this.endDrift(false);
    this.boostTime = 0;
    if (kind === 'launch') {
      this.vy = 13; this.air = true; this.bigAir = false; this.trick = false;
      this.spinTime = 1.5 * armorMul; this.spinRate = 11;
      this.flipRate = Math.random() < 0.5 ? 9 : -9;
      this.speed *= 0.3;
      this.hitSmoke = 2.5;
    } else {
      this.spinTime = (kind === 'big' ? 1.3 : 0.95) * armorMul;
      this.spinRate = 13;
      this.speed *= 0.45;
    }
    this.graceTime = this.spinTime + 1.0;
    this.lastHitBy = by;
    if (by && by.isPlayer && !this.isPlayer) {
      this.race.stat('itemHits', 1);
      by.addMeter(8);
      this.race.pop(`BOOM! Got ${this.name}!`, 'orange');
    }
    if (this.isPlayer) {
      audio.play('hit');
      this.addMeter(12, true);
      this.race.hitsTaken++;
    }
    return true;
  }

  addMeter(v, raw = false) {
    if (!this.isPlayer || this.superId) return;
    const before = this.meter;
    this.meter = Math.min(100, this.meter + v * (raw ? 1 : this.stats.meterMul));
    if (before < 100 && this.meter >= 100) { audio.play('unlock', { volume: 0.5 }); this.race.pop('SUPERPOWER READY!', 'pink'); }
  }

  boost(time, kind = 1) {
    this.boostTime = Math.max(this.boostTime, time * this.stats.boostLen);
    this.boostKind = Math.max(kind, this.boostTime > time ? this.boostKind : kind);
  }

  endDrift(giveBoost) {
    if (!this.drifting) return;
    const lvl = this.driftLevel;
    this.drifting = false;
    this.driftTime = 0; this.driftLevel = 0;
    if (giveBoost && lvl > 0) {
      this.boost(DRIFT_BOOST[lvl], lvl);
      if (this.isPlayer) {
        audio.play(lvl === 1 ? 'boost' : lvl === 2 ? 'boost2' : 'boost3');
        this.race.pop(['', 'BOOST!', 'SUPER BOOST!', 'ULTRA BOOST!!'][lvl], ['', 'blue', 'orange', 'purple'][lvl]);
        this.addMeter(lvl * 5);
        if (lvl === 3) this.race.stat('ultraBoosts', 1);
      }
    }
  }

  // ---------- main update ----------
  update(dt, input) {
    const race = this.race, track = race.track, st = this.stats;
    this.graceTime = Math.max(0, this.graceTime - dt);
    this.shieldTime = Math.max(0, this.shieldTime - dt);
    this.wallCooldown = Math.max(0, this.wallCooldown - dt);
    this.hitSmoke = Math.max(0, this.hitSmoke - dt);
    this.updateItemRoll(dt);
    this.updateSuper(dt);

    let throttle = input.throttle, brake = input.brake, steer = input.steer;
    const controllable = this.spinTime <= 0 && race.started;
    if (!controllable) { throttle = 0; brake = 0; steer = 0; }

    // surface
    const offroad = Math.abs(this.lateral) > HALF_W + CURB_W * 0.6 && !this.flying;
    let top = this.topSpeed * (offroad ? st.offroad : 1);
    if (this.superId === 'giant') top *= 1.1;
    if (this.superId === 'hyper') top *= 1.75;
    if (this.superId === 'wings') top *= 1.45;
    if (this.boostTime > 0) {
      this.boostTime -= dt;
      top = Math.max(top, this.stats.maxSpeed * (1.38 + 0.04 * this.boostKind) * st.boostMul * (this.superId === 'megaboost' ? 1.2 : 1));
    }
    let accel = st.accel;
    if (this.boostTime > 0) accel *= 3;

    if (this.spinTime > 0) {
      this.spinTime -= dt;
      this.spinAngle += this.spinRate * dt;
      this.spinRate *= Math.pow(0.4, dt);
      this.speed *= Math.pow(0.35, dt);
      if (this.spinTime <= 0) { this.spinAngle = 0; this.flipRate = 0; }
    }

    if (this.speed > top) this.speed = Math.max(top, this.speed - 22 * dt);
    else if (throttle > 0) this.speed = Math.min(top, this.speed + accel * throttle * dt * (this.speed < 15 ? 1.4 : 1));
    if (brake > 0) {
      if (this.speed > 0.5) this.speed -= 50 * dt;
      else this.speed = Math.max(-14, this.speed - 18 * dt);
    }
    if (throttle === 0 && brake === 0) this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 9 * dt);

    // steering + drift
    // ease into a turn (so quick taps make small corrections) but let go / switch sides quickly
    const turningIn = Math.abs(steer) > Math.abs(this.steerVis) && Math.sign(steer) === Math.sign(this.steerVis || steer);
    const rate = turningIn ? 3.2 : 8;
    this.steerVis += THREE.MathUtils.clamp(steer - this.steerVis, -rate * dt, rate * dt);
    const sp01 = Math.min(1, Math.abs(this.speed) / 14);
    const hiSpeed = Math.min(1, Math.max(0, this.speed / Math.max(1, top)));
    if (!this.drifting && controllable && !this.air && input.drift && Math.abs(steer) > 0.25 && this.speed > 17) {
      this.drifting = true; this.driftDir = Math.sign(steer); this.driftTime = 0; this.driftLevel = 0;
      if (input.driftPressed) { this.vy = 3.5; this.air = true; this.bigAir = false; }
    }
    if (this.drifting) {
      if (!input.drift || this.speed < 12 || !controllable) this.endDrift(controllable);
    }
    let yaw;
    if (this.drifting) {
      const into = steer * this.driftDir; // -1 outward .. 1 inward
      yaw = this.driftDir * st.turn * (0.85 + 0.45 * into);
      if (!this.air) {
        this.driftTime += dt * (1 + 0.6 * Math.max(0, into)) * st.driftMul;
        const lvl = this.driftTime > DRIFT_LEVELS[2] ? 3 : this.driftTime > DRIFT_LEVELS[1] ? 2 : this.driftTime > DRIFT_LEVELS[0] ? 1 : 0;
        if (lvl > this.driftLevel) {
          this.driftLevel = lvl;
          if (this.isPlayer) audio.play('driftLevel', { pitch: 1 + lvl * 0.25 });
        }
        if (this.isPlayer) { race.stat('driftTime', dt); this.addMeter(dt * 3.5); }
      }
      this.speed -= this.speed * 0.04 * dt;
    } else {
      yaw = this.steerVis * st.turn * sp01 * (1 - 0.16 * hiSpeed) * Math.sign(this.speed || 1);
    }
    if (this.air && !this.drifting) yaw *= 0.5;
    if (this.spinTime <= 0) this.heading -= yaw * dt;

    const grip = this.drifting ? 3.0 : this.air ? 1.2 : 9;
    this.moveAngle += angleDiff(this.heading, this.moveAngle) * Math.min(1, grip * dt);

    // move
    this.x += Math.sin(this.moveAngle) * this.speed * dt;
    this.z += Math.cos(this.moveAngle) * this.speed * dt;

    // vertical
    const flyY = this.superId === 'wings' ? 7 : 0;
    if (flyY > 0) {
      this.y += (flyY - this.y) * Math.min(1, dt * 3); this.vy = 0; this.air = false;
    } else if (this.air || this.y > this.groundY + 0.01) {
      this.air = true;
      this.vy -= 38 * dt;
      this.y += this.vy * dt;
      this.airTime += dt;
      if (this.trick) this.trickSpin += dt * 14;
      if (this.y <= this.groundY && this.vy <= 0) this.land();
    } else {
      this.y = this.groundY;
    }

    // track relation + walls
    const pr = track.project(this.x, this.z, this.idx);
    this.prevIdx = this.idx;
    this.idx = pr.idx;
    this.lateral = pr.lateral;
    const limit = WALL_D - 1.3 * this.scale;
    if (Math.abs(this.lateral) > limit) {
      const s = Math.sign(this.lateral);
      const push = Math.abs(this.lateral) - limit;
      const r = track.right[this.idx];
      this.x -= r.x * push * s; this.z -= r.z * push * s;
      this.lateral = s * limit;
      let th = track.heading[this.idx];
      if (Math.cos(this.heading - th) < 0) th += Math.PI;
      const impact = Math.abs(Math.sin(angleDiff(this.moveAngle, th)));
      this.speed *= 1 - Math.min(0.55, impact * 0.9) * Math.min(1, dt * 30);
      this.heading += angleDiff(th, this.heading) * Math.min(1, dt * 6);
      this.moveAngle += angleDiff(th, this.moveAngle) * Math.min(1, dt * 10);
      if (impact > 0.25 && this.wallCooldown <= 0 && Math.abs(this.speed) > 15) {
        this.wallCooldown = 0.4;
        _v.set(this.x + r.x * s * 1.2, 0.8, this.z + r.z * s * 1.2);
        race.fx.sparkle(_v.x, _v.y, _v.z, 0xffd27a, 12, 8);
        if (this.isPlayer) { audio.play('wall', { volume: Math.min(1, impact) }); race.fx.addShake(0.25 * impact); }
      }
    }
    // laps
    const n = track.n;
    if (this.prevIdx > n * 0.75 && this.idx < n * 0.25) this.laps++;
    else if (this.prevIdx < n * 0.25 && this.idx > n * 0.75) this.laps--;
    this.updateProgress();

    this.syncModel(dt);
    this.emitParticles(dt);
  }

  land() {
    const wasTrick = this.trick;
    const big = this.bigAir;
    this.y = this.groundY; this.vy = 0; this.air = false;
    this.trick = false; this.trickSpin = 0; this.bigAir = false;
    if (big || this.airTime > 0.5) {
      if (this.isPlayer) { audio.play('land'); this.race.fx.addShake(0.15); }
      this.race.fx.burst(this.x, 0.3, this.z, [0x8b7355, 0xa08a6a], 8, 5, 0.4);
    }
    if (wasTrick && this.spinTime <= 0) {
      this.boost(1.1, 2);
      if (this.isPlayer) {
        audio.play('boost2');
        this.race.pop('TRICK BOOST!', 'orange');
        this.race.stat('tricks', 1);
        this.addMeter(8);
      }
    }
    this.airTime = 0;
  }

  launchFromRamp(power) {
    if (this.air) return;
    this.air = true; this.bigAir = true; this.airTime = 0;
    this.vy = power;
    this.y = Math.max(this.y, this.groundY);
    if (this.isPlayer) { audio.play('jump'); this.race.pop('JUMP! Press DRIFT for a trick!', 'yellow', 1.2); }
    else if (Math.random() < 0.6) this.trick = true;
  }

  tryTrick() {
    if (this.air && this.bigAir && !this.trick && this.spinTime <= 0) {
      this.trick = true; this.trickSpin = 0;
      if (this.isPlayer) audio.play('trick');
    }
  }

  // ---------- model ----------
  syncModel(dt) {
    const g = this.root, m = this.model;
    const hoverY = this.stats.hover ? 0.15 + Math.sin(performance.now() * 0.005) * 0.08 : 0;
    g.position.set(this.x, this.y + hoverY, this.z);
    if (this.drifting) this.visualYaw += (-this.driftDir * 0.42 - this.visualYaw) * Math.min(1, dt * 8);
    else this.visualYaw += (0 - this.visualYaw) * Math.min(1, dt * 8);
    g.rotation.y = this.heading + this.visualYaw + this.spinAngle;
    m.group.rotation.z = this.flip;
    if (this.spinTime > 0 && this.flipRate) this.flip += this.flipRate * dt; else this.flip = 0;
    // body lean
    const lean = (this.drifting ? this.driftDir * 0.1 : this.steerVis * Math.min(1, this.speed / 40) * 0.07);
    m.body.rotation.z = lean;
    m.body.rotation.x = this.air ? THREE.MathUtils.clamp(-this.vy * 0.025, -0.35, 0.35) : -Math.min(0.06, Math.max(-0.06, (this.boostTime > 0 ? 0.05 : 0)));
    if (this.trick) m.group.rotation.z = this.trickSpin;
    // wheels
    for (const w of m.wheels) {
      w.spinner.rotation.x += this.speed * dt / 0.45;
      if (w.front) w.pivot.rotation.y = -this.steerVis * 0.45;
    }
    // scale for giant mode
    const targetScale = this.superId === 'giant' ? 2.3 : 1;
    this.scale += (targetScale - this.scale) * Math.min(1, dt * 4);
    m.group.scale.setScalar(this.scale);
    // shield
    this.shield.visible = this.shieldTime > 0;
    if (this.shield.visible) {
      this.shield.rotation.y += dt * 2;
      this.shield.scale.setScalar(this.scale * (1 + Math.sin(performance.now() * 0.01) * 0.04));
      this.shield.material.opacity = this.shieldTime < 1.5 ? (Math.sin(performance.now() * 0.03) > 0 ? 0.35 : 0.1) : 0.35;
    }
    // blink during grace
    m.group.visible = !(this.graceTime > 0 && this.spinTime <= 0 && Math.sin(performance.now() * 0.04) > 0.3);
    if (this.tag) {
      const cp = this.race.camera.position;
      const dd = (cp.x - this.x) ** 2 + (cp.z - this.z) ** 2;
      this.tag.visible = dd > 100 && dd < 160 * 160;
    }
    if (this.wings) this.wings.update(performance.now() / 1000);
    if (this.tornado) { this.tornado.rotation.y += dt * 9; }
  }

  emitParticles(dt) {
    const fx = this.race.fx, m = this.model;
    const g = this.root;
    g.updateMatrixWorld(true);
    const near = this.race.nearCamera(this);
    if (!near) return;
    // drift sparks
    if (this.drifting && !this.air) {
      const col = SPARK_COLORS[this.driftLevel];
      for (const w of m.wheels) {
        if (w.front) continue;
        w.pivot.getWorldPosition(_v);
        if (Math.random() < 0.8) {
          fx.glow.spawn(_v.x, 0.3, _v.z, (Math.random() - 0.5) * 6, 2 + Math.random() * 4, (Math.random() - 0.5) * 6,
            0.25 + Math.random() * 0.2, this.driftLevel ? 0.55 : 0.35, col, { gravity: 20, drag: 0.2 });
        }
        if (Math.random() < 0.25) fx.solid.spawn(_v.x, 0.3, _v.z, 0, 1, 0, 0.5, 0.35, 0xd8d8d8, { grow: 1.2, gravity: -1, ground: false });
      }
    }
    // boost flames
    if (this.boostTime > 0 || this.superId === 'megaboost') {
      const col = this.boostKind >= 3 ? 0xd05cff : this.boostKind === 2 ? 0xff8a1a : 0x3fc8ff;
      for (const e of m.exhausts) {
        _v.copy(e); g.localToWorld(_v);
        _v2.set(-Math.sin(this.heading), 0, -Math.cos(this.heading));
        fx.glow.spawn(_v.x, _v.y, _v.z, _v2.x * 14 + (Math.random() - 0.5) * 2, Math.random() * 2, _v2.z * 14 + (Math.random() - 0.5) * 2,
          0.18 + Math.random() * 0.12, 0.7 + Math.random() * 0.4, Math.random() < 0.4 ? 0xffffaa : col, { drag: 0.05, ground: false });
      }
    }
    // flame wheels
    if (this.wheelId === 'flame' && this.speed > 25 && Math.random() < 0.6) {
      const w = m.wheels[(Math.random() * m.wheels.length) | 0];
      w.pivot.getWorldPosition(_v);
      fx.glow.spawn(_v.x, _v.y, _v.z, (Math.random() - 0.5) * 2, 2, (Math.random() - 0.5) * 2, 0.35, 0.6, Math.random() < 0.5 ? 0xff6a00 : 0xffcc00, { drag: 0.3, ground: false });
    }
    // off-road dust
    if (Math.abs(this.lateral) > HALF_W + CURB_W && this.speed > 15 && !this.air && !this.flying && Math.random() < 0.3) {
      fx.solid.spawn(this.x - Math.sin(this.heading) * 1.6, 0.2, this.z - Math.cos(this.heading) * 1.6, (Math.random() - 0.5) * 3, 1.2, (Math.random() - 0.5) * 3, 0.4, 0.28, this.race.theme.shoulder, { grow: 0.8, ground: false, gravity: -1 });
    }
    // smoke after hit
    if (this.hitSmoke > 0 && Math.random() < 0.5) {
      fx.solid.spawn(this.x, this.y + 1.2, this.z, (Math.random() - 0.5), 3, (Math.random() - 0.5), 0.7, 0.45, 0x555555, { grow: 1.2, ground: false, gravity: -2 });
    }
    // hyper rainbow trail
    if (this.superId === 'hyper' || this.superId === 'wings') {
      const side = this.superId === 'wings' ? 3.6 : 1.3 * this.scale;
      const rx = Math.cos(this.heading), rz = -Math.sin(this.heading);
      for (const sgn of [-1, 1]) {
        fx.glow.spawn(this.x + rx * side * sgn, this.y + 0.3, this.z + rz * side * sgn, 0, 0, 0, 0.6, 0.6,
          RAINBOW[(performance.now() / 60) % 6 | 0], { ground: false });
      }
    }
  }

  // ---------- items ----------
  giveItem() {
    if (this.item || this.itemRoll > 0 || this.tripleLeft > 0) return false;
    this.itemRoll = this.isPlayer ? 1.1 : 0.5;
    if (this.isPlayer) audio.play('item');
    return true;
  }

  updateItemRoll(dt) {
    if (this.itemRoll > 0) {
      this.itemRoll -= dt;
      if (this.isPlayer && Math.random() < dt * 14) audio.play('itemRoll', { volume: 0.4 });
      if (this.itemRoll <= 0) {
        this.item = this.race.rollItem(this);
        this.itemHold = 0.8 + Math.random() * 3;
      }
    }
    if (this.tripleLeft > 0) {
      this.tripleTimer -= dt;
      if (this.tripleTimer <= 0) {
        this.tripleTimer = 0.22;
        this.tripleLeft--;
        this.race.fireRocket(this, 3 - this.tripleLeft);
      }
    }
  }

  useItem() {
    if (!this.item || !this.race.started) return;
    const it = this.item;
    this.item = null;
    this.race.useItem(this, it);
  }

  // ---------- superpowers (player) ----------
  activateSuper() {
    if (!this.power || this.meter < 100 || this.superId || !this.race.started || this.finished) return;
    this.meter = 0;
    this.race.activateSuper(this, this.power);
  }

  updateSuper(dt) {
    if (!this.superId) return;
    this.superTime -= dt;
    if (this.superTime <= 0) this.race.endSuper(this);
  }

  // ---------- AI ----------
  aiInput(dt) {
    const race = this.race, track = race.track;
    const inp = { throttle: 1, brake: 0, steer: 0, drift: false, driftPressed: false };
    this.aiLaneTimer -= dt;
    if (this.aiLaneTimer <= 0) {
      this.aiLaneTimer = 1.5 + Math.random() * 3;
      this.aiLane = (Math.random() * 2 - 1) * (HALF_W - 2.5);
    }
    this.aiScan = (this.aiScan || 0) - dt;
    if (this.aiScan <= 0) { this.aiScan = 0.2; this.avoidHazards(); }
    const look = Math.round((9 + Math.max(0, this.speed) * 0.42) / 2);
    const ti = track.wrap(this.idx + look);
    track.pointAt(ti, this.aiLane, _v);
    const desired = Math.atan2(_v.x - this.x, _v.z - this.z);
    const diff = angleDiff(desired, this.heading);
    inp.steer = THREE.MathUtils.clamp(-diff * 3.2, -1, 1);
    // slow a bit on tight curves ahead
    const k = Math.abs(track.curv[track.wrap(this.idx + look + 4)]);
    if (k > 1 / 45 && this.speed > this.topSpeed * 0.82) inp.throttle = 0;
    // fake drift boosts on long bends
    if (k > 1 / 70 && this.speed > 25) {
      this.aiCurveTime += dt;
      this.aiDriftVis = true;
    } else {
      if (this.aiCurveTime > 1.6 && this.skill > 0.9) this.boost(this.aiCurveTime > 2.6 ? 1.0 : 0.6, this.aiCurveTime > 2.6 ? 2 : 1);
      this.aiCurveTime = 0;
      this.aiDriftVis = false;
    }
    // ramps: do tricks
    if (this.air && this.bigAir && Math.random() < 0.05) this.tryTrick();
    // items
    if (this.item) {
      this.itemHold -= dt;
      if (this.itemHold <= 0) {
        if (this.item !== 'shockwave' || race.nearestRacerDist(this) < 18) this.useItem();
        else this.itemHold = 0.5;
      }
    }
    return inp;
  }

  // steer the AI lane around spikes, barrels and crabs it "notices"
  avoidHazards() {
    const race = this.race, n = race.track.n;
    if (!this.aiSeen) this.aiSeen = new Map();
    const aware = this.isPlayer ? 0.95 : (race.diff.aware ?? 0.75);
    const lim = HALF_W - 1.5;
    for (const h of race.hazards) {
      const di = (h.idx - this.idx + n) % n;
      if (di < 5 || di > 32) continue;
      let lo, hi;
      if (h.kind === 'spike') { lo = h.lo; hi = h.hi; }
      else if (h.kind === 'barrel') { if (!h.ref.alive) continue; lo = h.lat - 3; hi = h.lat + 3; }
      else { if (!h.ref.alive) continue; lo = h.ref.lat - 3.5; hi = h.ref.lat + 3.5; }
      if (this.aiLane <= lo || this.aiLane >= hi) continue;
      const key = h.id;
      let seen = this.aiSeen.get(key);
      if (!seen || seen.lap !== this.laps) { seen = { lap: this.laps, dodge: Math.random() < aware }; this.aiSeen.set(key, seen); }
      if (!seen.dodge) continue;
      const a = lo - 1.2, b = hi + 1.2;
      const okA = a >= -lim, okB = b <= lim;
      let lane;
      if (okA && okB) lane = Math.abs(a - this.aiLane) < Math.abs(b - this.aiLane) ? a : b;
      else if (okA) lane = a; else if (okB) lane = b; else continue;
      this.aiLane = lane;
      this.aiLaneTimer = Math.max(this.aiLaneTimer, 1.4);
    }
  }

  aiVisuals() {
    // AI shows drift sparks on bends without changing its physics
    if (this.aiDriftVis && !this.air && this.spinTime <= 0) {
      this.drifting = false;
      const col = SPARK_COLORS[this.aiCurveTime > 2.6 ? 2 : this.aiCurveTime > 1.6 ? 1 : 0];
      if (this.race.nearCamera(this) && Math.random() < 0.5) {
        for (const w of this.model.wheels) {
          if (w.front) continue;
          w.pivot.getWorldPosition(_v);
          this.race.fx.glow.spawn(_v.x, 0.3, _v.z, (Math.random() - 0.5) * 5, 3, (Math.random() - 0.5) * 5, 0.25, 0.45, col, { gravity: 20 });
        }
      }
    }
  }

  attachWings() {
    if (this.wings) return;
    this.wings = buildWings();
    this.wings.group.position.set(0, 1.4, -0.2);
    this.model.body.add(this.wings.group);
  }
  detachWings() {
    if (!this.wings) return;
    this.wings.group.parent?.remove(this.wings.group);
    this.wings = null;
  }
  attachTornado() {
    if (this.tornado) return;
    this.tornado = buildTornado();
    this.root.add(this.tornado);
  }
  detachTornado() {
    if (!this.tornado) return;
    this.root.remove(this.tornado);
    this.tornado = null;
  }

  dispose() {
    this.race.scene.remove(this.root);
  }
}
