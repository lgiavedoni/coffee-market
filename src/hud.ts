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

  constructor(stalls: MapStall[], stores: MapStore[]) {
    this.stalls = stalls;
    this.stores = stores;
    this.canvas = document.querySelector<HTMLCanvasElement>('#minimap')!;
    this.size = 200;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = this.size * dpr;
    this.canvas.height = this.size * dpr;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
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
      const label = st.name.length > 9 ? st.name.replace('Bang & Olufsen', 'B&O') : st.name;
      const lx = Math.min(S - 18, Math.max(18, x));
      const lz = z < S / 2 ? z + 11 : z - 11;
      c.fillStyle = '#191741';
      c.fillText(label, lx, Math.min(S - 6, Math.max(6, lz)));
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
    this.el.querySelector('button')?.addEventListener('click', () => this.el.classList.toggle('open'));
    this.render();
  }

  has(id: string) {
    return this.done.has(id);
  }

  stamp(id: string) {
    if (this.done.has(id)) return;
    const s = this.stamps.find((x) => x.id === id);
    if (!s) return;
    this.done.add(id);
    localStorage.setItem(KEY, JSON.stringify([...this.done]));
    this.render();
    this.el.classList.add('flash');
    setTimeout(() => this.el.classList.remove('flash'), 900);
    this.onStamp?.(s, this.done.size, this.stamps.length);
  }

  toggle() {
    this.el.classList.toggle('open');
  }

  private render() {
    const count = this.el.querySelector('.passport-count');
    if (count) count.textContent = `${this.done.size}/${this.stamps.length}`;
    const list = this.el.querySelector('ol');
    if (!list) return;
    list.innerHTML = this.stamps
      .map((s) => `<li class="${this.done.has(s.id) ? 'done' : ''}">${s.label.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)}</li>`)
      .join('');
  }
}
