# Timer

## Code Style
- Use spaces, not tabs, for indentation

## Tech Stack
- SvelteKit with `adapter-static` (static output in `build/`)
- Svelte 5 (uses runes: `$state`, `$derived`, `$effect`, `$props`, `$bindable`)
- TypeScript, Vite 7, Vitest 4, Playwright

## Commands
- `npm run dev` — start dev server
- `npm run build` — production build
- `npm run test:unit` — run unit tests (vitest)
- `npx playwright test` — run e2e tests
- `npm run lint` — run ESLint
- Requires Node 22+ (use `nvm use 22`)

## Key Files
- `src/lib/timer.ts` — timer logic (stores, pure functions, sound effects)
- `src/lib/orientation.ts` — orientation lock, switched off by `ORIENTATION_LOCK_ENABLED = false` (code kept): rotation choice, pointer/rect mapping into the rotated frame, `timer-orientation` storage
- `src/lib/presetStore.ts` — on-device presets: `loadPresets()` / `savePresets()` (localStorage) plus pure add/update/rename/remove/move operations
- `src/lib/components/` — ConfigCard, RulerPicker, CountdownDisplay, TotalTimeDisplay, PhaseHeader, VolumeControl, FullscreenButton, PresetBar, PresetSheet, PresetList (reorder screen), KeyboardShortcuts, OrientationButton
- `src/routes/+page.svelte` — main page (layout, state, circular icon buttons, wake lock)
- `src/lib/timer.test.ts` — 136 unit tests
- `src/lib/presetStore.test.ts` — 51 preset store unit tests
- `src/lib/orientation.test.ts` — 26 orientation unit tests
- `tests/timer.test.ts` — 183 e2e tests (Playwright)
- `tests/fixtures.ts` — the `test`/`expect` every e2e test imports; its `page.goto`/`page.reload` wait for hydration
- `docs/` — detailed docs (timer engine, audio, slider scales, wake lock, design, presets, orientation)

## Timer Phases
- `getReady` (10s) → `work` → `rest` → `work` → ... → `finished`
- Sounds: bell on work start, descending chime on rest start, countdown dings at 5/4/3/2/1 (including during work when rest=0), fanfare on finish
- Pause/resume: subtle toggle sounds, tap screen to resume (no resume button)
- Background colors: getReady/rest = yellow `#FFBA08`, work = green `#2ECC71`, paused = black, finished = 4-color flash (red/yellow/green/cyan, ~11.5s)
- Swipe back to work segment inserts a getReady countdown before it
- Desktop keyboard shortcuts: Space/Enter (play/pause/resume), Left/Right (skip segment when active, cycle preset when idle), Up/Down (add/remove rep), R (restart workout), H (home when paused/finished), P (preset sheet when idle), M (mute), F (fullscreen), Esc (close overlay/home from any workout state), ? (shortcuts help modal)
- Home screen preset cycling: swipe left/right (touch), two-finger swipe (trackpad) or Left/Right arrow keys (desktop) to cycle through presets with dot indicator

## Layout and Orientation
- The app lives in `.viewport-root`, a size container named `app` that the orientation lock can turn 90°; see `docs/orientation.md`
- The orientation lock is switched off: the phone turns the app itself and no orientation button shows. E2e tests of the lock turn it on with `enableOrientationLock(page)`
- `.viewport-root` never scrolls: screens scroll in `.viewport-scroller`, and fixed overlays (sheet, reorder list, shortcuts) sit beside it
- Write breakpoints as `@container app (...)`, sizes as `cqw`/`cqh`, insets as `var(--safe-*)`; never `@media` widths, `vw`/`vh` or `env(safe-area-inset-*)`
- Read pointer positions with `pointerInContent(e)` (and boxes with `toContentRect`), never raw `clientX`/`clientY`
- The page draws into the safe areas (`viewport-fit=cover`), so the phase color fills the whole screen; content keeps clear with `var(--safe-*)` padding. `.viewport-root` also carries the color (`screenColor()`); see `docs/design.md`
- No text is selectable (`user-select: none` on `body`); inputs and textareas opt back in

## Presets
- Presets live only on the device, in `localStorage` key `timer-presets` (versioned JSON envelope); see `docs/presets.md`
- `savePresets()` returns `{ ok, error }` and never fails silently; callers keep their previous state and show the error
- The app ships with no presets; with none, the cards show the defaults (1:00 / 0:00 / x10)
- E2e tests seed presets by writing `timer-presets` in `page.addInitScript` before `page.goto`

## E2e Tests
- Import `test` and `expect` from `./fixtures`, not `@playwright/test`. The page is prerendered, so cards and buttons are visible before SvelteKit hydrates, and a click in that window is lost. `+layout.svelte` sets `<html data-hydrated>` on mount; the fixture's `goto` and `reload` wait for it
- A test that navigates some other way must call `waitForHydration(page)` before interacting

## Deployment
- Production is deployed on the infra VM as part of its Docker Compose stack
- Push to `main` and redeploy the Docker Compose stack on the infra VM to update production
