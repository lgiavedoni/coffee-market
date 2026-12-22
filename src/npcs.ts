// People in the market, dressed after the "05 · The people" designs: staff by role (barista at the wooden
// stalls, crew at the commercetools Roastery, cashier at the till), named shoppers with their own habits,
// a few anonymous shoppers in winter neutrals, coffee drinkers at the tables, and a runner in shorts.
import * as THREE from 'three';
import { Character, type Outfit } from './character.ts';
import type { Colliders } from './collision.ts';
import { angleDelta, rng } from './util.ts';

const SKIN = [0xf1c8a8, 0xe0ac86, 0xc68a62, 0x9a6544, 0x6e452c, 0xf5d3bc, 0xd29c74, 0xe8b896];
const HAIR = [0x2a1d14, 0x3d2a1c, 0x5a3c22, 0x1a1512, 0x8a6a4a, 0xb08a5a, 0x6b6b6b];
// Winter neutrals only: brand colours are kept for staff and the one bright shopper.
const JACKETS = [0x1f2f4a, 0x3d3d42, 0xb98e5f, 0xcfc4b0, 0x4a5a35, 0x6e1f22, 0x8a8f96, 0x5a3d2a, 0x2b2b2e];
const PANTS = [0x1e2836, 0x161616, 0x3d3d42, 0x3a2c22, 0x2a3442];
const BOOTS = [0x3a2618, 0x1a1512, 0x5a3a22, 0x2a2420];
const KNITS = [0xd9ccb4, 0xb5522b, 0x8a2a3a, 0x2f5a46, 0x9a9a9a, 0x3a4a6a, 0xe8e2d6];

/** An anonymous shopper in winter neutrals. */
export function randomOutfit(seed: number, extra: Partial<Outfit> = {}): Outfit {
  const r = rng(seed);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const hatRoll = r();
  const coatRoll = r();
  return {
    skin: pick(SKIN),
    hair: pick(HAIR),
    jacket: pick(JACKETS),
    pants: pick(PANTS),
    boots: pick(BOOTS),
    scarf: r() < 0.75 ? pick(KNITS) : undefined,
    hat: hatRoll < 0.45 ? 'beanie' : hatRoll < 0.55 ? 'flatcap' : 'none',
    hatColor: pick(KNITS),
    coat: coatRoll < 0.4 ? 'puffer' : coatRoll < 0.65 ? 'long' : 'jacket',
    longHair: r() < 0.35,
    height: 0.93 + r() * 0.12,
    build: 0.92 + r() * 0.16,
    ...extra,
  };
}

/** Skin, hair and size vary per person; the clothes are the look. */
function person(seed: number) {
  const r = rng(seed);
  return { skin: SKIN[Math.floor(r() * SKIN.length)], hair: HAIR[Math.floor(r() * HAIR.length)], height: 0.94 + r() * 0.1, build: 0.94 + r() * 0.12, longHair: r() < 0.35 };
}

export type StaffRole = 'barista' | 'roastery' | 'cashier' | 'clerk';

export const STAFF: Record<StaffRole, (seed: number) => Outfit> = {
  barista: (seed) => ({ ...person(seed), jacket: 0xb3a68f, coat: 'jacket', pants: 0x2a3442, boots: 0x3a2618, apron: 0x4a5a35, hat: 'beanie', hatColor: 0xb5522b }),
  roastery: (seed) => ({ ...person(seed), jacket: 0x191741, coat: 'puffer', pants: 0x3d3d42, boots: 0x1a1512, hat: 'beanie', hatColor: 0xffc806, scarf: 0x0bbfbf, patch: true }),
  clerk: (seed) => ({ ...person(seed), jacket: 0x1d1d22, coat: 'jacket', pants: 0x1d1d22, boots: 0x111111, hat: 'none', glasses: seed % 2 === 0 }),
  cashier: (seed) => ({ ...person(seed), jacket: 0xcfc3a8, coat: 'jacket', pants: 0x2b2b2e, boots: 0x1a1512, hat: 'flatcap', hatColor: 0x3d3d42, scarf: 0x8c1d18, glasses: true }),
};

/** The named shoppers, as drawn on the design board. */
export const SHOPPERS = {
  commuter: (): Outfit => ({ skin: 0xf5d3bc, hair: 0x5a3c22, longHair: true, jacket: 0xb98e5f, coat: 'long', pants: 0x161616, boots: 0x1a1512, hat: 'none', scarf: 0x8a8f96, bag: true }),
  grandpa: (): Outfit => ({ skin: 0xe8b896, hair: 0xc6c2bc, jacket: 0x3d3d42, coat: 'long', pants: 0x4a4a50, boots: 0x2a2420, hat: 'flatcap', hatColor: 0x7c6a55, scarf: 0x6e1f22, glasses: true, cane: true, height: 0.97 }),
  bright: (): Outfit => ({ skin: 0x6e452c, hair: 0x1a1512, jacket: 0x6359ff, coat: 'puffer', pants: 0x2a3442, boots: 0xf7f2ea, hat: 'bobble', hatColor: 0xffc806, pompom: 0x0bbfbf, gloves: 0x0bbfbf, basket: true }),
  kid: (): Outfit => ({ skin: 0xd29c74, hair: 0x3d2a1c, jacket: 0x0badaa, coat: 'puffer', pants: 0x0a948f, boots: 0xb5302a, hat: 'earmuffs', hatColor: 0xffc806, cup: true, kid: true }),
  student: (): Outfit => ({ skin: 0xffdbc4, hair: 0xb08a5a, longHair: true, jacket: 0x8fa08a, coat: 'hoodie', pants: 0x2a3442, boots: 0xe0ddd6, hat: 'none', headphones: true, backpack: 0x6359ff }),
  tourist: (): Outfit => ({ skin: 0xf1c8a8, hair: 0xb08a5a, jacket: 0xb5302a, coat: 'puffer', pants: 0x3a2c22, boots: 0x5a3a22, hat: 'cap', hatColor: 0x2f4258, camera: true, backpack: 0x2f4258 }),
  runner: (): Outfit => ({ skin: 0x9a6544, hair: 0x1a1512, jacket: 0x0bbfbf, coat: 'jacket', pants: 0x191741, shorts: true, boots: 0xf7f2ea, hat: 'headband', hatColor: 0xffc806, build: 0.95 }),
};

interface Vendor {
  character: Character;
  home: THREE.Vector3;
  facing: number;
  stallId: string;
}

interface Shopper {
  character: Character;
  pos: THREE.Vector3;
  yaw: number;
  target: THREE.Vector3;
  wait: number;
  speed: number;
  /** How long they linger at a spot, relative to everyone else. */
  linger: number;
  stuck: number;
  lookAt?: THREE.Vector3;
  kind?: 'runner' | 'tourist';
  /** Walk with this shopper instead of choosing spots (the child follows a parent). */
  leader?: Shopper;
  flash: number;
}

/** The runner's lap: a ring around the tree, clear of stalls, lamps and tables. */
const LAP = { x: 0, z: -1, r: 9.2 };

export class Crowd {
  readonly group = new THREE.Group();
  readonly vendors: Vendor[] = [];
  readonly shoppers: Shopper[] = [];
  private sippers: { character: Character; look: THREE.Vector3 }[] = [];
  private spots: { pos: THREE.Vector3; look?: THREE.Vector3 }[] = [];
  private r = rng(99);

  addVendor(stallId: string, spot: THREE.Object3D, role: StaffRole, seed: number) {
    const c = new Character(STAFF[role](seed));
    const home = spot.getWorldPosition(new THREE.Vector3());
    const q = spot.getWorldQuaternion(new THREE.Quaternion());
    const facing = new THREE.Euler().setFromQuaternion(q, 'YXZ').y;
    c.root.position.copy(home);
    c.root.rotation.y = facing;
    this.group.add(c.root);
    this.vendors.push({ character: c, home, facing, stallId });
  }

  addSpot(pos: THREE.Vector3, look?: THREE.Vector3) {
    this.spots.push({ pos: pos.clone(), look: look?.clone() });
  }

  private spawn(outfit: Outfit, colliders: Colliders, opts: Partial<Pick<Shopper, 'speed' | 'linger' | 'kind' | 'leader'>> = {}, near?: THREE.Vector3): Shopper {
    const c = new Character(outfit);
    const base = near ?? this.spots[Math.floor(this.r() * this.spots.length)].pos;
    const pos = base.clone().add(new THREE.Vector3((this.r() - 0.5) * (near ? 0.8 : 2), 0, (this.r() - 0.5) * (near ? 0.8 : 2)));
    colliders.resolve(pos, 0.3);
    c.root.position.copy(pos);
    this.group.add(c.root);
    const s: Shopper = { character: c, pos, yaw: this.r() * 6, target: pos.clone(), wait: this.r() * 4, speed: 1.15 + this.r() * 0.35, linger: 1, stuck: 0, flash: 0, ...opts };
    this.shoppers.push(s);
    return s;
  }

  /** Everyone on the plaza: the named shoppers, a parent with their child, anonymous shoppers, the runner. */
  populate(colliders: Colliders) {
    this.spawn(SHOPPERS.commuter(), colliders, { speed: 1.55, linger: 0.5 });
    this.spawn(SHOPPERS.grandpa(), colliders, { speed: 0.75, linger: 1.8 });
    this.spawn(SHOPPERS.bright(), colliders, { speed: 1.25 });
    this.spawn(SHOPPERS.student(), colliders, { speed: 1.35 });
    this.spawn(SHOPPERS.tourist(), colliders, { speed: 1.15, linger: 1.4, kind: 'tourist' });
    const parent = this.spawn(randomOutfit(911, { basket: true, coat: 'long', jacket: 0x1f2f4a, hat: 'beanie', hatColor: 0xd9ccb4, scarf: 0xb5522b }), colliders, { speed: 1.05, linger: 1.3 });
    this.spawn(SHOPPERS.kid(), colliders, { leader: parent }, parent.pos);
    for (const seed of [521, 538, 555]) this.spawn(randomOutfit(seed, { basket: seed % 2 === 1, cup: seed % 2 === 0 }), colliders);
    const runner = this.spawn(SHOPPERS.runner(), colliders, { kind: 'runner', speed: 3.0 });
    runner.pos.set(LAP.x + LAP.r, 0, LAP.z);
  }

  addSipper(pos: THREE.Vector3, look: THREE.Vector3, seed: number) {
    const c = new Character(randomOutfit(seed, { cup: true, basket: false }));
    c.root.position.copy(pos);
    c.root.rotation.y = Math.atan2(look.x - pos.x, look.z - pos.z);
    this.group.add(c.root);
    this.sippers.push({ character: c, look: look.clone().setY(1.2) });
  }

  positions(): THREE.Vector3[] {
    return [...this.shoppers.map((s) => s.pos), ...this.sippers.map((s) => s.character.root.position)];
  }

  wave(stallId: string) {
    this.vendors.find((v) => v.stallId === stallId)?.character.waveHello();
  }

  /** The runner, if he is within `dist` of `p` (for his line when you press E). */
  runnerNear(p: THREE.Vector3, dist: number) {
    const s = this.shoppers.find((x) => x.kind === 'runner');
    return s && s.pos.distanceTo(p) < dist ? s : undefined;
  }

  /** Nobody stands between the camera and the player: whoever steps in there is not drawn meanwhile. */
  clearView(camera: THREE.Vector3, player: THREE.Vector3) {
    const dx = player.x - camera.x;
    const dz = player.z - camera.z;
    const len = Math.hypot(dx, dz) || 1;
    for (const { character } of [...this.shoppers, ...this.sippers]) {
      const p = character.root.position;
      const along = ((p.x - camera.x) * dx + (p.z - camera.z) * dz) / len;
      const beside = Math.abs((p.x - camera.x) * dz - (p.z - camera.z) * dx) / len;
      // A little wider to come back than to go, so nobody flickers at the edge.
      const w = character.root.visible ? 0.45 : 0.6;
      character.root.visible = !(along > -0.3 && along < len - 0.25 && beside < w);
    }
  }

  /** A point on the runner's lap where someone at `from`, walking at `speed`, gets just before they do. */
  runnerMeet(from: THREE.Vector3, speed: number): THREE.Vector3 | undefined {
    const s = this.shoppers.find((x) => x.kind === 'runner');
    if (!s) return undefined;
    const a0 = Math.atan2(s.pos.z - LAP.z, s.pos.x - LAP.x);
    const p = new THREE.Vector3();
    for (let lead = 0.4; lead < Math.PI * 2; lead += 0.1) {
      p.set(LAP.x + Math.cos(a0 + lead) * LAP.r, 0, LAP.z + Math.sin(a0 + lead) * LAP.r);
      if ((Math.hypot(p.x - from.x, p.z - from.z) * 1.15) / speed + 1.2 < (lead * LAP.r) / s.speed) break;
    }
    // A step to the outside, so they can pass.
    return p.sub(new THREE.Vector3(LAP.x, 0, LAP.z)).multiplyScalar(1 + 1 / LAP.r).add(new THREE.Vector3(LAP.x, 0, LAP.z));
  }

  /** Debug/screenshots: stand every shopper in a row facing +z, and stop them walking. */
  frozen = false;
  lineup(x0: number, z: number, gap: number) {
    this.frozen = true;
    this.shoppers.forEach((s, i) => {
      s.pos.set(x0 + i * gap, 0, z);
      s.yaw = 0;
      s.lookAt = undefined;
    });
  }

  update(dt: number, player: THREE.Vector3, colliders: Colliders) {
    const head = player.clone().setY(1.55);
    if (this.frozen) {
      for (const v of this.vendors) v.character.update(dt, 0, 0);
      for (const s of this.shoppers) {
        s.character.root.position.copy(s.pos);
        s.character.root.rotation.y = s.yaw;
        s.character.update(dt, 0, 0);
      }
      return;
    }
    for (const v of this.vendors) {
      const near = v.home.distanceTo(player) < 6;
      v.character.update(dt, 0, 0, near ? head : undefined);
    }
    for (const s of this.sippers) s.character.update(dt, 0, 0, s.look);

    for (const s of this.shoppers) {
      let speed = 0;
      let turn = 0;
      let wantSpeed = s.speed;
      let moving = s.wait <= 0;
      if (s.kind === 'runner') {
        // Jog laps around the tree, counter-clockwise.
        const a = Math.atan2(s.pos.z - LAP.z, s.pos.x - LAP.x) + 0.45;
        s.target.set(LAP.x + Math.cos(a) * LAP.r, 0, LAP.z + Math.sin(a) * LAP.r);
        s.wait = 0;
        moving = true;
      } else if (s.leader) {
        // Stay at the leader's side, a little behind; look where they look.
        const l = s.leader;
        const off = new THREE.Vector3(-0.55, 0, -0.35).applyAxisAngle(THREE.Object3D.DEFAULT_UP, l.yaw);
        s.target.copy(l.pos).add(off);
        const d = s.target.distanceTo(s.pos);
        s.lookAt = l.wait > 0 ? l.lookAt : undefined;
        moving = d > 0.3;
        s.wait = moving ? 0 : 1;
        wantSpeed = Math.min(2.0, 0.6 + d * 1.4);
      } else if (s.wait > 0) {
        s.wait -= dt;
        if (s.wait <= 0) {
          const spot = this.spots[Math.floor(this.r() * this.spots.length)];
          s.target.copy(spot.pos).add(new THREE.Vector3((this.r() - 0.5) * 1.2, 0, (this.r() - 0.5) * 0.6));
          s.lookAt = spot.look;
          s.stuck = 0;
        }
        moving = false;
      }
      if (moving) {
        const dx = s.target.x - s.pos.x;
        const dz = s.target.z - s.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.3 && !s.leader && s.kind !== 'runner') {
          s.wait = (4 + this.r() * 9) * s.linger;
        } else if (d > 1e-3) {
          // Seek, with a sideways nudge so people go around the tree rather than into it.
          let wx = dx / d;
          let wz = dz / d;
          const tx = s.pos.x;
          const tz = s.pos.z + 1;
          const td = Math.hypot(tx, tz);
          if (td < 4.4) {
            const side = Math.sign(-wx * tz + wz * tx) || 1;
            wx += (-tz / td) * side * 0.9 + (tx / td) * (td < 3.6 ? 0.5 : 0);
            wz += (tx / td) * side * 0.9 + (tz / td) * (td < 3.6 ? 0.5 : 0);
            const l = Math.hypot(wx, wz);
            wx /= l;
            wz /= l;
          }
          speed = s.kind === 'runner' ? wantSpeed : wantSpeed * Math.min(1, d / 0.8 + 0.3);
          const before = s.pos.clone();
          s.pos.x += wx * speed * dt;
          s.pos.z += wz * speed * dt;
          // Keep a little distance from others and the player (a child may stay close to the parent).
          for (const o of this.shoppers) {
            if (o === s || o === s.leader || o.leader === s) continue;
            this.separate(s.pos, o.pos);
          }
          this.separate(s.pos, player);
          colliders.resolve(s.pos, s.character.outfit.kid ? 0.22 : 0.3);
          const moved = s.pos.distanceTo(before) / Math.max(dt, 1e-4);
          s.stuck = moved < speed * 0.3 ? s.stuck + dt : 0;
          if (s.stuck > 1.5 && !s.leader && s.kind !== 'runner') s.wait = 0.5 + this.r();
          speed = moved;
          const want = Math.atan2(s.pos.x - before.x, s.pos.z - before.z);
          if (moved > 0.1) {
            const step = angleDelta(s.yaw, want) * Math.min(1, dt * 6);
            s.yaw += step;
            turn = step / Math.max(dt, 1e-4);
          }
        }
      }
      if (!moving && s.lookAt) {
        const want = Math.atan2(s.lookAt.x - s.pos.x, s.lookAt.z - s.pos.z);
        s.yaw += angleDelta(s.yaw, want) * Math.min(1, dt * 3);
      }
      // The tourist takes a photo now and then while standing still.
      if (s.kind === 'tourist' && s.character.flash) {
        s.flash = Math.max(0, s.flash - dt);
        if (!moving && s.flash <= 0 && this.r() < dt * 0.25) s.flash = 0.09;
        s.character.flash.visible = s.flash > 0;
      }
      s.character.root.position.copy(s.pos);
      s.character.root.rotation.y = s.yaw;
      s.character.update(dt, speed, turn, !moving && s.lookAt ? s.lookAt.clone().setY(1.1) : undefined);
    }
  }

  private separate(p: THREE.Vector3, o: THREE.Vector3) {
    const ox = p.x - o.x;
    const oz = p.z - o.z;
    const od = Math.hypot(ox, oz);
    if (od < 0.65 && od > 1e-4) {
      p.x += (ox / od) * (0.65 - od) * 0.5;
      p.z += (oz / od) * (0.65 - od) * 0.5;
    }
  }
}
