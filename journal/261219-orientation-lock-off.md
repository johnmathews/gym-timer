# Orientation lock switched off

> Purpose: record why the orientation lock was switched off, how the code was kept, and how it stays tested.

## 1. Request

John asked to remove the orientation button and let the phone turn the app itself, as other apps do, because that is the nicer experience. The code was to stay, with the feature turned off rather than deleted.

## 2. Decisions

- **One switch:** `ORIENTATION_LOCK_ENABLED = false` in `src/lib/orientation.ts`. The page reads it through `orientationLockEnabled()` at the point where it already decided whether a device can use the lock (`pointer: coarse`). The button, the rotation and the stored-lock read all hang off that one decision, so nothing else had to change.
- **Stored locks are ignored, not cleared:** a phone that stored `timer-orientation` keeps the value. It does nothing while the lock is off and applies again if the lock returns.
- **The dormant code stays tested:** a window flag (`__timerOrientationLock`) turns the lock on for one page. The e2e tests of the lock set it through `enableOrientationLock(page)`, so the rotated-layout tests keep running against code that users never reach. No user sets the flag, and it does nothing harmful if one does.
- **The layout rules stay:** container queries, `cqw`/`cqh`, `var(--safe-*)` and `pointerInContent()` are still the rules for new code. They are correct without rotation, and keeping them means the lock can return without rework.

## 3. Verification

- Unit tests: 213 pass, including 4 new ones for the switch and its flag.
- E2e: 191 pass and 1 is skipped (the hardening test that needs the built image). The 4 new tests cover no button on the home screen or in the workout toolbar, a stored lock being ignored, and an unrotated layout after the phone turns.
- Screenshots of an emulated touch phone in portrait and landscape, with a stored landscape lock, show no button and no rotation.
- Not yet checked on a real iPhone.
