# Status bar strips and text selection

> Purpose: record why the work phase showed yellow side bands on an iPhone, how it was fixed, and why text is no longer selectable.

## 1. Report

On an iPhone home-screen app, with the app's orientation lock on landscape and the phone held sideways, the work phase was green with a yellow band down each side. The bands stayed for the whole phase, including the first work phase after Get Ready. The user also asked that no text be selectable, since dragging a finger over the paused timer highlighted it.

## 2. Cause

Chromium and Playwright's WebKit both painted the work phase green edge to edge, rotated or not, so the cause is iOS-specific. The bands are the status bar and home indicator strips, which sit on the left and right when the phone is held sideways and the iOS portrait lock keeps the screen upright.

iOS Safari 26 no longer reads `theme-color`. It tints those strips from the first full-width `position: fixed` element at the screen's edge. Community write-ups report that an element with no background color of its own is sampled once and the color is kept. The orientation lock (#41) made `.viewport-root` such an element, and it was transparent, so the strips latched the Get Ready yellow.

Sources: [Safari 26 status bar tinting](https://www.febbbi.com/en/article/safari-26-status-bar-tinting-how-it-actually-works), [iOS 26 Safari ignores theme-color](https://adaptv.tudu.dev/blog/ios-26-browser-bar-tint), [bottom navigation vs iOS 26 Safari](https://gist.github.com/alessiomaffeis/41224fad0df2bb722db13473091f0933).

## 3. Fix

- `screenColor(status, phase)` in `timer.ts` returns each state's color, and `.viewport-root` gets it as an inline `background-color` with no transition. `.app` keeps its one-second fade on top.
- `body` sets `user-select: none` and `-webkit-touch-callout: none`. Inputs and textareas opt back in so the preset name field stays editable.

## 4. First fix only partly worked

On the phone, after #45 deployed, the bands were still yellow at first and turned green only once the phone was rotated. The screenshots showed iOS itself in landscape, not the app's rotation. The bands were the landscape safe areas beside the notch. The page did not draw there (no `viewport-fit=cover`), so iOS painted them and repainted only on rotation. The box's color was right; iOS just did not look again.

## 5. Second fix

- `viewport-fit=cover` in `app.html`: the page owns every pixel, so no strip is left for iOS to paint.
- The workout screens pad their content by `--safe-left` and `--safe-right`, and the ruler picker, reorder list and preset sheet do the same. Their `--safe-*` rules were already written for real insets, but the insets were 0 until now.
- The phase header no longer adds the top inset; the toolbar above it already does. Otherwise, with real insets, it would have been counted twice in portrait.
- E2e tests set the `--safe-*` variables to an iPhone's landscape insets, since Chromium reports none. They check that the color reaches the screen edge and that the content stays inside the insets.

Still to confirm on the phone: the bands are gone from the first work phase without rotating, and in portrait the toolbar sits below the status bar.

## 6. Outcome

- **Confirmed:** #46 deployed (the infra VM picked up the image from `679a0e2` on its own), and the user reported that it works on the phone.
- **Wrap-up:** the code comments that still gave the first theory (the box colour keeps the strips in step) now say what fixed it. `docs/orientation.md` now says the `--safe-*` insets are non-zero only because of `viewport-fit=cover`.

## 7. What is deliberately not done

- **One source for the phase colours.** They live in `.app`'s CSS classes and in `screenColor()`. Driving `.app` from `screenColor()` would mean reworking the finished flash animation; it was not worth it for four colours.
- **The `.viewport-root` colour stays** after `viewport-fit=cover` made it unnecessary in the home-screen app. It still matters in a Safari tab, where Safari 26 tints its own bars from that box. This is `strongly supported` by the sources in §2, not tested on a device.
- **No iOS check in CI.** The e2e tests run in Chromium, which has no safe areas, so they set `--safe-*` themselves. They guard the conditions (`viewport-fit=cover`, padding, edge-to-edge colour), not iOS's own painting.
