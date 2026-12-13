# Keyboard-aware preset sheet, and home vs repeat buttons

> Purpose: record two iPhone usability fixes and why each took the shape it did.

## 1. Preset name field hidden by the iPhone keyboard

Typing a new preset's name on an iPhone left the field behind the on-screen keyboard; the page had to be scrolled by hand.

- **Cause:** iOS Safari does not resize the layout viewport when the keyboard opens. It overlays the keyboard and shrinks only the visual viewport. The sheet was `position: fixed; inset: 0` with its panel at the bottom, so the panel stayed under the keyboard.
- **Fix:** `PresetSheet.svelte` pins the sheet's `top` and `height` to `window.visualViewport.offsetTop` and `.height`, updated on its `resize` and `scroll` events. On a resize it also scrolls the focused field into view. The panel has `max-height: 100%; overflow-y: auto` so it scrolls when the visible area is shorter than the sheet.
- **Rejected:** the `interactive-widget=resizes-content` viewport key. Chrome on Android honours it; Safari does not, and Safari is the target.
- **Tests:** Chromium cannot open an on-screen keyboard, so five e2e tests replace `window.visualViewport` with a stub and fire its events. Three of them fail with the fix removed.
- **Not verified:** a real iPhone. The stub reproduces the API iOS uses, not iOS itself; check on the device after deploy.

## 2. Home vs repeat buttons

The pause screen's only button used an anticlockwise circular arrow, which reads as "repeat", yet it went home.

- **Paused:** the button is now a back arrow labelled "Home" (`home-button`).
- **Finished:** a back arrow (home) and the circular arrow labelled "Repeat workout" (`repeat-button`) sit side by side. Repeat resets and starts the same workout, exactly like the `R` key, which now calls the same `handleRepeat()`.
- The finished screen keeps a home button: without it, a touch user would have no visible way back.
- The test id `reset-button` was renamed to `home-button`; three e2e tests cover the new buttons and one covers repeat.
