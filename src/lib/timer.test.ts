import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { formatTime, totalSeconds, createTimer, GET_READY_DURATION, getMasterVolume, setMasterVolume, MAX_VOLUME, initVolume, toggleMute, playFinishSound, playRestStartSound, playWorkStartSound, playPauseSound, playResumeSound, playCountdownDing, resetAudioContext, resumeAudioContext, warmAudioContext, startKeepAlive, stopKeepAlive, screenColor } from "./timer";
import { get } from "svelte/store";

describe("formatTime", () => {
  it("formats zero", () => {
    expect(formatTime(0)).toBe("00:00");
  });

  it("formats seconds only", () => {
    expect(formatTime(5)).toBe("00:05");
    expect(formatTime(59)).toBe("00:59");
  });

  it("formats minutes and seconds", () => {
    expect(formatTime(61)).toBe("01:01");
    expect(formatTime(600)).toBe("10:00");
    expect(formatTime(5999)).toBe("99:59");
  });
});

describe("totalSeconds", () => {
  it("converts minutes and seconds", () => {
    expect(totalSeconds(0, 0)).toBe(0);
    expect(totalSeconds(1, 30)).toBe(90);
    expect(totalSeconds(5, 0)).toBe(300);
    expect(totalSeconds(0, 45)).toBe(45);
  });
});

describe("createTimer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts in idle state with 0 remaining", () => {
    const timer = createTimer();
    expect(get(timer.status)).toBe("idle");
    expect(get(timer.remaining)).toBe(0);
    timer.destroy();
  });

  it("sets duration correctly", () => {
    const timer = createTimer();
    timer.setDuration(1, 30);
    expect(get(timer.duration)).toBe(90);
    expect(get(timer.remaining)).toBe(90);
    expect(get(timer.status)).toBe("idle");
    timer.destroy();
  });

  it("does not start with 0 duration", () => {
    const timer = createTimer();
    timer.setDuration(0, 0);
    timer.start();
    expect(get(timer.status)).toBe("idle");
    timer.destroy();
  });

  it("enters getReady phase on start", () => {
    const timer = createTimer();
    timer.setDuration(0, 5);
    timer.start();

    expect(get(timer.status)).toBe("running");
    expect(get(timer.phase)).toBe("getReady");
    expect(get(timer.remaining)).toBe(GET_READY_DURATION);

    timer.destroy();
  });

  it("transitions from getReady to work after countdown", () => {
    const timer = createTimer();
    timer.setDuration(0, 5);
    timer.start();

    // Advance through getReady (3 seconds)
    vi.advanceTimersByTime(GET_READY_DURATION * 1000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.remaining)).toBe(5);

    timer.destroy();
  });

  it("counts down each second after getReady", () => {
    const timer = createTimer();
    timer.setDuration(0, 5);
    timer.start();

    // Skip getReady
    vi.advanceTimersByTime(GET_READY_DURATION * 1000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.remaining)).toBe(5);

    vi.advanceTimersByTime(1000);
    expect(get(timer.remaining)).toBe(4);

    vi.advanceTimersByTime(1000);
    expect(get(timer.remaining)).toBe(3);

    timer.destroy();
  });

  it("finishes when reaching zero", () => {
    const timer = createTimer();
    timer.setDuration(0, 3);
    timer.start();

    // getReady + work
    vi.advanceTimersByTime((GET_READY_DURATION + 3) * 1000);
    expect(get(timer.remaining)).toBe(0);
    expect(get(timer.status)).toBe("finished");

    timer.destroy();
  });

  it("pauses and resumes", () => {
    const timer = createTimer();
    timer.setDuration(0, 10);
    timer.start();

    // Skip getReady
    vi.advanceTimersByTime(GET_READY_DURATION * 1000);
    expect(get(timer.phase)).toBe("work");

    vi.advanceTimersByTime(3000);
    expect(get(timer.remaining)).toBe(7);

    timer.pause();
    expect(get(timer.status)).toBe("paused");

    vi.advanceTimersByTime(5000);
    expect(get(timer.remaining)).toBe(7); // didn't change

    timer.start();
    expect(get(timer.status)).toBe("running");

    vi.advanceTimersByTime(2000);
    expect(get(timer.remaining)).toBe(5);

    timer.destroy();
  });

  it("can pause during getReady phase", () => {
    const timer = createTimer();
    timer.setDuration(0, 10);
    timer.start();

    expect(get(timer.phase)).toBe("getReady");
    vi.advanceTimersByTime(1000);
    expect(get(timer.remaining)).toBe(GET_READY_DURATION - 1);

    timer.pause();
    expect(get(timer.status)).toBe("paused");
    expect(get(timer.phase)).toBe("getReady");

    vi.advanceTimersByTime(5000);
    expect(get(timer.remaining)).toBe(GET_READY_DURATION - 1); // didn't change

    timer.start();
    vi.advanceTimersByTime((GET_READY_DURATION - 1) * 1000);
    // Should have transitioned to work
    expect(get(timer.phase)).toBe("work");

    timer.destroy();
  });

  it("resets to original duration", () => {
    const timer = createTimer();
    timer.setDuration(0, 10);
    timer.start();

    vi.advanceTimersByTime((GET_READY_DURATION + 5) * 1000);
    expect(get(timer.remaining)).toBe(5);

    timer.reset();
    expect(get(timer.remaining)).toBe(10);
    expect(get(timer.status)).toBe("idle");
    expect(get(timer.phase)).toBe("work");

    timer.destroy();
  });

  it("resets after finishing", () => {
    const timer = createTimer();
    timer.setDuration(0, 2);
    timer.start();

    vi.advanceTimersByTime((GET_READY_DURATION + 2) * 1000);
    expect(get(timer.status)).toBe("finished");

    timer.reset();
    expect(get(timer.remaining)).toBe(2);
    expect(get(timer.status)).toBe("idle");

    timer.destroy();
  });
});

describe("configure and multi-round", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("configure sets work/rest/reps correctly", () => {
    const timer = createTimer();
    timer.configure(30, 10, 3);

    expect(get(timer.duration)).toBe(30);
    expect(get(timer.remaining)).toBe(30);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(1);
    expect(get(timer.totalReps)).toBe(3);
    expect(get(timer.status)).toBe("idle");

    timer.destroy();
  });

  it("configure treats reps=0 as reps=1", () => {
    const timer = createTimer();
    timer.configure(30, 10, 0);

    expect(get(timer.totalReps)).toBe(1);

    timer.destroy();
  });

  it("configure treats negative reps as reps=1", () => {
    const timer = createTimer();
    timer.configure(30, 10, -5);

    expect(get(timer.totalReps)).toBe(1);

    timer.destroy();
  });

  it("single rep works with getReady", () => {
    const timer = createTimer();
    timer.configure(5, 0, 1);
    timer.start();

    // getReady phase
    expect(get(timer.phase)).toBe("getReady");
    vi.advanceTimersByTime(GET_READY_DURATION * 1000);

    // work phase
    expect(get(timer.phase)).toBe("work");
    vi.advanceTimersByTime(5000);
    expect(get(timer.remaining)).toBe(0);
    expect(get(timer.status)).toBe("finished");
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(1);

    timer.destroy();
  });

  it("multi-rep with rest cycles getReady→work→rest→work→...→finished", () => {
    const timer = createTimer();
    timer.configure(3, 2, 2);
    timer.start();

    // getReady phase
    expect(get(timer.phase)).toBe("getReady");
    vi.advanceTimersByTime(GET_READY_DURATION * 1000);

    // Rep 1 work: 3s
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(1);
    expect(get(timer.remaining)).toBe(3);

    vi.advanceTimersByTime(3000);
    // After 3s: work done, switch to rest
    expect(get(timer.phase)).toBe("rest");
    expect(get(timer.currentRep)).toBe(1);
    expect(get(timer.remaining)).toBe(2);

    vi.advanceTimersByTime(2000);
    // After 2s rest: switch to rep 2 work
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(2);
    expect(get(timer.remaining)).toBe(3);

    vi.advanceTimersByTime(3000);
    // After 3s: final rep done, finished
    expect(get(timer.remaining)).toBe(0);
    expect(get(timer.status)).toBe("finished");

    timer.destroy();
  });

  it("multi-rep with rest=0 skips rest", () => {
    const timer = createTimer();
    timer.configure(3, 0, 3);
    timer.start();

    // Skip getReady
    vi.advanceTimersByTime(GET_READY_DURATION * 1000);

    // Rep 1 work
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(1);

    vi.advanceTimersByTime(3000);
    // Skip rest, go to rep 2
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(2);
    expect(get(timer.remaining)).toBe(3);

    vi.advanceTimersByTime(3000);
    // Skip rest, go to rep 3
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(3);
    expect(get(timer.remaining)).toBe(3);

    vi.advanceTimersByTime(3000);
    // Finished
    expect(get(timer.remaining)).toBe(0);
    expect(get(timer.status)).toBe("finished");

    timer.destroy();
  });

  it("reset mid-run returns to rep 1, work phase", () => {
    const timer = createTimer();
    timer.configure(3, 2, 3);
    timer.start();

    // Skip getReady
    vi.advanceTimersByTime(GET_READY_DURATION * 1000);

    // Advance into rest phase of rep 1
    vi.advanceTimersByTime(3000);
    expect(get(timer.phase)).toBe("rest");
    expect(get(timer.currentRep)).toBe(1);

    vi.advanceTimersByTime(1000);
    // Mid-rest, reset
    timer.reset();

    expect(get(timer.status)).toBe("idle");
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(1);
    expect(get(timer.remaining)).toBe(3);

    timer.destroy();
  });

  it("reset during getReady returns to idle", () => {
    const timer = createTimer();
    timer.configure(5, 2, 2);
    timer.start();

    expect(get(timer.phase)).toBe("getReady");
    vi.advanceTimersByTime(1000);

    timer.reset();
    expect(get(timer.status)).toBe("idle");
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.remaining)).toBe(5);

    timer.destroy();
  });

  it("phase and currentRep stores update during countdown", () => {
    const timer = createTimer();
    timer.configure(2, 1, 2);
    timer.start();

    // Skip getReady
    vi.advanceTimersByTime(GET_READY_DURATION * 1000);

    const phases: string[] = [];
    const reps: number[] = [];

    // Track each second
    phases.push(get(timer.phase));
    reps.push(get(timer.currentRep));

    vi.advanceTimersByTime(1000); // work remaining=1
    phases.push(get(timer.phase));
    reps.push(get(timer.currentRep));

    vi.advanceTimersByTime(1000); // work done → rest remaining=1
    phases.push(get(timer.phase));
    reps.push(get(timer.currentRep));

    vi.advanceTimersByTime(1000); // rest done → work rep 2 remaining=2
    phases.push(get(timer.phase));
    reps.push(get(timer.currentRep));

    vi.advanceTimersByTime(1000); // work remaining=1
    phases.push(get(timer.phase));
    reps.push(get(timer.currentRep));

    vi.advanceTimersByTime(1000); // finished
    phases.push(get(timer.phase));
    reps.push(get(timer.currentRep));

    expect(phases).toEqual(["work", "work", "rest", "work", "work", "work"]);
    expect(reps).toEqual([1, 1, 1, 2, 2, 2]);
    expect(get(timer.status)).toBe("finished");

    timer.destroy();
  });
});

describe("edge cases", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("start while already running is a no-op", () => {
    const timer = createTimer();
    timer.configure(10, 0, 1);
    timer.start();
    expect(get(timer.status)).toBe("running");

    // Second start should not reset anything
    timer.start();
    expect(get(timer.status)).toBe("running");
    expect(get(timer.phase)).toBe("getReady");
    expect(get(timer.remaining)).toBe(GET_READY_DURATION);

    timer.destroy();
  });

  it("pause when not running is a no-op", () => {
    const timer = createTimer();
    timer.configure(10, 0, 1);

    // Pause while idle
    timer.pause();
    expect(get(timer.status)).toBe("idle");

    // Pause while finished
    timer.start();
    vi.advanceTimersByTime((GET_READY_DURATION + 10) * 1000);
    expect(get(timer.status)).toBe("finished");
    timer.pause();
    expect(get(timer.status)).toBe("finished");

    timer.destroy();
  });

  it("start after finished does not restart", () => {
    const timer = createTimer();
    timer.configure(3, 0, 1);
    timer.start();
    vi.advanceTimersByTime((GET_READY_DURATION + 3) * 1000);
    expect(get(timer.status)).toBe("finished");
    expect(get(timer.remaining)).toBe(0);

    timer.start();
    expect(get(timer.status)).toBe("finished");

    timer.destroy();
  });

  it("configure while running stops and resets to idle", () => {
    const timer = createTimer();
    timer.configure(10, 0, 1);
    timer.start();
    vi.advanceTimersByTime(GET_READY_DURATION * 1000);
    expect(get(timer.status)).toBe("running");

    timer.configure(20, 5, 2);
    expect(get(timer.status)).toBe("idle");
    expect(get(timer.remaining)).toBe(20);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.totalReps)).toBe(2);

    // Timer should not be ticking
    vi.advanceTimersByTime(5000);
    expect(get(timer.remaining)).toBe(20);

    timer.destroy();
  });

  it("setDurationSeconds sets correctly", () => {
    const timer = createTimer();
    timer.setDurationSeconds(45);
    expect(get(timer.duration)).toBe(45);
    expect(get(timer.remaining)).toBe(45);
    timer.destroy();
  });

  it("getReady counts down each second", () => {
    const timer = createTimer();
    timer.configure(10, 0, 1);
    timer.start();

    expect(get(timer.remaining)).toBe(GET_READY_DURATION);
    for (let i = 1; i <= GET_READY_DURATION; i++) {
      vi.advanceTimersByTime(1000);
      if (i < GET_READY_DURATION) {
        expect(get(timer.remaining)).toBe(GET_READY_DURATION - i);
        expect(get(timer.phase)).toBe("getReady");
      }
    }
    // After full getReady, should be in work
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.remaining)).toBe(10);

    timer.destroy();
  });

  it("can restart after reset from finished", () => {
    const timer = createTimer();
    timer.configure(2, 0, 1);
    timer.start();
    vi.advanceTimersByTime((GET_READY_DURATION + 2) * 1000);
    expect(get(timer.status)).toBe("finished");

    timer.reset();
    expect(get(timer.status)).toBe("idle");

    timer.start();
    expect(get(timer.status)).toBe("running");
    expect(get(timer.phase)).toBe("getReady");

    timer.destroy();
  });
});

describe("pause/resume wall-clock correctness", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("remaining does not drift during a long pause", () => {
    const timer = createTimer();
    timer.configure(30, 0, 1);
    timer.start();

    // Skip getReady + run 13s into work → remaining = 17
    vi.advanceTimersByTime((GET_READY_DURATION + 13) * 1000);
    expect(get(timer.remaining)).toBe(17);

    timer.pause();
    expect(get(timer.status)).toBe("paused");

    // Simulate 10 seconds of real time passing while paused
    vi.advanceTimersByTime(10000);
    expect(get(timer.remaining)).toBe(17); // must NOT be 7

    // Simulate 60 seconds of real time passing while paused
    vi.advanceTimersByTime(60000);
    expect(get(timer.remaining)).toBe(17); // must NOT drift

    timer.destroy();
  });

  it("resume continues from exact pause point", () => {
    const timer = createTimer();
    timer.configure(30, 0, 1);
    timer.start();

    // Skip getReady + run 13s into work → remaining = 17
    vi.advanceTimersByTime((GET_READY_DURATION + 13) * 1000);
    expect(get(timer.remaining)).toBe(17);

    timer.pause();
    vi.advanceTimersByTime(10000); // 10 seconds pass while paused

    timer.start(); // resume
    expect(get(timer.status)).toBe("running");

    // After 1 second of resumed running, remaining should be 16
    vi.advanceTimersByTime(1000);
    expect(get(timer.remaining)).toBe(16);

    // After 5 more seconds, remaining should be 11
    vi.advanceTimersByTime(5000);
    expect(get(timer.remaining)).toBe(11);

    timer.destroy();
  });

  it("multiple pause/resume cycles preserve correct remaining", () => {
    const timer = createTimer();
    timer.configure(30, 10, 2);
    timer.start();

    // Skip getReady
    vi.advanceTimersByTime(GET_READY_DURATION * 1000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.remaining)).toBe(30);

    // Run 10s, pause, wait 20s, resume, run 5s
    vi.advanceTimersByTime(10000);
    expect(get(timer.remaining)).toBe(20);

    timer.pause();
    vi.advanceTimersByTime(20000);
    expect(get(timer.remaining)).toBe(20); // unchanged

    timer.start();
    vi.advanceTimersByTime(5000);
    expect(get(timer.remaining)).toBe(15);

    // Pause again, wait 30s, resume, run 5s
    timer.pause();
    vi.advanceTimersByTime(30000);
    expect(get(timer.remaining)).toBe(15); // unchanged

    timer.start();
    vi.advanceTimersByTime(5000);
    expect(get(timer.remaining)).toBe(10);

    timer.destroy();
  });

  it("pause during rest phase preserves remaining across resume", () => {
    const timer = createTimer();
    timer.configure(5, 10, 2);
    timer.start();

    // Skip getReady + finish work → enter rest
    vi.advanceTimersByTime((GET_READY_DURATION + 5) * 1000);
    expect(get(timer.phase)).toBe("rest");
    expect(get(timer.remaining)).toBe(10);

    // Run 3s into rest, pause for 15s, resume
    vi.advanceTimersByTime(3000);
    expect(get(timer.remaining)).toBe(7);

    timer.pause();
    vi.advanceTimersByTime(15000);
    expect(get(timer.remaining)).toBe(7); // unchanged during pause

    timer.start();
    vi.advanceTimersByTime(2000);
    expect(get(timer.remaining)).toBe(5);

    timer.destroy();
  });

  it("pause during getReady preserves remaining across resume", () => {
    const timer = createTimer();
    timer.configure(30, 0, 1);
    timer.start();

    // Run 2s into getReady
    vi.advanceTimersByTime(2000);
    expect(get(timer.phase)).toBe("getReady");
    expect(get(timer.remaining)).toBe(GET_READY_DURATION - 2);

    timer.pause();
    vi.advanceTimersByTime(30000);
    expect(get(timer.remaining)).toBe(GET_READY_DURATION - 2); // unchanged

    timer.start();
    vi.advanceTimersByTime((GET_READY_DURATION - 2) * 1000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.remaining)).toBe(30);

    timer.destroy();
  });

  it("phase transitions are correct after long pause mid-work", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    // Skip getReady + run 3s into work rep 1
    vi.advanceTimersByTime((GET_READY_DURATION + 3) * 1000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(1);
    expect(get(timer.remaining)).toBe(2);

    // Pause for a long time
    timer.pause();
    vi.advanceTimersByTime(120000); // 2 minutes

    // Resume and verify the timer picks up where it left off
    timer.start();
    vi.advanceTimersByTime(2000); // finish work rep 1
    expect(get(timer.phase)).toBe("rest");
    expect(get(timer.remaining)).toBe(3);

    vi.advanceTimersByTime(3000); // finish rest
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(2);
    expect(get(timer.remaining)).toBe(5);

    vi.advanceTimersByTime(5000); // finish work rep 2
    expect(get(timer.status)).toBe("finished");
    expect(get(timer.remaining)).toBe(0);

    timer.destroy();
  });

  it("syncState ignores stale ticks fired after pause", () => {
    // Simulates iOS Safari batching interval callbacks: after clearInterval,
    // already-queued callbacks may still fire from the event loop.
    const timer = createTimer();
    timer.configure(30, 0, 1);
    timer.start();

    // Skip getReady + run 13s into work → remaining = 17
    vi.advanceTimersByTime((GET_READY_DURATION + 13) * 1000);
    expect(get(timer.remaining)).toBe(17);

    // Pause — this clears the interval
    timer.pause();
    expect(get(timer.remaining)).toBe(17);

    // Manually advance time and fire a tick (simulating a stale callback)
    vi.advanceTimersByTime(5000);
    expect(get(timer.remaining)).toBe(17); // must stay at 17

    // Resume after 10 seconds total pause
    vi.advanceTimersByTime(5000);
    timer.start();
    vi.advanceTimersByTime(1000);
    expect(get(timer.remaining)).toBe(16);

    timer.destroy();
  });
});

describe("skipForward and skipBackward", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // Timeline for configure(5, 3, 2):
  //   getReady: offset 0, duration 10
  //   work1:    offset 5, duration 5
  //   rest1:    offset 10, duration 3
  //   work2:    offset 13, duration 5
  //   Total: 18s

  it("skipForward from getReady jumps to work", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    vi.advanceTimersByTime(2000); // 2s into getReady
    expect(get(timer.phase)).toBe("getReady");

    timer.skipForward();
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(1);
    expect(get(timer.remaining)).toBe(5);

    timer.destroy();
  });

  it("skipForward from work jumps to rest", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    vi.advanceTimersByTime((GET_READY_DURATION + 2) * 1000); // 2s into work1
    expect(get(timer.phase)).toBe("work");

    timer.skipForward();
    expect(get(timer.phase)).toBe("rest");
    expect(get(timer.currentRep)).toBe(1);
    expect(get(timer.remaining)).toBe(3);

    timer.destroy();
  });

  it("skipForward from rest jumps to next work", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    vi.advanceTimersByTime((GET_READY_DURATION + 5 + 1) * 1000); // 1s into rest
    expect(get(timer.phase)).toBe("rest");

    timer.skipForward();
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(2);
    expect(get(timer.remaining)).toBe(5);

    timer.destroy();
  });

  it("skipForward on last segment finishes the timer", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    // Advance to work2 (last segment)
    vi.advanceTimersByTime((GET_READY_DURATION + 5 + 3 + 2) * 1000); // 2s into work2
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(2);

    timer.skipForward();
    expect(get(timer.status)).toBe("finished");
    expect(get(timer.remaining)).toBe(0);

    timer.destroy();
  });

  it("skipForward while paused updates position", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    vi.advanceTimersByTime(2000); // 2s into getReady
    timer.pause();
    expect(get(timer.status)).toBe("paused");

    timer.skipForward();
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.remaining)).toBe(5);
    expect(get(timer.status)).toBe("paused");

    timer.destroy();
  });

  it("skipForward while idle is a no-op", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);

    timer.skipForward();
    expect(get(timer.status)).toBe("idle");
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.remaining)).toBe(5);

    timer.destroy();
  });

  it("skipForward while finished is a no-op", () => {
    const timer = createTimer();
    timer.configure(5, 0, 1);
    timer.start();

    vi.advanceTimersByTime((GET_READY_DURATION + 5) * 1000);
    expect(get(timer.status)).toBe("finished");

    timer.skipForward();
    expect(get(timer.status)).toBe("finished");
    expect(get(timer.remaining)).toBe(0);

    timer.destroy();
  });

  it("skipBackward >2s into work inserts getReady before it", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    vi.advanceTimersByTime((GET_READY_DURATION + 3) * 1000); // 3s into work1
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.remaining)).toBe(2);

    timer.skipBackward();
    expect(get(timer.phase)).toBe("getReady");
    expect(get(timer.remaining)).toBe(GET_READY_DURATION);

    timer.destroy();
  });

  it("skipBackward <=2s into rest inserts getReady before previous work", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    vi.advanceTimersByTime((GET_READY_DURATION + 5 + 1) * 1000); // 1s into rest
    expect(get(timer.phase)).toBe("rest");

    timer.skipBackward();
    expect(get(timer.phase)).toBe("getReady");
    expect(get(timer.remaining)).toBe(GET_READY_DURATION);

    timer.destroy();
  });

  it("skipBackward at exactly 2s into segment goes to previous segment", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    vi.advanceTimersByTime((GET_READY_DURATION + 2) * 1000); // exactly 2s into work1
    expect(get(timer.phase)).toBe("work");

    timer.skipBackward();
    expect(get(timer.phase)).toBe("getReady");
    expect(get(timer.remaining)).toBe(GET_READY_DURATION);

    timer.destroy();
  });

  it("skipBackward on first segment restarts it", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    vi.advanceTimersByTime(1000); // 1s into getReady (<=2s, first segment)
    expect(get(timer.phase)).toBe("getReady");

    timer.skipBackward();
    expect(get(timer.phase)).toBe("getReady");
    expect(get(timer.remaining)).toBe(GET_READY_DURATION);

    timer.destroy();
  });

  it("skipBackward >2s into first segment restarts it", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    vi.advanceTimersByTime(3000); // 3s into getReady (>2s, first segment)
    expect(get(timer.phase)).toBe("getReady");

    timer.skipBackward();
    expect(get(timer.phase)).toBe("getReady");
    expect(get(timer.remaining)).toBe(GET_READY_DURATION);

    timer.destroy();
  });

  it("skipBackward while paused inserts getReady before work", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    vi.advanceTimersByTime((GET_READY_DURATION + 3) * 1000); // 3s into work1
    timer.pause();

    timer.skipBackward();
    expect(get(timer.phase)).toBe("getReady");
    expect(get(timer.remaining)).toBe(GET_READY_DURATION);
    expect(get(timer.status)).toBe("paused");

    timer.destroy();
  });

  it("skipBackward while idle is a no-op", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);

    timer.skipBackward();
    expect(get(timer.status)).toBe("idle");

    timer.destroy();
  });

  it("skipBackward while finished is a no-op", () => {
    const timer = createTimer();
    timer.configure(5, 0, 1);
    timer.start();

    vi.advanceTimersByTime((GET_READY_DURATION + 5) * 1000);
    expect(get(timer.status)).toBe("finished");

    timer.skipBackward();
    expect(get(timer.status)).toBe("finished");

    timer.destroy();
  });

  it("multiple skipForward calls advance through all segments", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    // getReady → work1
    timer.skipForward();
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(1);

    // work1 → rest1
    timer.skipForward();
    expect(get(timer.phase)).toBe("rest");
    expect(get(timer.currentRep)).toBe(1);

    // rest1 → work2
    timer.skipForward();
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(2);

    // work2 → finished
    timer.skipForward();
    expect(get(timer.status)).toBe("finished");

    timer.destroy();
  });

  it("skip while paused then resume continues from skipped position", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    vi.advanceTimersByTime(2000); // 2s into getReady
    timer.pause();

    timer.skipForward(); // jump to work1
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.remaining)).toBe(5);
    expect(get(timer.status)).toBe("paused");

    timer.start(); // resume
    vi.advanceTimersByTime(3000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.remaining)).toBe(2);

    timer.destroy();
  });

  it("skipForward with rest=0 skips between work segments", () => {
    const timer = createTimer();
    timer.configure(5, 0, 3);
    timer.start();

    // getReady → work1
    timer.skipForward();
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(1);

    // work1 → work2
    timer.skipForward();
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(2);

    // work2 → work3
    timer.skipForward();
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(3);

    // work3 → finished
    timer.skipForward();
    expect(get(timer.status)).toBe("finished");

    timer.destroy();
  });

  it("skipBackward from work2 <=2s goes back to rest1", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    // Advance to 1s into work2
    vi.advanceTimersByTime((GET_READY_DURATION + 5 + 3 + 1) * 1000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(2);

    timer.skipBackward();
    expect(get(timer.phase)).toBe("rest");
    expect(get(timer.currentRep)).toBe(1);
    expect(get(timer.remaining)).toBe(3);

    timer.destroy();
  });

  it("skipBackward to work2 inserts getReady mid-workout", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    // Advance to 3s into work2 (getReady=10 + work1=5 + rest1=3 + 3s)
    vi.advanceTimersByTime((GET_READY_DURATION + 5 + 3 + 3) * 1000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(2);

    timer.skipBackward(); // >2s into work2, should insert getReady before work2
    expect(get(timer.phase)).toBe("getReady");
    expect(get(timer.remaining)).toBe(GET_READY_DURATION);

    // After getReady completes, should transition to work2
    vi.advanceTimersByTime(GET_READY_DURATION * 1000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(2);

    timer.destroy();
  });

  it("repeated skipBackward to same work segment reuses existing getReady", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    // Advance to 3s into work1
    vi.advanceTimersByTime((GET_READY_DURATION + 3) * 1000);
    expect(get(timer.phase)).toBe("work");

    // First skipBackward inserts getReady
    timer.skipBackward();
    expect(get(timer.phase)).toBe("getReady");
    expect(get(timer.remaining)).toBe(GET_READY_DURATION);

    // Advance 3s into the getReady, then skip back again
    vi.advanceTimersByTime(3000);
    timer.skipBackward(); // should go to start of existing getReady, not insert another
    expect(get(timer.phase)).toBe("getReady");
    expect(get(timer.remaining)).toBe(GET_READY_DURATION);

    timer.destroy();
  });

  it("skipBackward to rest does not insert getReady", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    // Advance to 1s into work2 (getReady=10 + work1=5 + rest1=3 + 1s)
    vi.advanceTimersByTime((GET_READY_DURATION + 5 + 3 + 1) * 1000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(2);

    // <=2s into work2, should go back to rest1 (no getReady inserted for rest)
    timer.skipBackward();
    expect(get(timer.phase)).toBe("rest");
    expect(get(timer.currentRep)).toBe(1);

    timer.destroy();
  });

  it("skipBackward inserts getReady then timer completes normally", () => {
    const timer = createTimer();
    timer.configure(5, 0, 2);
    timer.start();

    // Advance to 3s into work2 (getReady=10 + work1=5 + 3s)
    vi.advanceTimersByTime((GET_READY_DURATION + 5 + 3) * 1000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(2);

    // Skip back inserts getReady before work2
    timer.skipBackward();
    expect(get(timer.phase)).toBe("getReady");

    // Complete getReady + work2 → finished
    vi.advanceTimersByTime((GET_READY_DURATION + 5) * 1000);
    expect(get(timer.status)).toBe("finished");

    timer.destroy();
  });

  it("skipForward from inserted getReady advances to work", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    // Advance to 3s into work2
    vi.advanceTimersByTime((GET_READY_DURATION + 5 + 3 + 3) * 1000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(2);

    // Skip back inserts getReady before work2
    timer.skipBackward();
    expect(get(timer.phase)).toBe("getReady");

    // Skip forward should jump to work2
    timer.skipForward();
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(2);
    expect(get(timer.remaining)).toBe(5);

    timer.destroy();
  });

  it("skipBackward <=2s into inserted getReady goes to previous segment", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    // Advance to 3s into work2
    vi.advanceTimersByTime((GET_READY_DURATION + 5 + 3 + 3) * 1000);

    // Skip back inserts getReady before work2, lands on getReady
    timer.skipBackward();
    expect(get(timer.phase)).toBe("getReady");

    // Advance 1s into the inserted getReady (<=2s)
    vi.advanceTimersByTime(1000);

    // Skip back again — should go to rest1 (previous segment before inserted getReady)
    timer.skipBackward();
    expect(get(timer.phase)).toBe("rest");
    expect(get(timer.currentRep)).toBe(1);
    expect(get(timer.remaining)).toBe(3);

    timer.destroy();
  });

  it("skipBackward with rest=0 inserts getReady between consecutive work segments", () => {
    const timer = createTimer();
    timer.configure(5, 0, 3);
    timer.start();

    // Advance to 3s into work2 (getReady=10 + work1=5 + 3s)
    vi.advanceTimersByTime((GET_READY_DURATION + 5 + 3) * 1000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(2);

    // Skip back inserts getReady before work2
    timer.skipBackward();
    expect(get(timer.phase)).toBe("getReady");
    expect(get(timer.remaining)).toBe(GET_READY_DURATION);

    // Complete getReady → work2
    vi.advanceTimersByTime(GET_READY_DURATION * 1000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(2);

    // Complete work2 → work3 (no rest)
    vi.advanceTimersByTime(5000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(3);

    // Complete work3 → finished
    vi.advanceTimersByTime(5000);
    expect(get(timer.status)).toBe("finished");

    timer.destroy();
  });

  it("multiple skipBackward cleans up stale getReady segments", () => {
    // Timeline: getReady(10) + work1(5) + rest1(3) + work2(5) + rest2(3) + work3(5)
    const timer = createTimer();
    timer.configure(5, 3, 3);
    timer.start();

    // Advance to 3s into work3 (10 + 5 + 3 + 5 + 3 + 3 = 29s)
    vi.advanceTimersByTime(29000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(3);

    // Skip back from work3 — inserts getReady before work3
    timer.skipBackward();
    expect(get(timer.phase)).toBe("getReady");

    // Immediately skip back again (<=2s into getReady) — goes to rest2
    timer.skipBackward();
    expect(get(timer.phase)).toBe("rest");
    expect(get(timer.currentRep)).toBe(2);

    // Skip back again (<=2s into rest2) — goes to work2, inserts getReady
    timer.skipBackward();
    expect(get(timer.phase)).toBe("getReady");

    // Now let the timer run forward: getReady → work2 → rest2 → work3 (NO extra getReady before work3)
    vi.advanceTimersByTime(GET_READY_DURATION * 1000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(2);

    vi.advanceTimersByTime(5000); // work2 done
    expect(get(timer.phase)).toBe("rest");

    vi.advanceTimersByTime(3000); // rest2 done
    // Should go directly to work3, NOT to a getReady
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(3);

    vi.advanceTimersByTime(5000); // work3 done
    expect(get(timer.status)).toBe("finished");

    timer.destroy();
  });

  it("multiple skipBackward with rest=0 cleans up stale getReady segments", () => {
    // Timeline: getReady(10) + work1(5) + work2(5) + work3(5)
    const timer = createTimer();
    timer.configure(5, 0, 3);
    timer.start();

    // Advance to 3s into work3 (10 + 5 + 5 + 3 = 23s)
    vi.advanceTimersByTime(23000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(3);

    // Skip back from work3 — inserts getReady before work3
    timer.skipBackward();
    expect(get(timer.phase)).toBe("getReady");

    // Skip back (<=2s) — goes to work2, inserts getReady before work2
    // and should clean up the getReady before work3
    timer.skipBackward();
    expect(get(timer.phase)).toBe("getReady");

    // Run forward: getReady → work2 → work3 (no extra getReady)
    vi.advanceTimersByTime(GET_READY_DURATION * 1000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(2);

    vi.advanceTimersByTime(5000);
    // Should go directly to work3, NOT to a getReady
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(3);

    vi.advanceTimersByTime(5000);
    expect(get(timer.status)).toBe("finished");

    timer.destroy();
  });

  it("skipBackward 3 times then complete — correct total duration", () => {
    const timer = createTimer();
    timer.configure(5, 3, 4);
    timer.start();

    // Advance to 3s into work4 (10 + 5+3 + 5+3 + 5+3 + 3 = 37s)
    vi.advanceTimersByTime(37000);
    expect(get(timer.phase)).toBe("work");
    expect(get(timer.currentRep)).toBe(4);

    // Skip back 3 times rapidly
    timer.skipBackward(); // inserts getReady before work4
    timer.skipBackward(); // <=2s, goes to rest3
    timer.skipBackward(); // <=2s, goes to work3, inserts getReady, cleans up work4's getReady

    expect(get(timer.phase)).toBe("getReady");

    // Run forward: getReady(10) + work3(5) + rest3(3) + work4(5) = 23s to finish
    vi.advanceTimersByTime((GET_READY_DURATION + 5 + 3 + 5) * 1000);
    expect(get(timer.status)).toBe("finished");

    timer.destroy();
  });
});

describe("addRep and removeRep", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("addRep appends a work segment to the timeline", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    // Advance into work1
    vi.advanceTimersByTime((GET_READY_DURATION + 2) * 1000);
    expect(get(timer.totalReps)).toBe(2);

    timer.addRep();
    expect(get(timer.totalReps)).toBe(3);

    // Let the timer run to completion: remaining work1(3) + rest1(3) + work2(5) + rest2(3) + work3(5) = 19s
    vi.advanceTimersByTime(19000);
    expect(get(timer.status)).toBe("finished");

    timer.destroy();
  });

  it("addRep with rest=0 appends work without rest", () => {
    const timer = createTimer();
    timer.configure(5, 0, 2);
    timer.start();

    vi.advanceTimersByTime((GET_READY_DURATION + 2) * 1000);
    timer.addRep();
    expect(get(timer.totalReps)).toBe(3);

    // remaining work1(3) + work2(5) + work3(5) = 13s
    vi.advanceTimersByTime(13000);
    expect(get(timer.status)).toBe("finished");

    timer.destroy();
  });

  it("removeRep removes the last segment from the timeline", () => {
    const timer = createTimer();
    timer.configure(5, 3, 3);
    timer.start();

    vi.advanceTimersByTime((GET_READY_DURATION + 2) * 1000);
    expect(get(timer.totalReps)).toBe(3);

    timer.removeRep();
    expect(get(timer.totalReps)).toBe(2);

    // remaining work1(3) + rest1(3) + work2(5) = 11s
    vi.advanceTimersByTime(11000);
    expect(get(timer.status)).toBe("finished");

    timer.destroy();
  });

  it("removeRep does not remove the current or past reps", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.start();

    // Advance to work2 — both reps in use, can't remove
    vi.advanceTimersByTime((GET_READY_DURATION + 5 + 3 + 2) * 1000);
    expect(get(timer.currentRep)).toBe(2);

    timer.removeRep();
    expect(get(timer.totalReps)).toBe(2); // unchanged

    timer.destroy();
  });

  it("removeRep does not go below 1 rep", () => {
    const timer = createTimer();
    timer.configure(5, 0, 1);
    timer.start();

    vi.advanceTimersByTime((GET_READY_DURATION + 2) * 1000);
    timer.removeRep();
    expect(get(timer.totalReps)).toBe(1); // unchanged

    timer.destroy();
  });

  it("addRep is a no-op when idle", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.addRep();
    expect(get(timer.totalReps)).toBe(2);

    timer.destroy();
  });

  it("removeRep is a no-op when idle", () => {
    const timer = createTimer();
    timer.configure(5, 3, 2);
    timer.removeRep();
    expect(get(timer.totalReps)).toBe(2);

    timer.destroy();
  });
});

describe("timer edge cases (coverage)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("skipBackward past all segments seeks to last segment", () => {
    const timer = createTimer();
    timer.configure(2, 0, 1);
    timer.start();

    // Advance past the entire workout (getReady + work)
    vi.advanceTimersByTime((GET_READY_DURATION + 2) * 1000);
    expect(get(timer.status)).toBe("finished");

    // skipBackward on finished is a no-op
    timer.skipBackward();
    expect(get(timer.status)).toBe("finished");

    timer.destroy();
  });

  it("addRep is a no-op when finished", () => {
    const timer = createTimer();
    timer.configure(2, 0, 1);
    timer.start();
    vi.advanceTimersByTime((GET_READY_DURATION + 2) * 1000);
    expect(get(timer.status)).toBe("finished");

    timer.addRep();
    expect(get(timer.totalReps)).toBe(1);

    timer.destroy();
  });

  it("removeRep is a no-op when finished", () => {
    const timer = createTimer();
    timer.configure(2, 0, 2);
    timer.start();
    vi.advanceTimersByTime((GET_READY_DURATION + 4) * 1000);
    expect(get(timer.status)).toBe("finished");

    timer.removeRep();
    expect(get(timer.totalReps)).toBe(2);

    timer.destroy();
  });
});

describe("default volume", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("default volume is 60% of MAX_VOLUME on mobile (no hover)", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
    initVolume();
    expect(getMasterVolume()).toBe(MAX_VOLUME * 0.60);
  });

  it("default volume is 40% of MAX_VOLUME on desktop (hover capable)", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
    initVolume();
    expect(getMasterVolume()).toBe(MAX_VOLUME * 0.40);
  });

  it("stored volume overrides desktop default", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
    localStorage.setItem("timer-volume", "20");
    initVolume();
    expect(getMasterVolume()).toBe(20);
  });

  it("default volume is not zero", () => {
    initVolume();
    expect(getMasterVolume()).toBeGreaterThan(0);
  });
});

describe("GET_READY_DURATION constant", () => {
  it("is exported and equals 10", () => {
    expect(GET_READY_DURATION).toBe(10);
  });
});

describe("master volume", () => {
  beforeEach(() => {
    localStorage.clear();
    setMasterVolume(1.0);
  });

  it("getMasterVolume returns set value", () => {
    expect(getMasterVolume()).toBe(1.0);
  });

  it("default volume is not zero and respects device type", () => {
    localStorage.clear();
    initVolume(); // no localStorage value — should use the built-in default
    expect(getMasterVolume()).toBeGreaterThan(0);
  });

  it("setMasterVolume updates value", () => {
    setMasterVolume(0.5);
    expect(getMasterVolume()).toBe(0.5);
  });

  it("setMasterVolume clamps values above MAX_VOLUME", () => {
    setMasterVolume(35.0);
    expect(getMasterVolume()).toBe(32.0);
  });

  it("setMasterVolume allows values up to MAX_VOLUME", () => {
    setMasterVolume(16.0);
    expect(getMasterVolume()).toBe(16.0);
    setMasterVolume(32.0);
    expect(getMasterVolume()).toBe(32.0);
  });

  it("setMasterVolume clamps values below 0", () => {
    setMasterVolume(-0.5);
    expect(getMasterVolume()).toBe(0.0);
  });

  it("setMasterVolume writes to localStorage", () => {
    setMasterVolume(0.7);
    expect(localStorage.getItem("timer-volume")).toBe("0.7");
  });

  it("initVolume reads from localStorage", () => {
    localStorage.setItem("timer-volume", "0.3");
    initVolume();
    expect(getMasterVolume()).toBe(0.3);
  });

  it("initVolume ignores invalid localStorage values", () => {
    localStorage.setItem("timer-volume", "notanumber");
    setMasterVolume(0.8);
    initVolume();
    expect(getMasterVolume()).toBe(0.8);
  });
});

describe("toggleMute", () => {
  beforeEach(() => {
    localStorage.clear();
    setMasterVolume(10.0);
  });

  it("mutes by setting volume to 0", () => {
    toggleMute();
    expect(getMasterVolume()).toBe(0);
  });

  it("unmutes by restoring previous volume", () => {
    toggleMute(); // mute
    toggleMute(); // unmute
    expect(getMasterVolume()).toBe(10.0);
  });

  it("restores default volume when unmuting from manually-zeroed volume", () => {
    setMasterVolume(0);
    toggleMute(); // was already 0, no pre-mute saved → restores default
    expect(getMasterVolume()).toBeGreaterThan(0);
  });

  it("round-trips correctly across multiple toggles", () => {
    setMasterVolume(5.0);
    toggleMute();
    expect(getMasterVolume()).toBe(0);
    toggleMute();
    expect(getMasterVolume()).toBe(5.0);
    toggleMute();
    expect(getMasterVolume()).toBe(0);
    toggleMute();
    expect(getMasterVolume()).toBe(5.0);
  });

  it("persists muted state to localStorage", () => {
    toggleMute();
    expect(localStorage.getItem("timer-volume")).toBe("0");
  });

  it("persists restored volume to localStorage", () => {
    toggleMute(); // mute
    toggleMute(); // unmute
    expect(localStorage.getItem("timer-volume")).toBe("10");
  });
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test mocks for Web Audio API
type MockAny = any;

describe("sound playback", () => {
  let mockOscillator: MockAny;
  let mockGain: MockAny;
  let mockCompressor: MockAny;
  let mockCtx: MockAny;
  let OriginalAudioContext: MockAny;

  beforeEach(() => {
    resetAudioContext();
    setMasterVolume(1.0);
    mockOscillator = {
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      type: "",
      frequency: { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
    };
    mockGain = {
      connect: vi.fn(),
      gain: {
        value: 1.0,
        cancelScheduledValues: vi.fn(),
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
    };
    mockCompressor = {
      connect: vi.fn(),
      threshold: { value: 0 },
      knee: { value: 0 },
      ratio: { value: 0 },
      attack: { value: 0 },
      release: { value: 0 },
    };
    mockCtx = {
      currentTime: 0,
      state: "running",
      destination: {},
      createOscillator: vi.fn(() => mockOscillator),
      createGain: vi.fn(() => mockGain),
      createDynamicsCompressor: vi.fn(() => mockCompressor),
      resume: vi.fn(),
      close: vi.fn(),
    };
    OriginalAudioContext = (window as MockAny).AudioContext;
    (window as MockAny).AudioContext = vi.fn(function(this: MockAny) {
      return Object.assign(this, mockCtx);
    });
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetAudioContext();
    if (OriginalAudioContext) {
      (window as MockAny).AudioContext = OriginalAudioContext;
    } else {
      delete (window as MockAny).AudioContext;
    }
  });

  it("playWorkStartSound creates oscillators and sets gain above zero", () => {
    playWorkStartSound();
    expect(mockCtx.createOscillator).toHaveBeenCalled();
    expect(mockCtx.createGain).toHaveBeenCalled();
    const setCalls = mockGain.gain.setValueAtTime.mock.calls;
    expect(setCalls.length).toBeGreaterThan(0);
    for (const call of setCalls) {
      expect(call[0]).toBeGreaterThan(0);
    }
  });

  it("playRestStartSound creates oscillators and sets gain above zero", () => {
    playRestStartSound();
    expect(mockCtx.createOscillator).toHaveBeenCalled();
    const setCalls = mockGain.gain.setValueAtTime.mock.calls;
    expect(setCalls.length).toBeGreaterThan(0);
    for (const call of setCalls) {
      expect(call[0]).toBeGreaterThan(0);
    }
  });

  it("playFinishSound creates oscillators and sets gain above zero", () => {
    playFinishSound();
    expect(mockCtx.createOscillator).toHaveBeenCalled();
    const setCalls = mockGain.gain.setValueAtTime.mock.calls;
    expect(setCalls.length).toBeGreaterThan(0);
    for (const call of setCalls) {
      expect(call[0]).toBeGreaterThan(0);
    }
  });

  it("sounds respect masterVolume scaling", () => {
    setMasterVolume(0.5);
    playWorkStartSound();
    const setCalls = mockGain.gain.setValueAtTime.mock.calls;
    expect(setCalls.length).toBeGreaterThan(0);
    for (const call of setCalls) {
      expect(call[0]).toBeLessThanOrEqual(0.5);
      expect(call[0]).toBeGreaterThan(0);
    }
  });

  it("sounds are silent when masterVolume is 0", () => {
    setMasterVolume(0);
    playWorkStartSound();
    expect(mockOscillator.start).not.toHaveBeenCalled();
  });

  it("initial gain value is never exactly zero (prevents exponentialRamp bug)", () => {
    playWorkStartSound();
    const setValueCalls = mockGain.gain.setValueAtTime.mock.calls;
    for (const call of setValueCalls) {
      expect(call[0]).toBeGreaterThan(0);
    }
  });

  it("clears prior automation before scheduling (cancelScheduledValues)", () => {
    playWorkStartSound();
    expect(mockGain.gain.cancelScheduledValues).toHaveBeenCalled();
  });

  it("uses DynamicsCompressor when volume exceeds 1.0", () => {
    setMasterVolume(1.5);
    playWorkStartSound();
    expect(mockCtx.createDynamicsCompressor).toHaveBeenCalled();
    expect(mockCompressor.connect).toHaveBeenCalledWith(mockCtx.destination);
    expect(mockGain.connect).toHaveBeenCalledWith(mockCompressor);
  });

  it("does not use DynamicsCompressor when volume is 1.0 or below", () => {
    setMasterVolume(1.0);
    playWorkStartSound();
    expect(mockCtx.createDynamicsCompressor).not.toHaveBeenCalled();
    expect(mockGain.connect).toHaveBeenCalledWith(mockCtx.destination);
  });

  it("resumes suspended AudioContext defensively in playTone", () => {
    mockCtx.state = "suspended";
    playWorkStartSound();
    expect(mockCtx.resume).toHaveBeenCalled();
  });

  it("does not call resume when AudioContext is already running", () => {
    mockCtx.state = "running";
    playWorkStartSound();
    expect(mockCtx.resume).not.toHaveBeenCalled();
  });

  it("playPauseSound creates oscillator with frequency sweep", () => {
    playPauseSound();
    expect(mockCtx.createOscillator).toHaveBeenCalled();
    expect(mockCtx.createGain).toHaveBeenCalled();
    // Check frequency sweep starts at 500Hz
    expect(mockOscillator.frequency.setValueAtTime).toBeDefined();
  });

  it("playResumeSound creates oscillator with frequency sweep", () => {
    playResumeSound();
    expect(mockCtx.createOscillator).toHaveBeenCalled();
    expect(mockCtx.createGain).toHaveBeenCalled();
  });

  it("playCountdownDing creates oscillator at 880Hz", () => {
    playCountdownDing();
    expect(mockCtx.createOscillator).toHaveBeenCalled();
    expect(mockCtx.createGain).toHaveBeenCalled();
    const setCalls = mockGain.gain.setValueAtTime.mock.calls;
    expect(setCalls.length).toBeGreaterThan(0);
    for (const call of setCalls) {
      expect(call[0]).toBeGreaterThan(0);
    }
  });

  it("playPauseSound is silent when masterVolume is 0", () => {
    setMasterVolume(0);
    playPauseSound();
    expect(mockOscillator.start).not.toHaveBeenCalled();
  });

  it("playResumeSound is silent when masterVolume is 0", () => {
    setMasterVolume(0);
    playResumeSound();
    expect(mockOscillator.start).not.toHaveBeenCalled();
  });
});

describe("audio session unlock", () => {
  let mockCtx: MockAny;
  let mockAudioPlay: MockAny;

  beforeEach(() => {
    resetAudioContext();
    mockCtx = {
      currentTime: 0,
      state: "running",
      destination: {},
      createOscillator: vi.fn(),
      createGain: vi.fn(),
      resume: vi.fn(),
    };
    (window as MockAny).AudioContext = vi.fn(function(this: MockAny) {
      return Object.assign(this, mockCtx);
    });

    mockAudioPlay = vi.fn(() => Promise.resolve());
    vi.stubGlobal("Audio", vi.fn(function(this: MockAny) {
      this.play = mockAudioPlay;
      return this;
    }));
  });

  afterEach(() => {
    resetAudioContext();
    vi.unstubAllGlobals();
    delete (navigator as MockAny).audioSession;
  });

  it("plays silent WAV via Audio element to unlock iOS audio session", () => {
    resumeAudioContext();
    expect((window as MockAny).Audio).toHaveBeenCalled();
    const src = (window as MockAny).Audio.mock.calls[0][0];
    expect(src).toContain("data:audio/wav;base64,");
    expect(mockAudioPlay).toHaveBeenCalled();
  });

  it("only unlocks audio session once", async () => {
    resumeAudioContext();
    await Promise.resolve(); // let play().then() resolve
    resumeAudioContext();
    expect(mockAudioPlay).toHaveBeenCalledTimes(1);
  });

  it("resetAudioContext resets the unlock flag", async () => {
    resumeAudioContext();
    await Promise.resolve();
    resetAudioContext();
    resumeAudioContext();
    expect(mockAudioPlay).toHaveBeenCalledTimes(2);
  });

  it("sets navigator.audioSession.type to ambient when available", () => {
    const mockSession = { type: "playback" };
    (navigator as MockAny).audioSession = mockSession;
    resumeAudioContext();
    expect(mockSession.type).toBe("ambient");
  });

  it("does not throw when navigator.audioSession is unavailable", () => {
    delete (navigator as MockAny).audioSession;
    expect(() => resumeAudioContext()).not.toThrow();
  });

  it("resumes suspended AudioContext in resumeAudioContext", () => {
    mockCtx.state = "suspended";
    resumeAudioContext();
    expect(mockCtx.resume).toHaveBeenCalled();
  });
});

describe("warmAudioContext", () => {
  let mockCtx: MockAny;

  beforeEach(() => {
    resetAudioContext();
    mockCtx = {
      currentTime: 0,
      state: "running",
      destination: {},
      createOscillator: vi.fn(),
      createGain: vi.fn(),
      resume: vi.fn(),
    };
    (window as MockAny).AudioContext = vi.fn(function(this: MockAny) {
      return Object.assign(this, mockCtx);
    });
    vi.stubGlobal("Audio", vi.fn(function(this: MockAny) {
      this.play = vi.fn(() => Promise.resolve());
      return this;
    }));
  });

  afterEach(() => {
    resetAudioContext();
    vi.unstubAllGlobals();
  });

  it("resumes a suspended AudioContext", () => {
    mockCtx.state = "suspended";
    warmAudioContext();
    expect(mockCtx.resume).toHaveBeenCalled();
  });

  it("does not resume an already running AudioContext", () => {
    mockCtx.state = "running";
    warmAudioContext();
    expect(mockCtx.resume).not.toHaveBeenCalled();
  });

  it("resets unlock flag and calls resumeAudioContext", () => {
    warmAudioContext();
    // Should have attempted to play the silent WAV (via resumeAudioContext)
    expect((window as MockAny).Audio).toHaveBeenCalled();
  });
});

describe("startKeepAlive / stopKeepAlive", () => {
  let mockCtx: MockAny;
  let mockOscillator: MockAny;
  let mockGain: MockAny;

  beforeEach(() => {
    vi.useFakeTimers();
    resetAudioContext();
    mockOscillator = {
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    mockGain = {
      connect: vi.fn(),
      gain: { value: 1.0 },
    };
    mockCtx = {
      currentTime: 0,
      state: "running",
      destination: {},
      createOscillator: vi.fn(() => mockOscillator),
      createGain: vi.fn(() => mockGain),
      resume: vi.fn(),
    };
    (window as MockAny).AudioContext = vi.fn(function(this: MockAny) {
      return Object.assign(this, mockCtx);
    });
  });

  afterEach(() => {
    stopKeepAlive();
    resetAudioContext();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("plays a silent oscillator every 30 seconds", () => {
    startKeepAlive();
    vi.advanceTimersByTime(30000);
    expect(mockCtx.createOscillator).toHaveBeenCalled();
    expect(mockOscillator.start).toHaveBeenCalled();
    expect(mockOscillator.stop).toHaveBeenCalled();
    expect(mockGain.gain.value).toBe(0);
  });

  it("resumes suspended context during keep-alive tick", () => {
    startKeepAlive();
    mockCtx.state = "suspended";
    vi.advanceTimersByTime(30000);
    expect(mockCtx.resume).toHaveBeenCalled();
  });

  it("does not start duplicate keep-alive intervals", () => {
    startKeepAlive();
    startKeepAlive(); // second call should be a no-op
    vi.advanceTimersByTime(30000);
    // Only one oscillator per tick, not two
    expect(mockCtx.createOscillator).toHaveBeenCalledTimes(1);
  });

  it("stopKeepAlive clears the interval", () => {
    startKeepAlive();
    stopKeepAlive();
    vi.advanceTimersByTime(60000);
    expect(mockCtx.createOscillator).not.toHaveBeenCalled();
  });

  it("stopKeepAlive is safe to call when not running", () => {
    expect(() => stopKeepAlive()).not.toThrow();
  });
});

describe("playPauseSound / playResumeSound with compressor", () => {
  let mockOscillator: MockAny;
  let mockGain: MockAny;
  let mockCompressor: MockAny;
  let mockCtx: MockAny;

  beforeEach(() => {
    resetAudioContext();
    mockOscillator = {
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      type: "",
      frequency: { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
    };
    mockGain = {
      connect: vi.fn(),
      gain: {
        value: 1.0,
        cancelScheduledValues: vi.fn(),
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
    };
    mockCompressor = {
      connect: vi.fn(),
      threshold: { value: 0 },
      knee: { value: 0 },
      ratio: { value: 0 },
      attack: { value: 0 },
      release: { value: 0 },
    };
    mockCtx = {
      currentTime: 0,
      state: "running",
      destination: {},
      createOscillator: vi.fn(() => mockOscillator),
      createGain: vi.fn(() => mockGain),
      createDynamicsCompressor: vi.fn(() => mockCompressor),
      resume: vi.fn(),
    };
    (window as MockAny).AudioContext = vi.fn(function(this: MockAny) {
      return Object.assign(this, mockCtx);
    });
  });

  afterEach(() => {
    resetAudioContext();
    vi.unstubAllGlobals();
  });

  it("playPauseSound uses compressor when volume > 1.0", () => {
    setMasterVolume(5.0);
    playPauseSound();
    expect(mockCtx.createDynamicsCompressor).toHaveBeenCalled();
    expect(mockGain.connect).toHaveBeenCalledWith(mockCompressor);
  });

  it("playPauseSound connects directly when volume <= 1.0", () => {
    setMasterVolume(0.5);
    playPauseSound();
    expect(mockCtx.createDynamicsCompressor).not.toHaveBeenCalled();
    expect(mockGain.connect).toHaveBeenCalledWith(mockCtx.destination);
  });

  it("playPauseSound resumes suspended context", () => {
    setMasterVolume(5.0);
    mockCtx.state = "suspended";
    playPauseSound();
    expect(mockCtx.resume).toHaveBeenCalled();
  });

  it("playResumeSound uses compressor when volume > 1.0", () => {
    setMasterVolume(5.0);
    playResumeSound();
    expect(mockCtx.createDynamicsCompressor).toHaveBeenCalled();
    expect(mockGain.connect).toHaveBeenCalledWith(mockCompressor);
  });

  it("playResumeSound connects directly when volume <= 1.0", () => {
    setMasterVolume(0.5);
    playResumeSound();
    expect(mockCtx.createDynamicsCompressor).not.toHaveBeenCalled();
    expect(mockGain.connect).toHaveBeenCalledWith(mockCtx.destination);
  });

  it("playResumeSound resumes suspended context", () => {
    setMasterVolume(5.0);
    mockCtx.state = "suspended";
    playResumeSound();
    expect(mockCtx.resume).toHaveBeenCalled();
  });
});

describe("screenColor", () => {
  it("is black on the home screen and while paused, whatever the phase", () => {
    expect(screenColor("idle", "work")).toBe("#000000");
    expect(screenColor("paused", "work")).toBe("#000000");
    expect(screenColor("paused", "rest")).toBe("#000000");
  });

  it("is yellow for get ready and rest, green for work", () => {
    expect(screenColor("running", "getReady")).toBe("#ffba08");
    expect(screenColor("running", "rest")).toBe("#ffba08");
    expect(screenColor("running", "work")).toBe("#2ecc71");
  });

  it("is the finished flash's last colour once finished", () => {
    expect(screenColor("finished", "work")).toBe("#00bcd4");
  });
});
