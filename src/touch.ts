// Phones and tablets: a walking stick for the left thumb, look-around for any other finger, a button that
// does what E does, and taps on products. Each finger is followed by its pointer id, so walking and
// looking work at the same time.
import type { Input } from './controls.ts';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
/** How far the thumb travels for full speed (px). */
const REACH = 52;
/** A touch shorter and stiller than this is a tap. */
const TAP_MS = 350;
const TAP_PX = 12;

interface Finger {
  id: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  at: number;
  moved: boolean;
}

interface Hooks {
  /** A tap on the 3D view, in CSS pixels. */
  onTap(x: number, y: number): void;
  /** The action button, or a tap on the label over a product. */
  onAction(): void;
  /** Called once, when the first finger (or a phone) shows up. */
  onEnable(): void;
}

/** Run `fn` when a finger lifts off the element. Works while another finger holds the stick (no `click`
 * event is sent then), and never leaves a late click for whatever opens underneath. */
function press(el: HTMLElement, fn: () => void) {
  el.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  el.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'mouse') return;
    const r = el.getBoundingClientRect();
    if (e.clientX >= r.left - 12 && e.clientX <= r.right + 12 && e.clientY >= r.top - 12 && e.clientY <= r.bottom + 12) fn();
  });
  el.addEventListener('click', fn); // mouse, keyboard and screen readers
}

export class TouchControls {
  private walk?: Finger;
  private look?: Finger;
  private pad = $('#pad');
  private knob = $('#pad .knob');
  private action = $<HTMLButtonElement>('#action');
  private input: Input;
  private hooks: Hooks;
  private used = { walk: false, look: false };

  constructor(canvas: HTMLCanvasElement, input: Input, hooks: Hooks) {
    this.input = input;
    this.hooks = hooks;
    if (window.matchMedia('(hover: none) and (pointer: coarse)').matches) this.enable();
    // No scrolling, zooming, long-press menu or emulated mouse events from fingers on the 3D view.
    canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => this.down(e, canvas));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e, true));
    canvas.addEventListener('pointercancel', (e) => this.up(e, false));
    canvas.addEventListener('lostpointercapture', (e) => this.up(e, false));
    // A system gesture, a call or a tab switch can swallow the release: never keep walking.
    window.addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => document.hidden && this.release());
    window.addEventListener('pagehide', () => this.release());
    // iOS scrolls the page to show a field above its keyboard and can leave it there afterwards.
    document.addEventListener('focusout', () => this.input.touch && window.scrollTo(0, 0));
    press(this.action, () => this.hooks.onAction());
    press($('#prompt'), () => this.hooks.onAction());
  }

  private enable() {
    if (this.input.touch) return;
    this.input.touch = true;
    document.body.classList.add('touch');
    this.hooks.onEnable();
  }

  private down(e: PointerEvent, canvas: HTMLCanvasElement) {
    if (e.pointerType === 'mouse') return;
    this.enable();
    (document.activeElement as HTMLElement | null)?.blur?.(); // closes the on-screen keyboard
    const f: Finger = { id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, at: performance.now(), moved: false };
    if (!this.walk && e.clientX < window.innerWidth * 0.5) {
      this.walk = f;
      this.place(f.x, f.y);
      this.pad.classList.add('on');
    } else if (!this.look) this.look = f;
    else return;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* the finger is already gone */
    }
  }

  private move(e: PointerEvent) {
    const f = this.walk?.id === e.pointerId ? this.walk : this.look?.id === e.pointerId ? this.look : undefined;
    if (!f) return;
    const dx = e.clientX - f.x;
    const dy = e.clientY - f.y;
    if (Math.hypot(e.clientX - f.startX, e.clientY - f.startY) > TAP_PX) f.moved = true;
    if (f === this.look) {
      f.x = e.clientX;
      f.y = e.clientY;
      // A swipe across half a phone is about a quarter turn.
      this.input.dx += dx * 2.9;
      this.input.dy += dy * 1.9;
      if (f.moved) this.learned('look');
      return;
    }
    // f.x, f.y is the middle of the stick; past the rim it follows the thumb, so turning back is instant.
    const d = Math.hypot(dx, dy);
    if (d > REACH) {
      f.x += dx * (1 - REACH / d);
      f.y += dy * (1 - REACH / d);
      this.place(f.x, f.y);
    }
    const k = 1 / Math.max(REACH, d);
    this.input.stick.x = dx * k;
    this.input.stick.y = -dy * k;
    this.knob.style.transform = `translate(${dx * k * REACH}px, ${dy * k * REACH}px)`;
    if (f.moved) this.learned('walk');
  }

  private up(e: PointerEvent, lifted: boolean) {
    const walking = this.walk?.id === e.pointerId;
    const f = walking ? this.walk : this.look?.id === e.pointerId ? this.look : undefined;
    if (!f) return;
    if (walking) this.stopWalking();
    else this.look = undefined;
    if (lifted && !f.moved && performance.now() - f.at < TAP_MS) this.hooks.onTap(e.clientX, e.clientY);
  }

  private stopWalking() {
    this.walk = undefined;
    this.input.stick.x = this.input.stick.y = 0;
    this.knob.style.transform = '';
    this.pad.classList.remove('on');
    this.pad.style.left = this.pad.style.top = '';
  }

  private release() {
    this.stopWalking();
    this.look = undefined;
  }

  private place(x: number, y: number) {
    this.pad.style.left = `${x}px`;
    this.pad.style.top = `${y}px`;
  }

  /** The "walk" and "look" hints go away once you have done each. */
  private learned(what: 'walk' | 'look') {
    if (this.used[what]) return;
    this.used[what] = true;
    document.body.classList.add(`knows-${what}`);
  }

  /** True while a finger is turning the camera. */
  get looking() {
    return !!this.look?.moved;
  }

  /** What the action button does right now; empty hides it. */
  setAction(label: string) {
    this.action.classList.toggle('hidden', !label);
    if (label && this.action.textContent !== label) this.action.textContent = label;
  }
}
