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

## 4. Unverified

No iOS device or simulator was available. The tests prove that the box carries the right color in every state, rotated or not. They cannot prove that Safari re-samples the box when its color changes. That needs a check on the phone after deploy. If the bands persist, the next step is to re-create the box element on a phase change, which the same sources report forces a fresh sample.
