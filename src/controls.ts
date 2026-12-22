// Keyboard and mouse: WASD to walk (Shift to run), mouse to orbit the camera (pointer lock after a
// click, or drag when not locked), wheel to zoom. Fingers are handled in touch.ts, which fills in `stick`
// and adds to the mouse movement. Third-person player movement and an orbit camera that stays out of walls
// and above the ground.
import * as THREE from 'three';
import type { Character } from './character.ts';
import type { Colliders } from './collision.ts';
import { angleDelta, clamp, damp } from './util.ts';

export class Input {
  readonly keys = new Set<string>();
  private pressedQueue: string[] = [];
  dx = 0;
  dy = 0;
  wheel = 0;
  locked = false;
  private dragging = false;
  /** On a phone or tablet (set by touch.ts). */
  touch = false;
  /** The walking stick: -1..1 each way, y is forward; zero when no thumb is on it. */
  readonly stick = { x: 0, y: 0 };
  /** Off while a panel with form fields is open. */
  enabled = true;
  readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const typing = (e: Event) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    };
    window.addEventListener('keydown', (e) => {
      if (typing(e)) {
        // Esc leaves the field; a second Esc closes the panel, so a half-filled address is not lost by accident.
        if (e.code === 'Escape') (e.target as HTMLElement).blur();
        return;
      }
      // Enter and Space on a focused button press that button; they are not game keys then.
      const t = e.target as HTMLElement | null;
      if ((e.code === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter') && t && ['BUTTON', 'A', 'SUMMARY'].includes(t.tagName)) return;
      // Inside a panel Tab moves between its fields and buttons; elsewhere it is the basket key.
      if (e.code === 'Tab' && t?.closest?.('#panel')) return;
      if (e.code === 'Tab') e.preventDefault();
      if (!e.repeat) this.pressedQueue.push(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      document.body.classList.toggle('locked', this.locked);
    });
    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0 || e.button === 2) this.dragging = true;
    });
    window.addEventListener('mouseup', () => (this.dragging = false));
    window.addEventListener('mousemove', (e) => {
      if (this.locked || this.dragging) {
        this.dx += e.movementX;
        this.dy += e.movementY;
      }
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.wheel += Math.sign(e.deltaY) * Math.min(3, Math.abs(e.deltaY) / 60);
    }, { passive: false });
  }

  lock() {
    if (!this.locked && !this.touch) this.canvas.requestPointerLock?.()?.catch?.(() => {});
  }

  unlock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /** Keys pressed since the last call (each press once). */
  pressed(): string[] {
    const q = this.pressedQueue;
    this.pressedQueue = [];
    return q;
  }

  down(...codes: string[]) {
    return this.enabled && codes.some((c) => this.keys.has(c));
  }

  consumeMouse() {
    const r = { dx: this.dx, dy: this.dy, wheel: this.wheel };
    this.dx = this.dy = this.wheel = 0;
    return r;
  }
}

/** Speeds in m/s: you start walking, speed up to a jog the longer you hold a direction, Shift sprints. */
export const WALK = 2.1;
export const JOG = 3.9;
export const RUN = 6.2;

export class Player {
  readonly pos = new THREE.Vector3(0, 0, 14);
  readonly vel = new THREE.Vector3();
  yaw = Math.PI;
  turnRate = 0;
  speed = 0;
  /** How long a direction has been held (s): drives the walk → jog → run ramp. */
  private held = 0;
  character: Character;
  /** Scripted walking for tests and the "walk me to the checkout" button: a point to walk to. */
  get autoTarget() {
    return this.auto;
  }
  set autoTarget(v: THREE.Vector3 | undefined) {
    this.auto = v;
    this.autoStuck = -1; // grace period while accelerating
    this.autoBest = Infinity;
    this.route = [];
    this.arrive = undefined;
    this.facing = undefined;
  }
  private auto?: THREE.Vector3;
  private autoStuck = -1;
  /** Closest we got to `auto` so far: jogging on the spot against someone is being stuck too. */
  private autoBest = Infinity;
  /** The rest of a planned route (path.ts) after `auto`, and what happens at its end. */
  private route: THREE.Vector3[] = [];
  private planned = false;
  private arrive?: { face?: THREE.Vector3; done?: () => void; blocked?: () => void };
  private facing?: THREE.Vector3;

  /** Walk a planned route; at the end turn towards `face`, then call `done`. Any walking key stops it. */
  follow(points: THREE.Vector3[], then: { face?: THREE.Vector3; done?: () => void; blocked?: () => void } = {}) {
    this.autoTarget = points[0];
    this.planned = true;
    this.route = points.slice(1);
    this.arrive = then;
  }

  /** Turn on the spot to look at a point. */
  turnTo(p: THREE.Vector3) {
    this.facing = p;
  }

  /** Walking or turning by itself: the camera comes along (CameraRig.follow). */
  get guided() {
    return (!!this.auto && this.planned) || !!this.facing;
  }

  constructor(character: Character) {
    this.character = character;
  }

  update(dt: number, input: Input, cameraYaw: number, colliders: Colliders, others: THREE.Vector3[]) {
    let ix = 0;
    let iz = 0;
    if (input.down('KeyW', 'ArrowUp')) iz += 1;
    if (input.down('KeyS', 'ArrowDown')) iz -= 1;
    if (input.down('KeyD', 'ArrowRight')) ix += 1;
    if (input.down('KeyA', 'ArrowLeft')) ix -= 1;
    const run = input.down('ShiftLeft', 'ShiftRight');
    // The walking stick: how far it is pushed sets the speed; the run needs it at the rim.
    const push = input.enabled ? Math.min(1, Math.hypot(input.stick.x, input.stick.y)) : 0;
    const stick = !ix && !iz && push > 0.15;
    if (stick) {
      ix = input.stick.x;
      iz = input.stick.y;
    }
    this.held = (ix || iz) && (!stick || push > 0.85) ? this.held + dt : 0;
    // Camera-relative: forward is away from the camera.
    const fx = -Math.sin(cameraYaw);
    const fz = -Math.cos(cameraYaw);
    const rx = Math.cos(cameraYaw);
    const rz = -Math.sin(cameraYaw);
    let wx = fx * iz + rx * ix;
    let wz = fz * iz + rz * ix;
    // Keep holding: walk → jog after ~1.5 s → run after ~4 s. Shift sprints straight away.
    const ease = (a: number, b: number) => {
      const k = Math.min(1, Math.max(0, (this.held - a) / (b - a)));
      return k * k * (3 - 2 * k);
    };
    let target = run ? RUN : WALK + (JOG - WALK) * ease(0.5, 1.6) + (RUN - JOG) * 0.85 * ease(3.0, 4.2);
    if (stick) target = 0.8 + (JOG - 0.8) * Math.min(1, (push - 0.15) / 0.75) + (RUN - JOG) * ease(0.9, 2.2);
    if (ix || iz) this.autoTarget = undefined;
    if (!this.auto) this.planned = false;
    // Next corner of a planned route.
    while (this.auto && this.route.length && Math.hypot(this.auto.x - this.pos.x, this.auto.z - this.pos.z) < 0.55) {
      this.auto = this.route.shift();
      this.autoBest = Infinity;
    }
    if (this.autoTarget && !(ix || iz)) {
      wx = this.autoTarget.x - this.pos.x;
      wz = this.autoTarget.z - this.pos.z;
      const d = Math.hypot(wx, wz);
      // Steer around the tree in the middle rather than into it.
      const tx = this.pos.x;
      const tz = this.pos.z + 1;
      const td = Math.hypot(tx, tz);
      if (!this.planned && td < 4.8 && d > 1) {
        // Tangent around the tree on the side that leads towards the target, plus a little outward push.
        const side = Math.sign(-(wx / d) * tz + (wz / d) * tx) || 1;
        wx = wx / d + (-tz / td) * side * 1.1 + (tx / td) * (td < 3.8 ? 0.6 : 0);
        wz = wz / d + (tx / td) * side * 1.1 + (tz / td) * (td < 3.8 ? 0.6 : 0);
      }
      // Give up if blocked for a while (a stall or a crowd in the way).
      // A planned route only runs straight legs, so not getting closer counts as blocked as well.
      const closer = d < this.autoBest - 0.05;
      if (closer) this.autoBest = d;
      this.autoStuck = this.speed < 0.25 || (this.planned && !closer) ? this.autoStuck + dt : Math.min(this.autoStuck, 0);
      // Someone stands on the very spot: next to them is close enough.
      const near = this.planned && !this.route.length && d < 1.2 && this.autoStuck > 0.4;
      if (this.autoStuck > 1.5 && !near) {
        const blocked = this.arrive?.blocked;
        this.autoTarget = undefined;
        blocked?.();
      } else if (d < 0.25 || near) {
        const end = this.arrive;
        this.autoTarget = undefined;
        this.facing = end?.face;
        end?.done?.();
      }
      target = d < 1 && !this.route.length ? WALK * Math.max(0.3, d) : RUN * 0.8;
    }
    const len = Math.hypot(wx, wz);
    if (len > 0) {
      wx /= len;
      wz /= len;
    } else target = 0;
    const accel = target > this.speed ? (run ? 7 : 9) : 12;
    this.vel.x = damp(this.vel.x, wx * target, accel, dt);
    this.vel.z = damp(this.vel.z, wz * target, accel, dt);
    const before = this.pos.clone();
    this.pos.addScaledVector(this.vel, dt);
    for (const o of others) {
      const dx = this.pos.x - o.x;
      const dz = this.pos.z - o.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.6 && d > 1e-4) {
        this.pos.x = o.x + (dx / d) * 0.6;
        this.pos.z = o.z + (dz / d) * 0.6;
      }
    }
    colliders.resolve(this.pos, 0.3);
    const moved = Math.hypot(this.pos.x - before.x, this.pos.z - before.z) / Math.max(dt, 1e-4);
    this.speed = Math.min(moved, Math.hypot(this.vel.x, this.vel.z) + 0.01);
    if (this.speed > 0.08 && (len > 0 || this.autoTarget)) {
      const want = Math.atan2(this.vel.x, this.vel.z);
      const d = angleDelta(this.yaw, want);
      const step = d * Math.min(1, dt * 10);
      this.yaw += step;
      this.turnRate = step / Math.max(dt, 1e-4);
    } else if (this.facing) {
      const d = angleDelta(this.yaw, Math.atan2(this.facing.x - this.pos.x, this.facing.z - this.pos.z));
      const step = d * Math.min(1, dt * 6);
      this.yaw += step;
      this.turnRate = step / Math.max(dt, 1e-4);
      if (Math.abs(d) < 0.03) this.facing = undefined;
    } else this.turnRate = damp(this.turnRate, 0, 8, dt);
    this.character.root.position.copy(this.pos);
    this.character.root.rotation.y = this.yaw;
  }

  forward() {
    return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }
}

export class CameraRig {
  yaw = 0;
  pitch = 0.2;
  distance = 4.2;
  private zoom = 4.2;
  private softDist = 4.2;
  private target = new THREE.Vector3();
  private actualDist = 4.2;
  readonly camera: THREE.PerspectiveCamera;
  private ray = new THREE.Vector3();
  /** Disable for scripted views (debug hooks / screenshots). */
  manual = false;
  /** Player speed (m/s), set by the game each frame: the view widens a little as you speed up. */
  speed = 0;
  /** Set by the game: a finger is turning the camera, so it should not turn by itself. */
  looking = false;
  /** Set by the game while you are walked somewhere: come round behind this heading (the player's yaw). */
  follow?: number;
  private followHold = 0;
  /** Step to the side (m) so your own back doesn't hide what you are looking at. */
  shoulder = 0;
  private side = 0;
  private fov = 55;

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
  }

  snap(focus: THREE.Vector3) {
    this.target.copy(focus).add(new THREE.Vector3(0, 1.5, 0));
  }

  update(dt: number, input: Input, focus: THREE.Vector3, colliders: Colliders) {
    if (this.manual) return;
    // An upright phone would see a narrow slice of the market: widen until about 42° fit across.
    const base = Math.max(55, Math.min(72, (2 * Math.atan(Math.tan((21 * Math.PI) / 180) / this.camera.aspect) * 180) / Math.PI));
    const wantFov = base + Math.min(1, Math.max(0, (this.speed - WALK) / (RUN - WALK))) * 9;
    this.fov = damp(this.fov, wantFov, 4, dt);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
    const m = input.consumeMouse();
    if (input.enabled) {
      this.yaw -= m.dx * 0.0026;
      this.pitch = clamp(this.pitch + m.dy * 0.0022, -0.25, 1.25);
      this.zoom = clamp(this.zoom * (1 + m.wheel * 0.12), 1.4, 11);
    }
    // Looking around by hand wins over following for a moment.
    this.followHold = m.dx || m.dy ? 1.2 : Math.max(0, this.followHold - dt);
    if (this.follow !== undefined && !this.followHold && !this.looking) this.yaw += angleDelta(this.yaw, this.follow + Math.PI) * (1 - Math.exp(-2.6 * dt));
    // One thumb is enough: pushing the stick sideways also brings the camera round.
    const { x: sx, y: sy } = input.stick;
    if (input.enabled && !this.looking) this.yaw -= sx * Math.abs(sx) * (sy < 0 ? 1 + 0.6 * sy : 1) * 0.9 * dt;
    this.distance = damp(this.distance, this.zoom, 10, dt);
    const goal = focus.clone().add(new THREE.Vector3(0, 1.52, 0));
    this.side = damp(this.side, this.shoulder, 4, dt);
    if (this.side > 0.01) {
      const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      goal.addScaledVector(right, Math.max(0, Math.min(this.side, colliders.raycast(goal, right, this.side + 0.35, 'solid') - 0.35)));
    }
    this.target.x = damp(this.target.x, goal.x, 14, dt);
    this.target.y = damp(this.target.y, goal.y, 8, dt);
    this.target.z = damp(this.target.z, goal.z, 14, dt);
    const cp = Math.cos(this.pitch);
    this.ray.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp).normalize();
    // Pull in when something is between the player and the camera; ease back out. A doorway (a soft,
    // camera-only blocker) is an opening, so the camera may glide through it instead of jumping.
    const free = colliders.raycast(this.target, this.ray, this.distance + 0.3, 'solid') - 0.3;
    const soft = colliders.raycast(this.target, this.ray, this.distance + 0.3, 'soft') - 0.3;
    this.softDist = damp(this.softDist, soft, 6, dt);
    const want = Math.max(0.6, Math.min(this.distance, free, this.softDist));
    this.actualDist = want < this.actualDist ? want : damp(this.actualDist, want, 3, dt);
    const pos = this.target.clone().addScaledVector(this.ray, this.actualDist);
    pos.y = Math.max(0.3, Math.min(pos.y, colliders.ceilingAt(pos.x, pos.z), colliders.ceilingAt(this.target.x, this.target.z)));
    this.camera.position.copy(pos);
    this.camera.lookAt(this.target.x, this.target.y - 0.05 + Math.max(0, -this.pitch) * 0.6, this.target.z);
  }
}
