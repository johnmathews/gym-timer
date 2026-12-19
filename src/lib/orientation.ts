import { get, writable } from "svelte/store";

/**
 * Orientation lock.
 *
 * iPhone Safari cannot lock the screen orientation (`screen.orientation.lock()` is not
 * supported), so the app rotates its own layout instead: when the orientation the user
 * picked differs from the screen's actual orientation, the root wrapper turns 90°.
 *
 * Both rotations assume the phone is turned counter-clockwise (top to the left):
 * - landscape content on a portrait screen turns +90° (clockwise), so the content's top
 *   sits along the screen's right edge;
 * - portrait content on a landscape screen turns -90°, so the content's top sits along
 *   the screen's left edge.
 */

export type Orientation = "portrait" | "landscape";
export type Rotation = 0 | 90 | -90;

export const ORIENTATION_STORAGE_KEY = "timer-orientation";

/**
 * The orientation lock is switched off: the phone turns the app itself, as it does other
 * apps, and the page shows no orientation button. The code stays so the feature can come
 * back by setting this to true.
 */
export const ORIENTATION_LOCK_ENABLED = false;

/** The window flag e2e tests set to run the switched-off lock. Users never set it. */
export const ORIENTATION_LOCK_TEST_FLAG = "__timerOrientationLock";

/** Whether the page offers the lock: the switch above, or the test flag on `scope`. */
export function orientationLockEnabled(scope: object = globalThis): boolean {
  return ORIENTATION_LOCK_ENABLED || (scope as Record<string, unknown>)[ORIENTATION_LOCK_TEST_FLAG] === true;
}

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The current rotation of the app's content, for components that read pointer positions. */
export const contentRotation = writable<Rotation>(0);

/** How far the content must turn so it shows `lock` on a screen that is `actual`. */
export function rotationFor(lock: Orientation | null, actual: Orientation): Rotation {
  if (lock === null || lock === actual) return 0;
  return lock === "landscape" ? 90 : -90;
}

/** The orientation the user sees: the lock when set, otherwise the screen's own. */
export function displayedOrientation(lock: Orientation | null, actual: Orientation): Orientation {
  return lock ?? actual;
}

/** The lock a tap on the button sets: the opposite of what is displayed. */
export function toggledLock(lock: Orientation | null, actual: Orientation): Orientation {
  return displayedOrientation(lock, actual) === "portrait" ? "landscape" : "portrait";
}

/**
 * Map a point in screen coordinates (e.g. a pointer's clientX/clientY) into the content's
 * own frame. `screen` is the size of the layout viewport.
 */
export function toContentPoint(point: Point, rotation: Rotation, screen: Size): Point {
  if (rotation === 90) return { x: point.y, y: screen.width - point.x };
  if (rotation === -90) return { x: screen.height - point.y, y: point.x };
  return { x: point.x, y: point.y };
}

/** Map a screen-space rectangle (from getBoundingClientRect) into the content's frame. */
export function toContentRect(
  rect: { left: number; top: number; right: number; bottom: number },
  rotation: Rotation,
  screen: Size,
): Rect {
  if (rotation === 90) {
    return { left: rect.top, top: screen.width - rect.right, width: rect.bottom - rect.top, height: rect.right - rect.left };
  }
  if (rotation === -90) {
    return { left: screen.height - rect.bottom, top: rect.left, width: rect.bottom - rect.top, height: rect.right - rect.left };
  }
  return { left: rect.left, top: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top };
}

let contentRoot: HTMLElement | null = null;

/** The page registers its rotating wrapper here, so pointer mapping can read its size. */
export function setContentRoot(el: HTMLElement | null): void {
  contentRoot = el;
}

/**
 * The screen size the mapping functions need. It is read from the rotating wrapper rather
 * than the window, because the wrapper's CSS transform is what has to be undone, and on iOS
 * `100dvh` and the window's height can differ while the toolbar slides.
 */
export function screenSize(): Size {
  if (!contentRoot) return { width: window.innerWidth, height: window.innerHeight };
  const { offsetWidth: w, offsetHeight: h } = contentRoot;
  return get(contentRotation) === 0 ? { width: w, height: h } : { width: h, height: w };
}

/** Map a pointer event's position into the content's frame, using the current rotation. */
export function pointerInContent(e: { clientX: number; clientY: number }): Point {
  return toContentPoint({ x: e.clientX, y: e.clientY }, get(contentRotation), screenSize());
}

/** `storage` defaults to localStorage; pass null to mean "no storage". */
export function loadOrientationLock(storage?: Pick<Storage, "getItem"> | null): Orientation | null {
  try {
    // Reading localStorage itself can throw (e.g. storage blocked), so it happens in here
    const target = storage === undefined ? globalThis.localStorage : storage;
    const stored = target?.getItem(ORIENTATION_STORAGE_KEY);
    return stored === "portrait" || stored === "landscape" ? stored : null;
  } catch {
    return null;
  }
}

/** Returns false when the choice could not be stored; the lock still applies until reload. */
export function saveOrientationLock(lock: Orientation, storage?: Pick<Storage, "setItem"> | null): boolean {
  try {
    const target = storage === undefined ? globalThis.localStorage : storage;
    if (!target) return false;
    target.setItem(ORIENTATION_STORAGE_KEY, lock);
    return true;
  } catch {
    return false;
  }
}
