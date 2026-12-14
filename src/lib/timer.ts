import { writable, type Readable } from "svelte/store";
import { log } from "./logger";

export type TimerStatus = "idle" | "running" | "paused" | "finished";
export type TimerPhase = "getReady" | "work" | "rest";

export const GET_READY_DURATION = 10;

const VOLUME_STORAGE_KEY = "timer-volume";
export const MAX_VOLUME = 32.0;
export const DESKTOP_MAX_VOLUME = 16.0;
let _masterVolume = MAX_VOLUME * 0.60;

export function getMasterVolume(): number {
  return _masterVolume;
}

export function setMasterVolume(v: number): void {
  _masterVolume = Math.max(0, Math.min(MAX_VOLUME, v));
  try {
    localStorage.setItem(VOLUME_STORAGE_KEY, String(_masterVolume));
  } catch {
    // localStorage not available
  }
}

const DEFAULT_VOLUME = MAX_VOLUME * 0.60;
const DESKTOP_DEFAULT_VOLUME = MAX_VOLUME * 0.40;
let _preMuteVolume: number | null = null;

export function toggleMute(): void {
  if (_masterVolume > 0) {
    _preMuteVolume = _masterVolume;
    setMasterVolume(0);
  } else {
    setMasterVolume(_preMuteVolume ?? DEFAULT_VOLUME);
    _preMuteVolume = null;
  }
}

export function initVolume(): void {
  _masterVolume = DEFAULT_VOLUME;
  try {
    const stored = localStorage.getItem(VOLUME_STORAGE_KEY);
    if (stored !== null) {
      const parsed = parseFloat(stored);
      if (!isNaN(parsed)) {
        _masterVolume = Math.max(0, Math.min(MAX_VOLUME, parsed));
        return;
      }
    }
  } catch {
    // localStorage not available
  }
  // No stored value — use lower default on desktop (hover-capable devices)
  try {
    if (typeof window !== "undefined" && window.matchMedia("(hover: hover)").matches) {
      _masterVolume = DESKTOP_DEFAULT_VOLUME;
    }
  } catch {
    // matchMedia not available
  }
}

/**
 * The screen's background colour for a timer state: the colour the page itself paints, and the
 * one +page.svelte puts on the fixed app box so iOS Safari tints the status bar and home
 * indicator strips to match (see docs/design.md).
 */
export function screenColor(status: TimerStatus, phase: TimerPhase): string {
  if (status === "finished") return "#00bcd4";
  if (status !== "running") return "#000000";
  return phase === "work" ? "#2ecc71" : "#ffba08";
}

export function formatTime(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function totalSeconds(minutes: number, seconds: number): number {
  return minutes * 60 + seconds;
}

export function createTimer() {
  const duration = writable(0);
  const remaining = writable(0);
  const status = writable<TimerStatus>("idle");
  const phase = writable<TimerPhase>("work");
  const currentRep = writable(1);
  const totalReps = writable(1);

  let intervalId: ReturnType<typeof setInterval> | null = null;
  let _workDuration = 0;
  let _restDuration = 0;
  let _totalReps = 1;

  // Wall-clock state: the timer calculates its position from elapsed real
  // time rather than counting interval ticks, so it catches up correctly
  // when the browser suspends setInterval (e.g. screen off on mobile).
  let _timeline: { phase: TimerPhase; rep: number; duration: number; startOffset: number }[] = [];
  let _startTime = 0;          // Date.now() when the timer effectively started
  let _pausedElapsed = 0;      // ms elapsed when paused (restored on resume)
  let _visibilityHandler: (() => void) | null = null;

  function clearTick() {
    if (intervalId !== null) {
      clearInterval(intervalId);
      intervalId = null;
    }
  }

  function getStore<T>(store: {
    subscribe: (fn: (v: T) => void) => () => void;
  }): T {
    let value: T;
    store.subscribe((v) => (value = v))();
    return value!;
  }

  function buildTimeline(): typeof _timeline {
    const segments: typeof _timeline = [];
    let offset = 0;

    segments.push({ phase: "getReady", rep: 1, duration: GET_READY_DURATION, startOffset: offset });
    offset += GET_READY_DURATION;

    for (let rep = 1; rep <= _totalReps; rep++) {
      segments.push({ phase: "work", rep, duration: _workDuration, startOffset: offset });
      offset += _workDuration;

      if (rep < _totalReps && _restDuration > 0) {
        segments.push({ phase: "rest", rep, duration: _restDuration, startOffset: offset });
        offset += _restDuration;
      }
    }

    return segments;
  }

  /** Recalculate timer state from wall-clock elapsed time. */
  function syncState() {
    // Guard: ignore stale tick callbacks that fire after clearInterval
    // (iOS Safari batches timer events and flushes them from the event
    // queue even after the interval is cleared).
    if (getStore(status) !== "running") return;

    const elapsed = Math.floor((Date.now() - _startTime) / 1000);

    for (const seg of _timeline) {
      const segEnd = seg.startOffset + seg.duration;
      if (elapsed < segEnd) {
        remaining.set(segEnd - elapsed);
        phase.set(seg.phase);
        currentRep.set(seg.rep);
        return;
      }
    }

    // Past all segments — finished
    clearTick();
    remaining.set(0);
    status.set("finished");
  }

  function configure(work: number, rest: number, reps: number) {
    log("configure", { work, rest, reps });
    _workDuration = work;
    _restDuration = rest;
    _totalReps = reps <= 0 ? 1 : reps;
    duration.set(work);
    remaining.set(work);
    phase.set("work");
    currentRep.set(1);
    totalReps.set(_totalReps);
    status.set("idle");
    clearTick();
    _timeline = [];
    _startTime = 0;
    _pausedElapsed = 0;
  }

  function setDuration(minutes: number, seconds: number) {
    configure(totalSeconds(minutes, seconds), 0, 1);
  }

  function setDurationSeconds(secs: number) {
    configure(secs, 0, 1);
  }

  function tick() {
    syncState();
  }

  function start() {
    const currentRemaining = getStore(remaining);
    const currentStatus = getStore(status);

    if (currentStatus === "running") return;
    if (currentStatus === "idle" && _workDuration <= 0) return;
    if (currentStatus !== "idle" && currentRemaining <= 0) return;

    log("start", { status: currentStatus, remaining: currentRemaining });

    if (currentStatus === "idle") {
      _timeline = buildTimeline();
      _startTime = Date.now();
      _pausedElapsed = 0;
      phase.set("getReady");
      remaining.set(GET_READY_DURATION);
    } else if (currentStatus === "paused") {
      // Restore the effective start time so elapsed picks up where it left off
      _startTime = Date.now() - _pausedElapsed;
    }

    status.set("running");
    clearTick();
    intervalId = setInterval(tick, 1000);

    // Catch up immediately when the page becomes visible after suspension
    if (typeof document !== "undefined" && !_visibilityHandler) {
      _visibilityHandler = () => {
        if (document.visibilityState === "visible" && getStore(status) === "running") {
          syncState();
        }
      };
      document.addEventListener("visibilitychange", _visibilityHandler);
    }
  }

  function pause() {
    const currentStatus = getStore(status);
    if (currentStatus !== "running") return;

    _pausedElapsed = Date.now() - _startTime;
    log("pause", { remaining: getStore(remaining) });
    clearTick();
    status.set("paused");
  }

  function reset() {
    log("reset");
    clearTick();
    remaining.set(_workDuration);
    phase.set("work");
    currentRep.set(1);
    status.set("idle");
    _timeline = [];
    _startTime = 0;
    _pausedElapsed = 0;
  }

  function destroy() {
    log("destroy");
    clearTick();
    if (typeof document !== "undefined" && _visibilityHandler) {
      document.removeEventListener("visibilitychange", _visibilityHandler);
      _visibilityHandler = null;
    }
  }

  function getElapsedMs(): number {
    if (getStore(status) === "running") {
      return Date.now() - _startTime;
    }
    return _pausedElapsed;
  }

  function segmentIndexAt(elapsedSec: number): number {
    for (let i = 0; i < _timeline.length; i++) {
      const seg = _timeline[i];
      if (elapsedSec < seg.startOffset + seg.duration) {
        return i;
      }
    }
    return _timeline.length;
  }

  function seekTo(elapsedMs: number): void {
    const currentStatus = getStore(status);
    if (currentStatus !== "running" && currentStatus !== "paused") return;

    const elapsedSec = Math.floor(elapsedMs / 1000);
    const lastSeg = _timeline[_timeline.length - 1];
    const totalDur = lastSeg.startOffset + lastSeg.duration;

    if (elapsedSec >= totalDur) {
      clearTick();
      remaining.set(0);
      status.set("finished");
      return;
    }

    if (currentStatus === "running") {
      _startTime = Date.now() - elapsedMs;
    } else {
      _pausedElapsed = elapsedMs;
    }

    const idx = segmentIndexAt(elapsedSec);
    const seg = _timeline[idx];
    remaining.set(seg.startOffset + seg.duration - elapsedSec);
    phase.set(seg.phase);
    currentRep.set(seg.rep);
  }

  function skipForward(): void {
    const currentStatus = getStore(status);
    if (currentStatus !== "running" && currentStatus !== "paused") return;
    if (_timeline.length === 0) return;

    const elapsedSec = Math.floor(getElapsedMs() / 1000);
    const idx = segmentIndexAt(elapsedSec);

    if (idx >= _timeline.length - 1) {
      const lastSeg = _timeline[_timeline.length - 1];
      seekTo((lastSeg.startOffset + lastSeg.duration) * 1000);
    } else {
      seekTo(_timeline[idx + 1].startOffset * 1000);
    }
  }

  /** Insert a getReady segment before the given index and recalculate offsets. */
  function insertGetReady(beforeIdx: number): void {
    const rep = _timeline[beforeIdx].rep;
    _timeline.splice(beforeIdx, 0, {
      phase: "getReady",
      rep,
      duration: GET_READY_DURATION,
      startOffset: 0, // recalculated below
    });
    // Recalculate all startOffsets from the insertion point onward
    for (let i = beforeIdx; i < _timeline.length; i++) {
      _timeline[i].startOffset =
        i === 0 ? 0 : _timeline[i - 1].startOffset + _timeline[i - 1].duration;
    }
  }

  function skipBackward(): void {
    const currentStatus = getStore(status);
    if (currentStatus !== "running" && currentStatus !== "paused") return;
    if (_timeline.length === 0) return;

    const elapsedSec = Math.floor(getElapsedMs() / 1000);
    const idx = segmentIndexAt(elapsedSec);

    if (idx >= _timeline.length) {
      seekTo(_timeline[_timeline.length - 1].startOffset * 1000);
      return;
    }

    const seg = _timeline[idx];
    const timeInSeg = elapsedSec - seg.startOffset;

    let targetIdx: number;
    if (timeInSeg > 2) {
      targetIdx = idx;
    } else if (idx > 0) {
      targetIdx = idx - 1;
    } else {
      targetIdx = 0;
    }

    const target = _timeline[targetIdx];
    // If landing on a work segment and the preceding segment isn't already getReady, insert one
    if (target.phase === "work" && (targetIdx === 0 || _timeline[targetIdx - 1].phase !== "getReady")) {
      insertGetReady(targetIdx);
      // targetIdx now points to the new getReady segment
    } else if (target.phase === "work" && targetIdx > 0 && _timeline[targetIdx - 1].phase === "getReady") {
      // A getReady already precedes this work segment — seek to the getReady instead
      targetIdx = targetIdx - 1;
    }

    // Clean up stale dynamically-inserted getReady segments ahead of the current
    // position. The original timeline only has getReady at index 0; any other
    // getReady further ahead was inserted by a previous skipBackward and should
    // be removed so the timer doesn't play extra countdowns when running forward.
    for (let i = _timeline.length - 1; i > targetIdx; i--) {
      if (_timeline[i].phase === "getReady" && i !== 0) {
        _timeline.splice(i, 1);
      }
    }
    // Recalculate startOffsets after removals
    for (let i = 1; i < _timeline.length; i++) {
      _timeline[i].startOffset = _timeline[i - 1].startOffset + _timeline[i - 1].duration;
    }

    seekTo(_timeline[targetIdx].startOffset * 1000);
  }

  /** Add a rep to the end of the current workout without losing progress. */
  function addRep(): void {
    const currentStatus = getStore(status);
    if (currentStatus !== "running" && currentStatus !== "paused") return;
    if (_timeline.length === 0) return;

    _totalReps++;
    totalReps.set(_totalReps);

    // Find the last segment to append after it
    const lastSeg = _timeline[_timeline.length - 1];

    // If the last rep had no rest after it (rest=0 or it was the final rep),
    // we may need to insert a rest before the new work segment
    if (_restDuration > 0 && lastSeg.phase === "work") {
      const restOffset = lastSeg.startOffset + lastSeg.duration;
      _timeline.push({
        phase: "rest",
        rep: lastSeg.rep,
        duration: _restDuration,
        startOffset: restOffset,
      });
    }

    const prev = _timeline[_timeline.length - 1];
    const workOffset = prev.startOffset + prev.duration;
    _timeline.push({
      phase: "work",
      rep: _totalReps,
      duration: _workDuration,
      startOffset: workOffset,
    });
  }

  /** Remove the last rep from the current workout. Cannot remove the current or past reps. */
  function removeRep(): void {
    const currentStatus = getStore(status);
    if (currentStatus !== "running" && currentStatus !== "paused") return;
    if (_timeline.length === 0) return;
    if (_totalReps <= 1) return;

    const curRep = getStore(currentRep);
    // Don't remove reps that are in progress or already completed
    if (_totalReps <= curRep) return;

    _totalReps--;
    totalReps.set(_totalReps);

    // Remove segments from the end: the last work segment, and preceding rest if any
    const lastSeg = _timeline[_timeline.length - 1];
    if (lastSeg.phase === "work") {
      _timeline.pop();
      // Also remove the preceding rest if it exists
      if (_timeline.length > 0 && _timeline[_timeline.length - 1].phase === "rest") {
        _timeline.pop();
      }
    }
  }

  return {
    duration: { subscribe: duration.subscribe } as Readable<number>,
    remaining: { subscribe: remaining.subscribe } as Readable<number>,
    status: { subscribe: status.subscribe } as Readable<TimerStatus>,
    phase: { subscribe: phase.subscribe } as Readable<TimerPhase>,
    currentRep: { subscribe: currentRep.subscribe } as Readable<number>,
    totalReps: { subscribe: totalReps.subscribe } as Readable<number>,
    setDuration,
    setDurationSeconds,
    configure,
    start,
    pause,
    reset,
    destroy,
    skipForward,
    skipBackward,
    addRep,
    removeRep,
  };
}

let _audioCtx: AudioContext | null = null;
let _audioSessionUnlocked = false;
let _masterCompressor: DynamicsCompressorNode | null = null;
let _keepAliveInterval: ReturnType<typeof setInterval> | null = null;

// Minimal silent WAV (1 sample, 16-bit mono, 44.1kHz) used to upgrade
// iOS Safari's audio session from "ambient" to "playback".
const SILENT_WAV = "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQIAAAAAAA==";

/** Get or create the shared AudioContext. Call resumeAudioContext() on user
 *  gesture to unlock playback on iOS Safari. */
function getAudioContext(): AudioContext {
  if (!_audioCtx) {
    _audioCtx = new AudioContext();
  }
  return _audioCtx;
}

/** Reset the shared AudioContext (for testing). */
export function resetAudioContext(): void {
  _audioCtx = null;
  _audioSessionUnlocked = false;
  _masterCompressor = null;
  stopKeepAlive();
}

// Reset audio session unlock flag when page goes hidden so the next
// visible re-plays the silent WAV and re-sets audioSession.type.
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      _audioSessionUnlocked = false;
    }
  });
}

/** Resume the shared AudioContext and upgrade the audio session — must be
 *  called from a user gesture handler (tap/click) so iOS Safari unlocks
 *  audio playback and allows mixing with other apps. */
export function resumeAudioContext(): void {
  try {
    const ctx = getAudioContext();
    if (ctx.state === "suspended") {
      ctx.resume();
    }
  } catch {
    // Web Audio API not available
  }

  // Set iOS audio session to "ambient" so our short alert sounds mix
  // with other apps (YouTube, Spotify, etc.) instead of stopping them.
  // Playing a silent WAV via <audio> during a user gesture ensures iOS
  // Safari fully initialises the audio session.
  if (!_audioSessionUnlocked) {
    try {
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession) {
        nav.audioSession.type = "ambient";
      }
    } catch {
      // audioSession API not available
    }
    try {
      const audio = new Audio(SILENT_WAV);
      audio.play().then(() => {
        _audioSessionUnlocked = true;
      }).catch(() => {});
    } catch {
      // Audio element not available
    }
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  start: number,
  duration: number,
  volume = 1.0,
): void {
  // Defensive resume: if iOS re-suspended the context (e.g. after
  // screen lock/unlock), try to resume it so sounds aren't dropped.
  if (ctx.state === "suspended") {
    ctx.resume();
  }
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.connect(gain);

  // Route through a shared compressor when volume exceeds 1.0 to boost
  // loudness without clipping. A single compressor for all tones prevents
  // distortion when multiple tones overlap (each per-tone compressor would
  // independently pass a loud signal, and the sum would clip at the output).
  if (_masterVolume > 1.0) {
    if (!_masterCompressor) {
      _masterCompressor = ctx.createDynamicsCompressor();
      _masterCompressor.threshold.value = -10;
      _masterCompressor.knee.value = 10;
      _masterCompressor.ratio.value = 4;
      _masterCompressor.attack.value = 0.003;
      _masterCompressor.release.value = 0.1;
      _masterCompressor.connect(ctx.destination);
    }
    gain.connect(_masterCompressor);
  } else {
    gain.connect(ctx.destination);
  }

  osc.type = "sine";
  osc.frequency.value = freq;
  const effectiveVolume = volume * _masterVolume;
  if (effectiveVolume <= 0) return;

  // Ensure scheduled time is slightly in the future so iOS Safari
  // doesn't discard automation events that land in the past.
  const safeStart = Math.max(start, ctx.currentTime + 0.005);

  // Direct assignment as fallback if all scheduled automation is ignored.
  gain.gain.value = effectiveVolume;
  // Clear any prior automation, then start at full volume and decay.
  // Avoids the ramp-up from near-zero which iOS can silently skip.
  gain.gain.cancelScheduledValues(0);
  gain.gain.setValueAtTime(effectiveVolume, safeStart);
  gain.gain.exponentialRampToValueAtTime(0.001, safeStart + duration);
  osc.start(safeStart);
  osc.stop(safeStart + duration);
}

/** Ascending major chord fanfare: C5 → E5 → G5 */
export function playFinishSound() {
  try {
    const ctx = getAudioContext();
    const t = ctx.currentTime;
    playTone(ctx, 523, t, 0.3, 1.0);
    playTone(ctx, 659, t + 0.2, 0.3, 1.0);
    playTone(ctx, 784, t + 0.4, 0.5, 1.0);
  } catch {
    // Web Audio API not available
  }
}

/** Descending two-tone chime: G5 → C5 (signals rest) */
export function playRestStartSound() {
  try {
    const ctx = getAudioContext();
    const t = ctx.currentTime;
    playTone(ctx, 784, t, 0.25, 1.0);
    playTone(ctx, 523, t + 0.2, 0.35, 1.0);
  } catch {
    // Web Audio API not available
  }
}

/** Bright bell: quick ascending triad C6 → E6 → G6 with shimmer */
export function playWorkStartSound() {
  try {
    const ctx = getAudioContext();
    const t = ctx.currentTime;
    // Bright bell tones (octave higher for energy)
    playTone(ctx, 1047, t, 0.15, 0.9);       // C6
    playTone(ctx, 1319, t + 0.08, 0.15, 0.9); // E6
    playTone(ctx, 1568, t + 0.16, 0.3, 1.0);  // G6 (ring longer)
  } catch {
    // Web Audio API not available
  }
}

/** Short descending tone: subtle "powering down" for pause */
export function playPauseSound() {
  try {
    const ctx = getAudioContext();
    const t = ctx.currentTime;
    const effectiveVolume = 0.6 * _masterVolume;
    if (effectiveVolume <= 0) return;
    if (ctx.state === "suspended") ctx.resume();

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    if (_masterVolume > 1.0) {
      if (!_masterCompressor) {
        _masterCompressor = ctx.createDynamicsCompressor();
        _masterCompressor.threshold.value = -10;
        _masterCompressor.knee.value = 10;
        _masterCompressor.ratio.value = 4;
        _masterCompressor.attack.value = 0.003;
        _masterCompressor.release.value = 0.1;
        _masterCompressor.connect(ctx.destination);
      }
      gain.connect(_masterCompressor);
    } else {
      gain.connect(ctx.destination);
    }

    osc.type = "sine";
    const safeStart = Math.max(t, ctx.currentTime + 0.005);
    osc.frequency.setValueAtTime(500, safeStart);
    osc.frequency.exponentialRampToValueAtTime(350, safeStart + 0.1);
    gain.gain.value = effectiveVolume;
    gain.gain.cancelScheduledValues(0);
    gain.gain.setValueAtTime(effectiveVolume, safeStart);
    gain.gain.exponentialRampToValueAtTime(0.001, safeStart + 0.12);
    osc.start(safeStart);
    osc.stop(safeStart + 0.12);
  } catch {
    // Web Audio API not available
  }
}

/** Short ascending tone: subtle "powering up" for resume */
export function playResumeSound() {
  try {
    const ctx = getAudioContext();
    const t = ctx.currentTime;
    const effectiveVolume = 0.6 * _masterVolume;
    if (effectiveVolume <= 0) return;
    if (ctx.state === "suspended") ctx.resume();

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    if (_masterVolume > 1.0) {
      if (!_masterCompressor) {
        _masterCompressor = ctx.createDynamicsCompressor();
        _masterCompressor.threshold.value = -10;
        _masterCompressor.knee.value = 10;
        _masterCompressor.ratio.value = 4;
        _masterCompressor.attack.value = 0.003;
        _masterCompressor.release.value = 0.1;
        _masterCompressor.connect(ctx.destination);
      }
      gain.connect(_masterCompressor);
    } else {
      gain.connect(ctx.destination);
    }

    osc.type = "sine";
    const safeStart = Math.max(t, ctx.currentTime + 0.005);
    osc.frequency.setValueAtTime(350, safeStart);
    osc.frequency.exponentialRampToValueAtTime(500, safeStart + 0.1);
    gain.gain.value = effectiveVolume;
    gain.gain.cancelScheduledValues(0);
    gain.gain.setValueAtTime(effectiveVolume, safeStart);
    gain.gain.exponentialRampToValueAtTime(0.001, safeStart + 0.12);
    osc.start(safeStart);
    osc.stop(safeStart + 0.12);
  } catch {
    // Web Audio API not available
  }
}

/** Single short tick at A5 (880Hz) — countdown warning before work */
export function playCountdownDing() {
  try {
    const ctx = getAudioContext();
    const t = ctx.currentTime;
    playTone(ctx, 880, t, 0.08, 0.7);
  } catch {
    // Web Audio API not available
  }
}

/** Full re-warmup: resume AudioContext + replay silent WAV + set ambient.
 *  Call on visibilitychange → visible when the timer is active. */
export function warmAudioContext(): void {
  try {
    const ctx = getAudioContext();
    if (ctx.state === "suspended") {
      ctx.resume();
    }
  } catch {
    // Web Audio API not available
  }
  // Force re-unlock (flag was reset on hidden)
  _audioSessionUnlocked = false;
  resumeAudioContext();
}

/** Start a periodic silent oscillator (~30s) to prevent iOS from
 *  reclaiming the audio session while the timer is running. */
export function startKeepAlive(): void {
  if (_keepAliveInterval) return;
  _keepAliveInterval = setInterval(() => {
    try {
      const ctx = getAudioContext();
      if (ctx.state === "suspended") ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      gain.gain.value = 0;
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.01);
    } catch {
      // ignore
    }
  }, 30000);
}

/** Stop the periodic keep-alive oscillator. */
export function stopKeepAlive(): void {
  if (_keepAliveInterval) {
    clearInterval(_keepAliveInterval);
    _keepAliveInterval = null;
  }
}
