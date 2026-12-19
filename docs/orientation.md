# Orientation lock

> Purpose: explain how the app holds portrait or landscape on a phone that cannot lock its screen, and what every component must do to stay correct while rotated.

**Status:** switched off since 2026-12-19. The phone turns the app itself, as it does other apps, and no orientation button is shown. The code stays in place behind `ORIENTATION_LOCK_ENABLED` (section 1). The layout rules in section 4 still apply.

## 1. Switching it on and off

- `ORIENTATION_LOCK_ENABLED` in `src/lib/orientation.ts` is `false`. The page offers the lock only when `orientationLockEnabled()` is true, so while it is off:
  - neither toolbar shows the orientation button;
  - `rotation` stays `0`, so the layout always follows the screen;
  - a lock stored in `timer-orientation` before the switch-off is ignored but kept, and applies again if the lock comes back.
- E2e tests of the lock turn it on per page by setting `window.__timerOrientationLock = true` in an init script (`enableOrientationLock()` in `tests/timer.test.ts`). No user sets it.
- To bring the feature back, set the constant to `true`, drop the "switched off" tests and the status line above, and update `docs/design.md`.

## 2. What the user sees when it is on

- On touch devices, both top toolbars (home and workout) show an orientation button next to the fullscreen button (`orientation-button`, `OrientationButton.svelte`).
- The icon is a phone outline in the orientation a tap switches **to**: a phone lying on its side while the app shows portrait ("Switch to landscape"), a phone standing upright while it shows landscape ("Switch to portrait").
- A tap locks the app to that orientation. The choice is stored in `localStorage` key `timer-orientation` and applies again after a reload. There is no unlocked state after the first tap; until then the app follows the screen.
- With iOS rotation lock on, the app turns its layout and the phone is turned **counter-clockwise** (top to the left) to read it. With rotation lock off, turning the phone to match the lock simply removes the rotation.
- Mouse-driven screens (`pointer: fine`) get no button and ignore a stored lock: a desktop screen does not turn.

## 3. Why the app rotates itself

iPhone Safari does not implement `screen.orientation.lock()`, as a web page or a home-screen app, and ignores the manifest's `orientation`. The app therefore rotates its own content. On Android Chrome a tap also calls `screen.orientation.lock()`; when that succeeds (fullscreen or installed) the screen turns, the orientations match, and no CSS rotation is applied. A rejection is ignored.

## 4. How it works

- **State** (`src/routes/+page.svelte`): the lock (`portrait`, `landscape` or none), the screen's actual orientation from `matchMedia("(orientation: landscape)")`, and `rotation = rotationFor(lock, actual)`: `0`, `90` (landscape content on a portrait screen) or `-90` (portrait content on a landscape screen). Pure helpers live in `src/lib/orientation.ts`.
- **Root wrapper** (`.viewport-root`): a fixed box holding the whole app. Rotated, it swaps width and height (`100dvh` × `100vw`) and turns with `transform-origin: top left`:
  - `rotate(90deg) translateY(-100%)`: the content's top runs along the screen's right edge;
  - `rotate(-90deg) translateX(-100%)`: the content's top runs along the screen's left edge.
- **Container, not viewport:** the wrapper is a size container named `app`. Media queries and viewport units read the screen, which is wrong while rotated, so every width breakpoint is `@container app (...)` and every size uses `cqw`/`cqh`. Only `@media (hover: hover)` stays a media query.
- **Safe areas:** the wrapper sets `--safe-top`, `--safe-right`, `--safe-bottom` and `--safe-left` from `env(safe-area-inset-*)`, remapped to the content's own sides when rotated. Components use these variables, never `env()` directly. The insets are non-zero only because `app.html` sets `viewport-fit=cover`, so the page draws under the status bar, the home indicator and the notch; see [Safe areas](design.md#safe-areas).
- **Scrolling:** the wrapper never scrolls (`overflow: hidden`). The screens scroll inside it, in `.viewport-scroller`.
- **Fixed overlays** (preset sheet, reorder list, shortcuts) sit inside the wrapper, beside the scroller. The wrapper is their containing block (through its transform when rotated, and size containment in some Safari versions), so they rotate with the content, and a scrolled screen does not move them. The picker replaces the screen, so it lives in the scroller.

## 5. Rules for new code

- Write breakpoints as `@container app (...)`, sizes as `cqw`/`cqh`, and insets as `var(--safe-*)`.
- Read pointer positions with `pointerInContent(e)`, and element boxes with `toContentRect(el.getBoundingClientRect(), get(contentRotation), screenSize())`. Raw `clientX`/`clientY` point the wrong way while rotated; the home and workout swipes and the ruler drag already use the helpers.
- Put a new fixed overlay beside `.viewport-scroller`, not inside it, unless it replaces the screen.
- The trackpad wheel gesture is left unmapped: it only occurs on mouse-driven screens, where the lock never applies.

## 6. Known limits

- The on-screen keyboard opens along the screen's bottom, which is a side of rotated content. The preset sheet keeps its full size while rotated, rather than following the keyboard, and re-fits whenever the rotation changes (see [design.md](design.md#preset-bar-and-sheet)).
- Both rotations assume a counter-clockwise turn. A portrait lock on a phone turned clockwise shows the layout upside down until the phone is turned the other way.
- Verified in Chromium with an emulated touch phone, not yet on an iPhone.

## 7. Tests

- **Unit** (`src/lib/orientation.test.ts`): the off switch and its test flag, rotation choice, the toggle, point and rectangle mapping at both angles, the root-size lookup, and storage including failures.
- **E2e, switched off** (`tests/timer.test.ts`, "Orientation lock switched off"): no button on the home screen or the workout toolbar, a stored lock ignored, and an unrotated layout after the phone turns.
- **E2e, switched on** (`tests/timer.test.ts`, "Orientation lock", "Short landscape screens" and "Orientation lock on desktop"): the button and its label, rotating and back, persistence, a portrait lock on a landscape screen, the rotation dropping when the screen turns to match, home and workout swipes and the ruler in the rotated frame, the workout toolbar's button, the pause and finished buttons staying on a short landscape screen (rotated or not), the preset sheet covering the screen after the home screen scrolled (rotated or not), the sheet keeping full size while rotated and re-fitting when the phone turns with it open, a sideways drag counting as a tap while rotated, and no button on desktop.
