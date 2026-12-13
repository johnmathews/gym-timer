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

## 7. Fixes from the wrap-up review

An independent code review after the merge found two defects in what shipped:

- **Overlays shifted on a scrolled screen** (confirmed by test). `.viewport-root` scrolled, and it is also the containing block of the fixed overlays: through its transform when rotated, and through size containment in some Safari versions (WebKit bug 284945). After the home screen scrolled, the preset sheet opened shifted up by the scroll offset. The root is now `overflow: hidden`. The screens scroll in `.viewport-scroller`, and the sheet, reorder list and shortcuts help sit beside it. The e2e tests for this fail on the previous code, rotated and unrotated.
- **The sheet kept a stale keyboard fit when the phone turned** (confirmed by test). The visual viewport's resize fires before the page works out the new rotation, so `fitVisualViewport` read the old one. It now also re-fits on every change of the `contentRotation` store. The test for this fails on the previous code.

The review also asked for tests that were missing, now added: the −90° box position, a −90° swipe and ruler tap, a sideways drag counting as a tap while rotated, and the sheet keeping full size while rotated.

## 8. What is deliberately not done

- **Applying the lock before first paint** (#42). A reload with a saved lock shows the layout unrotated until hydration. The fix needs an inline head script and a CSP hash, more moving parts than a brief flash warrants for now.
- **Detecting which way the phone turned** (#43). Both rotations assume a counter-clockwise turn. Reading `screen.orientation.angle` could fix it, but its iOS values are unverified.
- **Following the keyboard while rotated.** The keyboard opens along a side of rotated content. The sheet keeps its full size instead; making it work around a sideways keyboard is not worth it for naming a preset.
