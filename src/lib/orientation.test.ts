import { describe, it, expect, beforeEach } from "vitest";
import { get } from "svelte/store";
import {
  ORIENTATION_LOCK_ENABLED,
  ORIENTATION_LOCK_TEST_FLAG,
  ORIENTATION_STORAGE_KEY,
  orientationLockEnabled,
  contentRotation,
  displayedOrientation,
  loadOrientationLock,
  pointerInContent,
  rotationFor,
  saveOrientationLock,
  screenSize,
  setContentRoot,
  toContentPoint,
  toContentRect,
  toggledLock,
  type Rotation,
} from "./orientation";

const PORTRAIT = { width: 390, height: 844 };
const LANDSCAPE = { width: 844, height: 390 };

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    data,
  };
}

describe("orientationLockEnabled", () => {
  it("is switched off, so the phone turns the app itself", () => {
    expect(ORIENTATION_LOCK_ENABLED).toBe(false);
    expect(orientationLockEnabled({})).toBe(false);
  });

  it("is on when the test flag is set", () => {
    expect(orientationLockEnabled({ [ORIENTATION_LOCK_TEST_FLAG]: true })).toBe(true);
  });

  it("ignores a test flag that is not exactly true", () => {
    expect(orientationLockEnabled({ [ORIENTATION_LOCK_TEST_FLAG]: "true" })).toBe(false);
    expect(orientationLockEnabled({ [ORIENTATION_LOCK_TEST_FLAG]: 1 })).toBe(false);
  });

  it("reads the global scope by default", () => {
    expect(orientationLockEnabled()).toBe(false);
  });
});

describe("rotationFor", () => {
  it("does not rotate with no lock", () => {
    expect(rotationFor(null, "portrait")).toBe(0);
    expect(rotationFor(null, "landscape")).toBe(0);
  });

  it("does not rotate when the lock matches the screen", () => {
    expect(rotationFor("portrait", "portrait")).toBe(0);
    expect(rotationFor("landscape", "landscape")).toBe(0);
  });

  it("turns landscape content clockwise on a portrait screen", () => {
    expect(rotationFor("landscape", "portrait")).toBe(90);
  });

  it("turns portrait content counter-clockwise on a landscape screen", () => {
    expect(rotationFor("portrait", "landscape")).toBe(-90);
  });
});

describe("displayedOrientation and toggledLock", () => {
  it("shows the screen's own orientation with no lock", () => {
    expect(displayedOrientation(null, "portrait")).toBe("portrait");
    expect(displayedOrientation(null, "landscape")).toBe("landscape");
  });

  it("shows the lock when one is set", () => {
    expect(displayedOrientation("landscape", "portrait")).toBe("landscape");
    expect(displayedOrientation("portrait", "landscape")).toBe("portrait");
  });

  it("toggles to the opposite of what is displayed", () => {
    expect(toggledLock(null, "portrait")).toBe("landscape");
    expect(toggledLock(null, "landscape")).toBe("portrait");
    expect(toggledLock("landscape", "portrait")).toBe("portrait");
    expect(toggledLock("portrait", "portrait")).toBe("landscape");
    expect(toggledLock("portrait", "landscape")).toBe("landscape");
  });
});

describe("toContentPoint", () => {
  it("passes points through with no rotation", () => {
    expect(toContentPoint({ x: 10, y: 20 }, 0, PORTRAIT)).toEqual({ x: 10, y: 20 });
  });

  it("maps the corners of a portrait screen into landscape content (+90)", () => {
    // Content top-left sits at the screen's top-right corner
    expect(toContentPoint({ x: 390, y: 0 }, 90, PORTRAIT)).toEqual({ x: 0, y: 0 });
    // Content top-right sits at the screen's bottom-right corner
    expect(toContentPoint({ x: 390, y: 844 }, 90, PORTRAIT)).toEqual({ x: 844, y: 0 });
    // Content bottom-left sits at the screen's top-left corner
    expect(toContentPoint({ x: 0, y: 0 }, 90, PORTRAIT)).toEqual({ x: 0, y: 390 });
  });

  it("maps the corners of a landscape screen into portrait content (-90)", () => {
    // Content top-left sits at the screen's bottom-left corner
    expect(toContentPoint({ x: 0, y: 390 }, -90, LANDSCAPE)).toEqual({ x: 0, y: 0 });
    // Content top-right sits at the screen's top-left corner
    expect(toContentPoint({ x: 0, y: 0 }, -90, LANDSCAPE)).toEqual({ x: 390, y: 0 });
    // Content bottom-left sits at the screen's bottom-right corner
    expect(toContentPoint({ x: 844, y: 390 }, -90, LANDSCAPE)).toEqual({ x: 0, y: 844 });
  });

  it("turns a swipe down the screen into a swipe right in landscape content", () => {
    const a = toContentPoint({ x: 200, y: 100 }, 90, PORTRAIT);
    const b = toContentPoint({ x: 200, y: 300 }, 90, PORTRAIT);
    expect(b.x - a.x).toBe(200);
    expect(b.y - a.y).toBe(0);
  });
});

describe("toContentRect", () => {
  const rect = { left: 100, top: 200, right: 150, bottom: 600 };

  it("passes rectangles through with no rotation", () => {
    expect(toContentRect(rect, 0, PORTRAIT)).toEqual({ left: 100, top: 200, width: 50, height: 400 });
  });

  for (const [rotation, screen] of [
    [90, PORTRAIT],
    [-90, LANDSCAPE],
  ] as [Rotation, typeof PORTRAIT][]) {
    it(`agrees with toContentPoint at ${rotation}°`, () => {
      const r = toContentRect(rect, rotation, screen);
      const corners = [
        toContentPoint({ x: rect.left, y: rect.top }, rotation, screen),
        toContentPoint({ x: rect.right, y: rect.bottom }, rotation, screen),
      ];
      const xs = corners.map((c) => c.x);
      const ys = corners.map((c) => c.y);
      expect(r.left).toBe(Math.min(...xs));
      expect(r.top).toBe(Math.min(...ys));
      expect(r.width).toBe(Math.max(...xs) - Math.min(...xs));
      expect(r.height).toBe(Math.max(...ys) - Math.min(...ys));
    });
  }
});

describe("screenSize and pointerInContent", () => {
  beforeEach(() => {
    setContentRoot(null);
    contentRotation.set(0);
  });

  it("falls back to the window without a registered root", () => {
    expect(screenSize()).toEqual({ width: window.innerWidth, height: window.innerHeight });
  });

  it("reads the root's size, swapped back to screen axes when rotated", () => {
    const root = { offsetWidth: 844, offsetHeight: 390 } as HTMLElement;
    setContentRoot(root);
    expect(screenSize()).toEqual({ width: 844, height: 390 });
    contentRotation.set(90);
    expect(screenSize()).toEqual({ width: 390, height: 844 });
  });

  it("maps a pointer event with the current rotation", () => {
    setContentRoot({ offsetWidth: 844, offsetHeight: 390 } as HTMLElement);
    contentRotation.set(90);
    expect(get(contentRotation)).toBe(90);
    expect(pointerInContent({ clientX: 390, clientY: 0 })).toEqual({ x: 0, y: 0 });
  });
});

describe("loadOrientationLock and saveOrientationLock", () => {
  it("loads nothing when nothing is stored", () => {
    expect(loadOrientationLock(memoryStorage())).toBeNull();
  });

  it("round-trips both orientations", () => {
    const storage = memoryStorage();
    expect(saveOrientationLock("landscape", storage)).toBe(true);
    expect(storage.data.get(ORIENTATION_STORAGE_KEY)).toBe("landscape");
    expect(loadOrientationLock(storage)).toBe("landscape");
    saveOrientationLock("portrait", storage);
    expect(loadOrientationLock(storage)).toBe("portrait");
  });

  it("ignores an unknown stored value", () => {
    expect(loadOrientationLock(memoryStorage({ [ORIENTATION_STORAGE_KEY]: "sideways" }))).toBeNull();
  });

  it("survives storage that throws or is missing", () => {
    const throwing = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(loadOrientationLock(throwing)).toBeNull();
    expect(saveOrientationLock("landscape", throwing)).toBe(false);
    expect(loadOrientationLock(null)).toBeNull();
    expect(saveOrientationLock("landscape", null)).toBe(false);
  });
});

describe("default storage", () => {
  beforeEach(() => localStorage.clear());

  it("uses localStorage when no storage is passed", () => {
    expect(saveOrientationLock("landscape")).toBe(true);
    expect(localStorage.getItem(ORIENTATION_STORAGE_KEY)).toBe("landscape");
    expect(loadOrientationLock()).toBe("landscape");
  });
});
