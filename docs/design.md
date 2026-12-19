# Visual Design

## Layout

The app uses a single-page layout centered on screen with responsive width constraints:

- **Mobile** (<768px): max-width 500px, single-column vertical layout
- **Desktop** (768px–1023px): max-width 640px, single-column vertical layout
- **Desktop wide** (≥1024px): full-width with responsive padding, **2-column grid** (`minmax(0, 9fr) minmax(0, 11fr)`, roughly 45/55) — config cards with the preset dots and name below them on the left, total time + play button on the right, all elements scale with the app container
- **Phone landscape** (<500px height): full-width 2-column grid (`minmax(0, 1fr)`) with compressed card sizes

On narrow screens, the layout is a vertical flex column with three sections:
1. **Config area** (idle) or **Phase header** (active) — top
2. **Countdown display** — center, fills available space
3. **Toolbar** — bottom, with action buttons

On wide desktop screens (≥1024px), the idle/home screen switches to a 2-column CSS grid:
- **Left column**: The three config cards (Work, Rest, Repeat) stacked vertically, with the preset dots and name bar in a row below them
- **Right column**: Total time display and play button, vertically centered
- **Toolbar row**: Spans both columns at the top (fullscreen, volume)

This reuses the same grid pattern as the phone landscape layout but with larger fonts and more generous spacing. All sizing uses `clamp()` to scale smoothly from 1024px to ultrawide displays.

## Color Scheme

| State         | Background Color | Text Color |
|---------------|-----------------|------------|
| Idle          | `#000` (black)  | White      |
| Get Ready     | `#FFBA08` (yellow) | Black   |
| Work          | `#2ECC71` (green)  | Black   |
| Rest          | `#FFBA08` (yellow) | Black   |
| Paused        | `#000` (black)  | Amber (phase header), white (timer) |
| Finished      | 4-color flash (red/yellow/green/cyan, ~288ms each, 10 cycles ~11.5s), ends on cyan `#00bcd4`, phase label shows "Well Done!" | White |

The full-screen background color provides an unmistakable visual signal of the current phase — visible from across the gym.

### Safe areas

The page draws into the safe areas (`viewport-fit=cover` in `app.html`), so the phase color fills the whole screen, including the strips beside the notch in landscape and behind the status bar and home indicator. Without it, iOS paints those strips itself. It also does not repaint them when the phase changes, only when the phone turns, so they kept the Get Ready yellow through the work phase.

- Workout screens: the background runs edge to edge, and `.app` pads its content by `var(--safe-left)` and `var(--safe-right)`. The toolbar takes the top inset and the controls the bottom one.
- The ruler picker, the reorder list and the preset sheet keep their text and buttons inside the insets the same way.
- The fixed app box (`.viewport-root`) also carries the state's color, from `screenColor()` in `src/lib/timer.ts`, with no transition. Safari 26 tints its own bars from the first full-width fixed element at the edge, which matters in a Safari tab.

## Text Selection

No text on screen can be selected: `body` sets `user-select: none` and `-webkit-touch-callout: none`, so a finger dragging over the paused timer highlights nothing. Inputs and textareas opt back in with `user-select: text`, because the preset name field needs selection to place the caret and edit.

## Typography

- Time displays (countdown, total time, config card values) use `"Bebas Neue", sans-serif` — a tall, condensed, heavy font served from the app itself (`static/fonts/`, linked in `src/app.html`), so the page makes no request to a font host
- `font-variant-numeric: tabular-nums` ensures digits don't shift as the countdown changes
- Base countdown size: `min(30cqw, 35cqh)`
- Desktop countdown size: `min(20cqw, 40cqh)` — larger since there's more empty space

## Responsive Breakpoints

Three responsive breakpoints. They are container queries on the app's root box (`@container app`), and sizes use container units (`cqw`, `cqh`), so the layout follows that box even when the [orientation lock](orientation.md) turns it:

**`@container app (min-width: 768px)`** — tablet/desktop baseline:
- Wider app container (500px → 640px)
- Larger countdown font
- Chunkier progress bar segments (8px → 12px height, 4px → 6px radius)
- Phase labels scale up (2.5rem → 2.6rem)

**`@container app (min-width: 1024px)`** — wide desktop:
- App fills full viewport width with responsive padding (`clamp(40px, 5cqw, 80px)`)
- Home screen switches from single column to 2-column grid
- Config cards scale up: height `clamp(90px, 12cqh, 160px)`, labels `clamp(2.5rem, 3.5cqw, 4rem)` at weight 600, values up to `6rem`
- Total time font: `clamp(10rem, 16cqw, 30rem)` — sized to fit the wider right column
- Play button width: `clamp(105px, 14cqw, 215px)`
- Toolbar icons: 48px on the home screen, 36px on the active screen

**`@container app (orientation: landscape) and (max-height: 500px) and (max-width: 1023px)`** — phone landscape:
- Full-width (no max-width), compressed config cards (78px height)
- 2-column grid with reduced font sizes and tighter spacing

**`@container app (max-height: 500px)`** — any short screen: the countdown drops to `min(20cqw, 30cqh)` with `line-height: 1`, and the workout screen is capped at the box's height (`min-height: 0`), so the pause and finished buttons stay on screen

## Buttons & Icons

- Circular icon buttons using inline SVG with `currentColor`
- Buttons need explicit `color: inherit` — iOS Safari defaults button text to system blue
- Touch targets use `touch-action: manipulation` to prevent double-tap zoom

## PWA / Standalone Mode

- Fullscreen button is hidden when running as an installed PWA (already fullscreen)
- Detected via `navigator.standalone` (iOS) or `display-mode: standalone` media query
- The page draws into the safe areas (`viewport-fit=cover`); content keeps clear of them via the `--safe-*` variables, which carry `env(safe-area-inset-*)` remapped to the content's sides when the layout is rotated (see [orientation.md](orientation.md) and [Safe areas](#safe-areas))

## Orientation Button

Switched off: no toolbar shows it, and the phone turns the app itself. When the [orientation lock](orientation.md) is on, both top toolbars on touch devices show a phone-outline button that locks the app to portrait or landscape. The icon shows the orientation a tap switches to.

## Skip/Rewind Controls

During an active timer (running or paused, not finished), users can skip to the next or previous segment:

### Mobile — Swipe Gestures

Horizontal swipe on the active screen:
- **Swipe left** (right-to-left, deltaX > 50px): Skip forward to next segment
- **Swipe right** (left-to-right, deltaX > 50px): Skip backward (restart current or go to previous)
- Vertical swipes and short movements fall through to tap behavior (pause/resume)

Implemented via `onpointerdown`/`onpointerup` handlers that track start position and compute delta on release. Critical CSS/JS for reliable mobile swipes:
- `touch-action: none` on `.active-screen` prevents the browser from intercepting swipes (e.g. Safari back/forward navigation)
- `setPointerCapture()` on pointer down ensures `pointerup` fires even if the finger drifts outside the element

### Desktop — Keyboard Shortcuts

On hover-capable devices, the following keyboard shortcuts are available:

| Key       | Action                                              |
|-----------|-----------------------------------------------------|
| `Space` / `Enter` | Play / Pause / Resume                       |
| `←`       | Previous segment (active) / Previous preset (idle)  |
| `→`       | Next segment (active) / Next preset (idle)          |
| `↑`       | Add a rep (live edit)                               |
| `↓`       | Remove a rep (live edit)                            |
| `R`       | Restart workout (active/paused/finished)            |
| `H`       | Go home (paused/finished)                           |
| `P`       | Open the preset sheet (idle home screen only)       |
| `M`       | Toggle mute / unmute                                |
| `F`       | Toggle fullscreen (works on any screen)             |
| `Esc`     | Close overlay / Go home from any workout state      |
| `?`       | Toggle keyboard shortcuts help modal                |

`P` works only on the idle home screen: it does nothing during a workout (running, paused or finished), while a picker is open, or while another overlay is open. Typing "p" in the preset name field enters the letter as normal.

**Escape behavior by context:**
- Shortcuts modal open → closes modal
- Preset sheet or reorder list open → closes it
- Picker open → cancels picker (reverts value)
- Timer running, paused, or finished → returns to home screen (calls `handleReset`)
- Idle home screen with no overlay → does nothing (except browser's native fullscreen exit)

`Space` and `Enter` are fully interchangeable. Both keys are routed through the same handler in every state — start from idle, pause when running, resume when paused, ignored when a picker is open, ignored when finished. There is no scenario where one works and the other doesn't.

The `?` key opens a modal overlay listing all available shortcuts. It works from any screen (home, active timer, picker). The modal is implemented as a `KeyboardShortcuts` component (`src/lib/components/KeyboardShortcuts.svelte`).

### Desktop — Arrow Buttons

`<` and `>` arrow buttons positioned on left/right edges of the countdown area:
- Only visible on hover-capable devices: `@media (hover: hover)`
- Semi-transparent (`rgba(0,0,0,0.4)`) with hover brightening
- Adapts to paused state (white on black background)
- Hidden during finished state
- Uses Material Design chevron SVG icons

## Preset Cycling

The home screen supports cycling through preset timer configurations:

- **Touch**: Drag-to-pan semantics — swipe right = next preset, swipe left = previous preset (50px threshold, matches the Right/Left arrow keys)
- **Trackpad (laptop)**: 2-finger horizontal swipe on the home screen, handled by the [`wheel-gestures`](https://github.com/xiel/wheel-gestures) library. The library uses per-event acceleration ratios to distinguish a fresh user push from inertia decay, so a hard swipe fires exactly once and a new push during the inertia tail is detected as `isMomentumCancel` and re-fires. We act on `isStart || isMomentumCancel` for horizontal-dominant gestures only and pass `preventWheelAction: 'x'` to suppress the macOS browser back/forward gesture. Initialised with `reverseSign: false` so `axisDelta` matches the raw `deltaX` sign — with macOS natural scrolling on (default), physical finger-right produces `deltaX < 0` → next preset.
- **Keyboard**: Left/Right arrow keys when on the idle home screen (no picker open)
- The list wraps around in both directions
- A **dot indicator** below the config cards shows which preset is active (bright dot = current, dim dots = others), with the active preset's name to its right
- Manual config changes (via pickers) are discarded when cycling to a new preset
- Presets are stored on the device in `localStorage` (see [presets.md](presets.md)); the app ships with none, and with none there are no dots and cycling does nothing
- On load the first preset is applied; with no presets the cards show the defaults (1:00 work, 0:00 rest, x10)

Swipe handling on the home screen excludes only the toolbar (volume, fullscreen) from swipe capture. Config cards participate in the gesture so swipes that begin on a card still cycle presets — the synthesized click that follows a swipe is consumed by a capture-phase click handler on `.home`, so the picker only opens on a real tap.

## Preset Bar and Sheet

- A **name bar** (`#preset-bar`, `PresetBar.svelte`) sits below the config cards, to the right of the preset dots, in small text so it stays out of the way. It shows the active preset's name, followed by "· edited" when the Work, Rest or Repeat card no longer matches the stored preset. With no active preset (none saved yet, or the active one was just deleted) it reads "Save as preset…".
- Tapping the bar opens the **preset sheet** (`#preset-sheet`, `PresetSheet.svelte`), a panel over a dimmed backdrop:
  - **Update "name"** (only when edited) overwrites the active preset with the current values
  - **Save as new preset…** opens the name field prefilled with a summary such as `0:30 / 0:15 × 5`; the new preset is appended and becomes active
  - **Rename…** opens the name field prefilled with the current name
  - **Reorder…** (shown with two or more presets) opens a full-screen list (`#preset-reorder`, `PresetList.svelte`) with up/down buttons on each row; every move is saved at once, and Done or Escape returns to the home screen
  - **Delete "name"** turns into a **Confirm delete** button that stays disabled for half a second, so a quick double tap cannot delete; deleting keeps the card values and clears the selection
  - **Cancel**, a tap on the backdrop, or Escape closes the sheet
- With no active preset, tapping the bar goes straight to the name field.
- The name field trims its input, allows 1–40 characters, disables Save when blank, and saves on Enter.
- If saving fails (storage full or disabled), the sheet or list stays open with the error and nothing changes.
- A swipe that starts on the bar cycles presets like one that starts on a card; the click that follows the swipe is suppressed, so the sheet does not open.
- While the sheet or the reorder list is open, arrow keys, Space and Enter do not act on the timer or cycle presets.
- On a phone the sheet stays above the on-screen keyboard. iOS Safari overlays the keyboard on the page and shrinks only the visual viewport, so the sheet pins its top and height to `window.visualViewport` (`offsetTop` and `height`) and follows its `resize` and `scroll` events. On a resize the focused field is scrolled into view, and the panel scrolls when it is taller than the visible area (a phone in landscape). While the [orientation lock](orientation.md) has turned the layout, the keyboard opens along a side of the content, so the sheet keeps its full size instead.
- While either overlay is open, the home screen behind it is `inert`, so nothing behind it can be focused or clicked. Focus moves to the sheet's first control (the name field, or the first action) or to the reorder list's Done button, and returns to the name bar when the overlay closes.

## Config Cards

Idle screen shows three config cards (Work, Rest, Repeats) that open full-screen ruler pickers when tapped. Each card displays:
- Label (e.g., "Work")
- Formatted current value (e.g., "00:30")
- Colored accent matching the phase color

## Pause Screen

When the timer is paused, the PhaseHeader remains visible at the top showing the current phase and rep count in amber text on a black background. The countdown display shows the paused time. Tapping the screen (or using skip gestures) resumes the timer — no separate resume button is displayed.

The one button at the bottom is a **back arrow** (`home-button`, labelled "Home") that ends the workout and returns to the home screen, like `H` or Escape.

## Finished Screen

When the workout ends, two buttons sit side by side at the bottom, in white:

- **Back arrow** (`home-button`, labelled "Home") returns to the home screen, like `H` or Escape.
- **Circular arrow** (`repeat-button`, labelled "Repeat workout") runs the same workout again from its Get Ready countdown, like `R`.

The circular arrow appears only here. It means "do it again", so the pause screen uses the back arrow instead.

## Progress Bar

During active timer, a segmented progress bar shows:
- One segment per rep
- Completed segments are dark (`rgba(0,0,0,0.7)`)
- Current segment is half-filled (`linear-gradient` left-to-right, dark 50% then light 50%) — left half matches completed, right half matches future, clearly showing progress
- Future segments are light (`rgba(0,0,0,0.15)`)
- When paused: completed = amber, current = half-filled (amber left, dim white right), future = dim white
- When finished: all segments show as completed (dark)
- Phase label and rep counter displayed above
