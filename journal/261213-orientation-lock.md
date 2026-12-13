# Orientation lock

> Purpose: record how the app came to rotate its own layout, the decisions behind it, and what remains unverified.

## 1. Request and constraint

The request was a button that switches a phone between portrait and landscape and keeps it there. iPhone Safari does not implement `screen.orientation.lock()`, so a real lock is impossible on the target device. The user approved the alternative: the app rotates its own layout when the chosen orientation differs from the screen's.

## 2. Decisions

- **Placement:** in both top toolbars, next to fullscreen. The bottom row only exists when paused or finished, so it could not set orientation before or during work.
- **Icons:** a phone outline in the orientation a tap switches to. A curved "rotate" arrow was rejected: on the finished screen it would sit beside the circular repeat arrow.
- **Touch only:** `pointer: coarse` decides. A desktop screen does not turn, so a lock there would only make the app sideways.
- **One direction:** both rotations assume the phone is turned counter-clockwise. Detecting the turn direction needs `screen.orientation.angle` semantics on iOS that could not be verified without a device.
- **Android:** a tap also calls `screen.orientation.lock()`; success turns the screen and removes the need for CSS rotation.

## 3. What the rotation forced

- Media queries and `vw`/`vh` read the screen, not the rotated box. Every width breakpoint became `@container app`, every viewport unit `cqw`/`cqh`, on a fixed root wrapper that is a size container.
- `env(safe-area-inset-*)` names the screen's sides, so the wrapper remaps them into `--safe-*` for the content's sides.
- Pointer coordinates are screen-space. The home swipe, the workout swipe and the ruler drag now map positions through `pointerInContent` and `toContentRect`; e2e tests for all three fail with the mapping removed.

## 4. Fixed on the way

The pause and finished buttons were pushed off a short landscape screen, rotated or not: the workout screen is a flex item whose automatic minimum height grew to its content (427px on a 390px screen). It now has `min-height: 0`, and on screens under 500px tall the countdown uses `min(20cqw, 30cqh)` with `line-height: 1`.

## 5. Test notes

- With the fake clock installed, CSS transitions do not advance, so screenshots taken right after a phase change show the old background. The screenshot script turns transitions off.
- The first tick of a ruler is centred on the ruler's top edge. Rotated, a tap at its exact centre can land on the header, so tests tap the second tick.
- `<html>` now has no height (everything is inside the fixed wrapper), so Playwright reports it hidden; the fixture already waits for `data-hydrated` to be attached, not visible.

## 6. Not verified

Behaviour on a real iPhone: the rotation, safe areas around the notch and home indicator, and the turn direction. Check after deploy.
