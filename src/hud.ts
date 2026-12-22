// Game HUD: a north-up minimap of the plaza (stalls, walk-in stores, you, the crowd) and the Market
// passport, a short list of things to do that collects stamps (kept between visits).
import * as THREE from 'three';

export interface MapStall {
  x: number;
  z: number;
  w: number;
  d: number;
  yaw: number;
  kind: 'shop' | 'checkout' | 'roastery';
  /** Short name on the map. */
  label: string;
}

export interface MapStore {
  id: string;
  name: string;
  door: THREE.Vector3;
  /** Facing of the shopfront (0 = looks down +z) and the floor size, to draw the shop floor. */
  yaw: number;
  width: number;
  depth: number;
}

const VIEW = { minX: -33, maxX: 33, minZ: -28, maxZ: 25 };

export class Minimap {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private size: number;
  private frame = 0;
  private stalls: MapStall[];
  private stores: MapStore[];
  visited = new Set<string>();
  /** Where the guide points: a pulsing ring. */
  target?: THREE.Vector3;
  /** A click on the map, in world coordinates. */
  onPick?: (p: THREE.Vector3) => void;

  constructor(stalls: MapStall[], stores: MapStore[]) {
    this.stalls = stalls;
    this.stores = stores;
    this.canvas = document.querySelector<HTMLCanvasElement>('#minimap')!;
    this.size = 220;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = this.size * dpr;
    this.canvas.height = this.size * dpr;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
    this.canvas.addEventListener('click', (e) => {
      const r = this.canvas.getBoundingClientRect();
      const s = this.size / (VIEW.maxX - VIEW.minX);
      const oy = (this.size - (VIEW.maxZ - VIEW.minZ) * s) / 2;
      // Measured inside the border.
      const mx = ((e.clientX - r.left - this.canvas.clientLeft) / this.canvas.clientWidth) * this.size;
      const my = ((e.clientY - r.top - this.canvas.clientTop) / this.canvas.clientHeight) * this.size;
      this.onPick?.(new THREE.Vector3(mx / s + VIEW.minX, 0, (my - oy) / s + VIEW.minZ));
    });
  }

  private px(x: number, z: number): [number, number] {
    const s = this.size / (VIEW.maxX - VIEW.minX);
    const oy = (this.size - (VIEW.maxZ - VIEW.minZ) * s) / 2;
    return [(x - VIEW.minX) * s, oy + (z - VIEW.minZ) * s];
  }

  update(player: THREE.Vector3, yaw: number, people: THREE.Vector3[]) {
    if (this.frame++ % 2) return;
    const c = this.ctx;
    const S = this.size;
    const s = S / (VIEW.maxX - VIEW.minX);
    c.clearRect(0, 0, S, S);
    // Houses around the plaza, then the plaza itself.
    c.fillStyle = '#d8d0c2';
    c.fillRect(0, 0, S, S);
    c.fillStyle = '#f7f2ea';
    const [ax, az] = this.px(-22.5, -19);
    c.fillRect(ax, az, 45 * s, 38.5 * s);
    const [gx, gz] = this.px(-3.2, 19.4);
    c.fillRect(gx, gz, 6.4 * s, 5.6 * s);
    // Walk-in shop floors behind their doors.
    for (const st of this.stores) {
      const [x, z] = this.px(st.door.x, st.door.z);
      c.save();
      c.translate(x, z);
      c.rotate(-st.yaw);
      c.fillStyle = this.visited.has(st.id) ? '#c9f0ee' : '#e3e1ff';
      c.fillRect((-st.width / 2 + 0.3) * s, -st.depth * s, (st.width - 0.6) * s, st.depth * s);
      c.restore();
    }
    // Stalls.
    for (const st of this.stalls) {
      const [x, z] = this.px(st.x, st.z);
      c.save();
      c.translate(x, z);
      c.rotate(-st.yaw);
      c.fillStyle = st.kind === 'checkout' ? '#b5302a' : st.kind === 'roastery' ? '#191741' : '#9e7349';
      c.fillRect((-st.w / 2) * s, (-st.d / 2) * s, st.w * s, st.d * s);
      if (st.kind === 'roastery') {
        c.fillStyle = '#ffc806';
        c.fillRect((-st.w / 2) * s, (st.d / 2) * s - 2, st.w * s, 2);
      }
      c.restore();
    }
    // The tree.
    const [tx, tz] = this.px(0, -1);
    c.fillStyle = '#4a5a35';
    c.beginPath();
    c.arc(tx, tz, 2.6 * s, 0, Math.PI * 2);
    c.fill();
    // Walk-in stores: a violet door marker and a short name.
    c.font = '700 9px Archivo, Roboto, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const st of this.stores) {
      const [x, z] = this.px(st.door.x, st.door.z);
      c.fillStyle = this.visited.has(st.id) ? '#0bbfbf' : '#6359ff';
      c.beginPath();
      c.arc(x, z, 4.5, 0, Math.PI * 2);
      c.fill();
      const label = st.name.replace('Bang & Olufsen', 'B&O');
      // Names sit on the shop's own floor, outside the plaza.
      const side = Math.abs(Math.sin(st.yaw)) > 0.5;
      const lx = side ? Math.min(S - 24, Math.max(18, x)) : x;
      c.fillStyle = '#191741';
      c.fillText(label, lx, side ? z + 13 : z - 14);
    }
    c.fillStyle = '#4f4f99';
    for (const st of this.stalls) {
      const [x, z] = this.px(st.x, st.z);
      const half = ((Math.abs(Math.sin(st.yaw)) * st.w + Math.abs(Math.cos(st.yaw)) * st.d) / 2) * s;
      c.fillText(st.label, x, z + half + 8);
    }
    if (this.target) {
      const [x, z] = this.px(this.target.x, this.target.z);
      const k = (performance.now() / 1400) % 1;
      c.strokeStyle = `rgba(99,89,255,${1 - k})`;
      c.lineWidth = 2.5;
      c.beginPath();
      c.arc(x, z, 5 + k * 11, 0, Math.PI * 2);
      c.stroke();
    }
    // People.
    c.fillStyle = 'rgba(25,23,65,0.35)';
    for (const p of people) {
      const [x, z] = this.px(p.x, p.z);
      c.fillRect(x - 1, z - 1, 2, 2);
    }
    // You: an arrow pointing where you face.
    const [px, pz] = this.px(player.x, player.z);
    c.save();
    c.translate(px, pz);
    c.rotate(Math.PI - yaw);
    c.fillStyle = '#ffc806';
    c.strokeStyle = '#191741';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(0, -7);
    c.lineTo(5, 5);
    c.lineTo(0, 2.5);
    c.lineTo(-5, 5);
    c.closePath();
    c.fill();
    c.stroke();
    c.restore();
  }
}

export interface Stamp {
  id: string;
  label: string;
}

const KEY = 'coffee-market.passport';

/** The Market passport: things to do in the market, stamped as you do them. */
export class Passport {
  private done: Set<string>;
  private el = document.querySelector<HTMLElement>('#passport')!;
  private stamps: Stamp[];
  onStamp?: (stamp: Stamp, count: number, total: number) => void;

  constructor(stamps: Stamp[]) {
    this.stamps = stamps;
    let saved: string[] = [];
    try {
      saved = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    } catch {
      /* start empty */
    }
    this.done = new Set(saved.filter((id) => stamps.some((s) => s.id === id)));
    this.render();
  }

  has(id: string) {
    return this.done.has(id);
  }

  get open() {
    return this.stamps.filter((s) => !this.done.has(s.id));
  }

  get progress() {
    return { count: this.done.size, total: this.stamps.length };
  }

  stamp(id: string) {
    if (this.done.has(id)) return;
    const s = this.stamps.find((x) => x.id === id);
    if (!s) return;
    this.done.add(id);
    localStorage.setItem(KEY, JSON.stringify([...this.done]));
    this.render();
    this.onStamp?.(s, this.done.size, this.stamps.length);
  }

  private render() {
    const { count, total } = this.progress;
    for (const el of document.querySelectorAll<HTMLElement>('.passport-count')) {
      el.textContent = `${count}/${total}`;
      el.style.setProperty('--p', String(count / total));
    }
    const list = this.el.querySelector('ol')!;
    list.replaceChildren(
      ...this.stamps.map((s) => {
        const li = document.createElement('li');
        li.className = this.done.has(s.id) ? 'done' : '';
        li.textContent = s.label;
        return li;
      })
    );
  }
}

/** One line that always says what to do next, with a button that walks you there. */
export class Guide {
  private el = document.querySelector<HTMLElement>('#guide')!;
  private kicker = this.el.querySelector('.guide-kicker')!;
  private title = this.el.querySelector('.guide-title')!;
  private go = this.el.querySelector<HTMLButtonElement>('#guideGo')!;
  private head = this.el.querySelector<HTMLButtonElement>('#guideHead')!;
  private shown = '';
  private hold = 0;
  /** Stamps not announced yet: on a phone the guide is hidden while a panel is open. */
  private stamps: string[] = [];

  constructor(onGo: () => void, onHead: () => void) {
    this.go.addEventListener('click', () => {
      this.go.blur(); // Enter and Space are game keys again
      onGo();
    });
    this.head.addEventListener('click', () => {
      this.head.blur();
      onHead();
    });
  }

  toggle() {
    this.head.setAttribute('aria-expanded', String(this.el.classList.toggle('open')));
  }

  /** Something was just done: say so for a moment before the next stop comes up. */
  stamped(label: string) {
    this.stamps.push(label);
  }

  set(title: string, state: 'go' | 'walking' | 'here' | 'done') {
    if (performance.now() < this.hold) return;
    if (this.stamps.length && this.el.getClientRects().length) {
      this.hold = performance.now() + 2400;
      this.show('Stamped', this.stamps.shift()!, false, false);
      this.el.classList.add('flash');
      setTimeout(() => this.el.classList.remove('flash'), 900);
      return;
    }
    this.show({ go: 'Next stop', walking: 'On the way', here: "You're here", done: 'All done' }[state], title, state === 'go' || state === 'walking', state === 'walking');
  }

  private show(kicker: string, title: string, canGo: boolean, walking: boolean) {
    const key = `${kicker}|${title}|${canGo}|${walking}`;
    if (key === this.shown) return;
    this.shown = key;
    this.kicker.textContent = kicker;
    this.title.textContent = title;
    this.go.hidden = !canGo;
    this.go.classList.toggle('stop', walking);
    this.go.querySelector('.go-label')!.textContent = walking ? 'Stop' : 'Take me there';
  }
}
