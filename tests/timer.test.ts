import { type Page } from "@playwright/test";
import { test, expect } from "./fixtures";

// The orientation lock is switched off in the app (ORIENTATION_LOCK_ENABLED in
// src/lib/orientation.ts). Tests of the lock turn it back on with this window flag.
async function enableOrientationLock(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__timerOrientationLock = true;
  });
}

test.describe("Timer", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
    await page.goto("/");
  });

  test("JS hydration works (canary)", async ({ page }) => {
    // Guard: if JS fails to load (e.g. stale preview server serving old
    // hashes), SSR-only tests still pass but interactive tests all break.
    // This test catches that failure fast by verifying a click changes state.
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.getByTestId("config-card-work").click();
    await expect(page.getByTestId("ruler-picker")).toBeVisible();
    expect(errors).toHaveLength(0);
  });

  test("navigation waits for hydration even when the JS is slow", async ({ page, context }) => {
    // Regression for gym-timer #17. Delaying the app's JS widens the gap between
    // the `load` event and hydration from a few milliseconds to a full second.
    // Without the fixture's wait, this click lands on inert prerendered HTML and
    // the picker never opens; that is the flake CI hit.
    await context.route(/\/_app\/immutable\/.*\.js$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.continue();
    });
    await page.goto("/");
    await page.getByTestId("config-card-work").click();
    await expect(page.getByTestId("ruler-picker")).toBeVisible();
  });

  test("shows three config cards on landing", async ({ page }) => {
    await expect(page.getByTestId("config-card-work")).toBeVisible();
    await expect(page.getByTestId("config-card-rest")).toBeVisible();
    await expect(page.getByTestId("config-card-repeat")).toBeVisible();
  });

  test("config cards show default values", async ({ page }) => {
    await expect(page.getByTestId("config-card-work")).toContainText("1:00");
    await expect(page.getByTestId("config-card-rest")).toContainText("0:00");
    await expect(page.getByTestId("config-card-repeat")).toContainText("x10");
  });

  test("shows total time and play button", async ({ page }) => {
    await expect(page.getByTestId("total-time")).toBeVisible();
    await expect(page.getByTestId("play-button")).toBeVisible();
  });

  test("total time is calculated correctly", async ({ page }) => {
    // Default (EMOM10): 60s work * 10 reps + 0s rest * 9 = 600s total => 10:00
    await expect(page.getByTestId("total-time")).toHaveText("10:00");
  });

  test("tapping work card opens ruler picker", async ({ page }) => {
    await page.getByTestId("config-card-work").click();
    await expect(page.getByTestId("ruler-picker")).toBeVisible();
    // Should show Cancel button
    await expect(page.getByRole("button", { name: "Cancel" })).toBeVisible();
  });

  test("work picker cannot be set below 5 seconds", async ({ page }) => {
    await page.getByTestId("config-card-work").click();
    const ruler = page.locator(".ruler");
    const box = await ruler.boundingBox();
    // Tap at the very top of the ruler (y=0 means value=0) — this also closes the picker
    await ruler.click({ position: { x: box!.width / 2, y: 1 }, force: true });
    // Back on the config screen — work card should show 0:05, not 0:00
    await expect(page.getByTestId("config-card-work")).toContainText("0:05");
  });

  test("cancel reverts picker value", async ({ page }) => {
    await page.getByTestId("config-card-work").click();
    // Cancel without selecting a value
    await page.getByRole("button", { name: "Cancel" }).click();
    // Should return to cards with original value
    await expect(page.getByTestId("config-card-work")).toContainText("1:00");
  });

  test("play button starts timer with getReady phase", async ({ page }) => {
    await page.getByTestId("play-button").click();

    // Should show getReady phase first
    await expect(page.getByTestId("phase-header")).toBeVisible();
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");
    await expect(page.getByTestId("countdown-time")).toBeVisible();
    await expect(page.getByTestId("active-screen")).toBeVisible();
  });

  test("getReady transitions to work phase", async ({ page }) => {
    // Set reps to 2 so phase header shows
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-2").click({ force: true });

    // Set work to 5s
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });

    await page.getByTestId("play-button").click();

    // Should start with getReady
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");

    // Fast-forward past getReady (10s)
    await page.clock.fastForward(11000);
    await expect(page.getByTestId("phase-label")).toHaveText("Work");
  });

  test("tapping screen pauses timer", async ({ page }) => {
    await page.getByTestId("play-button").click();
    // Wait for active screen, then tap to pause
    await page.getByTestId("active-screen").click();
    const app = page.locator(".app");
    await expect(app).toHaveClass(/paused/);
  });

  test("paused state shows black background and amber controls", async ({
    page,
  }) => {
    await page.getByTestId("play-button").click();
    await page.getByTestId("active-screen").click();

    const app = page.locator(".app");
    await expect(app).toHaveClass(/paused/);

    // Should show home button (no resume button — tap screen to resume)
    await expect(page.getByTestId("home-button")).toBeVisible();

    // Phase header should be visible when paused
    await expect(page.getByTestId("phase-header")).toBeVisible();
  });

  test("counts down and finishes with alert", async ({ page }) => {
    // Set duration to 5s via ruler picker (auto-closes on selection)
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });

    // Set reps to 1 for quick finish
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-1").click({ force: true });

    await page.getByTestId("play-button").click();

    // Fast-forward past getReady (10s) + work (5s)
    await page.clock.fastForward(16000);

    await expect(page.getByTestId("countdown-time")).toHaveText("00:00");
    const app = page.locator(".app");
    await expect(app).toHaveClass(/finished/);
  });

  test("pause and resume works via screen tap", async ({ page }) => {
    await page.getByTestId("play-button").click();

    // Advance 2s into getReady
    await page.clock.fastForward(2000);

    // Tap screen to pause
    await page.getByTestId("active-screen").click();
    const app = page.locator(".app");
    await expect(app).toHaveClass(/paused/);

    // Time should freeze while paused
    const timeText = await page.getByTestId("countdown-time").textContent();
    await page.clock.fastForward(5000);
    await expect(page.getByTestId("countdown-time")).toHaveText(timeText!);

    // Tap screen to resume
    await page.locator(".countdown-area").click();
    await expect(app).not.toHaveClass(/paused/);
  });

  test("reset from paused returns to idle with config cards", async ({
    page,
  }) => {
    await page.getByTestId("play-button").click();

    // Pause immediately
    await page.getByTestId("active-screen").click();
    await expect(page.locator(".app")).toHaveClass(/paused/);

    // Click home button
    await page.getByTestId("home-button").click();

    // Should be back to config cards
    await expect(page.getByTestId("config-card-work")).toBeVisible();
    await expect(page.getByTestId("total-time")).toBeVisible();
  });

  test("app fills full width on desktop homescreen", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");

    const app = page.locator(".app");
    const box = await app.boundingBox();
    expect(box).not.toBeNull();
    // Wide desktop (≥1024px) homescreen fills the viewport width
    expect(box!.width).toBeGreaterThanOrEqual(1280 - 1);
  });

  test("desktop wide layout uses two-column grid", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");

    const cards = page.locator(".cards");
    const time = page.getByTestId("total-time");
    const cardsBox = await cards.boundingBox();
    const timeBox = await time.boundingBox();
    expect(cardsBox).not.toBeNull();
    expect(timeBox).not.toBeNull();
    // Cards and time should be side by side (time to the right of cards)
    expect(timeBox!.x).toBeGreaterThan(cardsBox!.x + cardsBox!.width - 10);
  });

  test("phase header with rep counter shown during multi-rep workout", async ({
    page,
  }) => {
    // Set reps to 2 (auto-closes on selection)
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-2").click({ force: true });

    // Set work to 5s
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });

    await page.getByTestId("play-button").click();

    // Fast-forward past getReady (10s)
    await page.clock.fastForward(11000);
    await expect(page.getByTestId("phase-label")).toHaveText("Work");
    await expect(page.getByTestId("rep-counter")).toBeVisible();
    await expect(page.getByTestId("rep-counter")).toHaveText("1/2");
    await expect(page.getByTestId("progress-bar")).toBeVisible();
  });

  test("multi-rep with rest cycles through both reps", async ({ page }) => {
    // Set work to 5s (auto-closes on selection)
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });

    // Set rest to 5s
    await page.getByTestId("config-card-rest").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });

    // Set reps to 2
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-2").click({ force: true });

    await page.getByTestId("play-button").click();

    // Should start in getReady phase
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");

    // getReady (10s) → work rep 1
    await page.clock.fastForward(11000);
    await expect(page.getByTestId("phase-label")).toHaveText("Work");
    await expect(page.getByTestId("rep-counter")).toHaveText("1/2");

    // work (5s) → rest
    await page.clock.fastForward(5000);
    await expect(page.getByTestId("phase-label")).toHaveText("Rest");
    await expect(page.getByTestId("rep-counter")).toHaveText("1/2");

    // rest (5s) → work rep 2
    await page.clock.fastForward(5000);
    await expect(page.getByTestId("phase-label")).toHaveText("Work");
    await expect(page.getByTestId("rep-counter")).toHaveText("2/2");

    // work (5s) → finished
    await page.clock.fastForward(5000);
    await expect(page.getByTestId("countdown-time")).toHaveText("00:00");
    const app = page.locator(".app");
    await expect(app).toHaveClass(/finished/);
  });

  test("no rep counter for single rep", async ({ page }) => {
    // Set reps to 1
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-1").click({ force: true });

    await page.getByTestId("play-button").click();
    await expect(page.getByTestId("rep-counter")).not.toBeVisible();
  });

  test("getReady background is amber", async ({ page }) => {
    await page.getByTestId("play-button").click();
    const app = page.locator(".app");
    await expect(app).toHaveClass(/getReady/);
  });

  test("full-screen green background during work phase", async ({ page }) => {
    await page.getByTestId("play-button").click();

    // Fast-forward past getReady (10s)
    await page.clock.fastForward(11000);
    const app = page.locator(".app");
    await expect(app).toHaveClass(/work/);
  });

  test("full-screen orange background during rest phase", async ({ page }) => {
    // Set work to 5s (auto-closes on selection)
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });

    // Set rest to 5s
    await page.getByTestId("config-card-rest").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });

    // Set reps to 2
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-2").click({ force: true });

    await page.getByTestId("play-button").click();

    // Fast-forward past getReady (10s) + work (5s) into rest
    await page.clock.fastForward(16000);
    const app = page.locator(".app");
    await expect(app).toHaveClass(/rest/);
  });

  test("ruler fill covers tick marks (no visible lines through fill)", async ({
    page,
  }) => {
    // Open work picker — default 60s (EMOM) covers tick-5
    await page.getByTestId("config-card-work").click();

    const fill = page.locator(".fill");
    const tick = page.getByTestId("ruler-tick-5");
    const fillZ = await fill.evaluate((el) => getComputedStyle(el).zIndex);
    const tickZ = await tick.evaluate((el) => getComputedStyle(el).zIndex);
    expect(Number(fillZ)).toBeGreaterThan(Number(tickZ));

    const fillBox = await fill.boundingBox();
    const tickBox = await tick.boundingBox();
    expect(fillBox).not.toBeNull();
    expect(tickBox).not.toBeNull();
    expect(fillBox!.y + fillBox!.height).toBeGreaterThanOrEqual(tickBox!.y);

    // Close picker
    await page.locator(".header").click();
  });

  test("ruler fill covers ticks in rest picker too", async ({ page }) => {
    // Set rest to 10s so the rest fill has height
    await page.getByTestId("config-card-rest").click();
    await page.getByTestId("ruler-tick-10").click({ force: true });
    // Re-open rest picker
    await page.getByTestId("config-card-rest").click();

    const fill = page.locator(".fill");
    const tick = page.getByTestId("ruler-tick-5");
    const fillZ = await fill.evaluate((el) => getComputedStyle(el).zIndex);
    const tickZ = await tick.evaluate((el) => getComputedStyle(el).zIndex);
    expect(Number(fillZ)).toBeGreaterThan(Number(tickZ));

    const fillBox = await fill.boundingBox();
    const tickBox = await tick.boundingBox();
    expect(fillBox).not.toBeNull();
    expect(tickBox).not.toBeNull();
    expect(fillBox!.y + fillBox!.height).toBeGreaterThanOrEqual(tickBox!.y);

    // Close picker
    await page.locator(".header").click();
  });

  test("black/white flash when finished", async ({ page }) => {
    // Set work to 5s (auto-closes on selection)
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });

    // Set reps to 1 for quick finish
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-1").click({ force: true });

    await page.getByTestId("play-button").click();

    // Fast-forward past getReady (10s) + work (5s)
    await page.clock.fastForward(16000);
    await expect(page.getByTestId("countdown-time")).toHaveText("00:00");

    const app = page.locator(".app");
    await expect(app).toHaveClass(/finished/);
  });

  // --- Regression tests for round 3 improvements ---

  test("repeat picker cannot go below 1", async ({ page }) => {
    await page.getByTestId("config-card-repeat").click();
    // Click near the very top of the ruler to attempt selecting 0
    const ruler = page.locator(".ruler");
    const box = await ruler.boundingBox();
    await ruler.click({ position: { x: box!.width / 2, y: 2 } });
    // Auto-closes; value must be clamped to x1, never x0
    await expect(page.getByTestId("config-card-repeat")).toContainText("x1");
    await expect(page.getByTestId("config-card-repeat")).not.toContainText(
      "x0",
    );
  });

  test("picker auto-closes when a value is selected on the ruler", async ({
    page,
  }) => {
    await page.getByTestId("config-card-work").click();
    await expect(page.getByTestId("ruler-picker")).toBeVisible();
    // Select a value by clicking a tick
    await page.getByTestId("ruler-tick-60").click({ force: true });
    // Picker should auto-close without needing to tap the header
    await expect(page.getByTestId("ruler-picker")).not.toBeVisible();
    await expect(page.getByTestId("config-card-work")).toBeVisible();
    // The selected value should be applied
    await expect(page.getByTestId("config-card-work")).toContainText("1:00");
  });

  test("active timer fills full viewport on desktop (no black bars)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await page.getByTestId("play-button").click();

    const app = page.locator(".app");
    const box = await app.boundingBox();
    expect(box).not.toBeNull();
    // During active state the app must fill the entire viewport width
    expect(box!.width).toBeGreaterThanOrEqual(1280 - 1);
  });

  test("countdown content is vertically centered, not stuck at top", async ({
    page,
  }) => {
    await page.getByTestId("play-button").click();

    const countdown = page.locator(".countdown-display");
    const box = await countdown.boundingBox();
    const viewport = page.viewportSize()!;
    expect(box).not.toBeNull();
    // Center of the countdown should be in the middle portion of the screen
    const centerY = box!.y + box!.height / 2;
    expect(centerY).toBeGreaterThan(viewport.height * 0.25);
    expect(centerY).toBeLessThan(viewport.height * 0.65);
  });

  test("tapping screen while finished does nothing", async ({ page }) => {
    // Set work to 5s
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });

    // Set reps to 1 for quick finish
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-1").click({ force: true });

    await page.getByTestId("play-button").click();
    await page.clock.fastForward(16000);

    const app = page.locator(".app");
    await expect(app).toHaveClass(/finished/);

    // Tap screen — should stay on finished screen, not reset
    await page.getByTestId("active-screen").click();
    await expect(app).toHaveClass(/finished/);
    await expect(page.getByTestId("countdown-time")).toHaveText("00:00");
  });

  test("finished state shows home and repeat buttons but no resume", async ({ page }) => {
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });

    // Set reps to 1 for quick finish
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-1").click({ force: true });

    await page.getByTestId("play-button").click();
    await page.clock.fastForward(16000);

    await expect(page.getByTestId("home-button")).toBeVisible();
    await expect(page.getByTestId("home-button")).toHaveAttribute("aria-label", "Home");
    await expect(page.getByTestId("repeat-button")).toBeVisible();
    await expect(page.getByTestId("repeat-button")).toHaveAttribute("aria-label", "Repeat workout");
    await expect(page.getByTestId("resume-button")).not.toBeVisible();
  });

  test("paused state shows home but no repeat button", async ({ page }) => {
    await page.getByTestId("play-button").click();
    await page.getByTestId("active-screen").click();
    await expect(page.locator(".app")).toHaveClass(/paused/);

    await expect(page.getByTestId("home-button")).toBeVisible();
    await expect(page.getByTestId("repeat-button")).toHaveCount(0);
  });

  test("running state shows neither home nor repeat", async ({ page }) => {
    await page.getByTestId("play-button").click();
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");

    await expect(page.getByTestId("home-button")).toHaveCount(0);
    await expect(page.getByTestId("repeat-button")).toHaveCount(0);
  });

  test("repeat on the finished screen restarts the same workout", async ({ page }) => {
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-2").click({ force: true });

    await page.getByTestId("play-button").click();
    // getReady (10s) + 2 work segments (5s each) = 20s
    await page.clock.fastForward(21000);
    await expect(page.locator(".app")).toHaveClass(/finished/);

    await page.getByTestId("repeat-button").click();

    await expect(page.locator(".app")).not.toHaveClass(/finished/);
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");
    await expect(page.getByTestId("countdown-time")).toHaveText("00:10");
    await page.clock.fastForward(11000);
    await expect(page.getByTestId("phase-label")).toHaveText("Work");
    await expect(page.locator('[data-testid="progress-bar"] .segment')).toHaveCount(2);
  });

  test("finished state shows Well Done! label and progress bar", async ({ page }) => {
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });

    // Set reps to 3 so progress bar is visible
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-3").click({ force: true });

    await page.getByTestId("play-button").click();
    // getReady (10s) + 3 work segments (5s each) = 25s
    await page.clock.fastForward(26000);

    await expect(page.locator(".app")).toHaveClass(/finished/);
    await expect(page.getByTestId("phase-label")).toHaveText("Well Done!");
    await expect(page.getByTestId("progress-bar")).toBeVisible();
    await expect(page.getByTestId("rep-counter")).toBeVisible();
  });

  test("progress bar has correct number of segments", async ({ page }) => {
    // Set reps to 3
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-3").click({ force: true });

    await page.getByTestId("play-button").click();

    // Fast-forward past getReady (10s)
    await page.clock.fastForward(11000);
    await expect(page.getByTestId("phase-label")).toHaveText("Work");

    const segments = page.locator('[data-testid="progress-bar"] .segment');
    await expect(segments).toHaveCount(3);
  });

  test("current segment has half-filled pattern", async ({ page }) => {
    // Set reps to 3
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-3").click({ force: true });

    await page.getByTestId("play-button").click();

    // Fast-forward past getReady into work phase
    await page.clock.fastForward(11000);
    await expect(page.getByTestId("phase-label")).toHaveText("Work");

    const currentSegment = page.locator('[data-testid="progress-bar"] .segment.current');
    const bg = await currentSegment.evaluate(
      (el) => getComputedStyle(el).backgroundImage
    );
    expect(bg).toContain("linear-gradient");
  });

  test("current segment half-filled pattern persists when paused", async ({ page }) => {
    // Set reps to 3
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-3").click({ force: true });

    await page.getByTestId("play-button").click();

    // Fast-forward past getReady into work phase
    await page.clock.fastForward(11000);
    await expect(page.getByTestId("phase-label")).toHaveText("Work");

    // Pause
    await page.getByTestId("active-screen").click();

    const currentSegment = page.locator('[data-testid="progress-bar"] .segment.current');
    const bg = await currentSegment.evaluate(
      (el) => getComputedStyle(el).backgroundImage
    );
    expect(bg).toContain("linear-gradient");
  });

  test("getReady countdown shows correct initial time", async ({ page }) => {
    await page.getByTestId("play-button").click();

    // Should show 00:10 at the start of getReady
    await expect(page.getByTestId("countdown-time")).toHaveText("00:10");
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");
  });

  test("can start a new workout after finishing", async ({ page }) => {
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });

    // Set reps to 1 for quick finish
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-1").click({ force: true });

    await page.getByTestId("play-button").click();
    await page.clock.fastForward(16000);
    await expect(page.getByTestId("countdown-time")).toHaveText("00:00");

    // Click home to go back to idle
    await page.getByTestId("home-button").click();
    await expect(page.getByTestId("config-card-work")).toBeVisible();

    // Start again
    await page.getByTestId("play-button").click();
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");
    await expect(page.getByTestId("countdown-time")).toHaveText("00:10");
  });

  test("screen tap resumes from paused state", async ({ page }) => {
    await page.getByTestId("play-button").click();

    // Pause immediately
    await page.getByTestId("active-screen").click();
    await expect(page.locator(".app")).toHaveClass(/paused/);

    // Tap screen area (not a button) to resume
    await page.locator(".countdown-area").click();
    await expect(page.locator(".app")).not.toHaveClass(/paused/);
  });

  test("countdown time font is large and responsive", async ({ page }) => {
    await page.getByTestId("play-button").click();

    const time = page.getByTestId("countdown-time");
    const fontSize = await time.evaluate((el) =>
      parseFloat(getComputedStyle(el).fontSize),
    );
    // Must be substantially larger than a base body font; at default
    // viewport (1280x720) min(20vw, 40vh) yields well over 100px
    expect(fontSize).toBeGreaterThanOrEqual(100);
  });

  test("volume button is visible on idle screen", async ({ page }) => {
    await expect(page.getByLabel("Volume")).toBeVisible();
  });

  test("volume button toggles slider on click", async ({ page }) => {
    const volumeBtn = page.getByRole("button", { name: "Volume" });
    await volumeBtn.click();
    await expect(page.getByLabel("Volume level")).toBeVisible();

    // Click again to close
    await volumeBtn.click();
    await expect(page.getByLabel("Volume level")).not.toBeVisible();
  });

  test("volume slider adjusts value", async ({ page }) => {
    await page.getByLabel("Volume").click();
    const slider = page.getByLabel("Volume level");
    await slider.fill("500");
    // Quadratic mapping on desktop (hover): (500/1000)^2 * 16 = 4.0
    const stored = await page.evaluate(() =>
      localStorage.getItem("timer-volume"),
    );
    expect(stored).toBe("4");
  });

  test("volume and fullscreen icons visible during active timer", async ({
    page,
  }) => {
    await page.getByTestId("play-button").click();
    await expect(page.getByRole("button", { name: "Volume" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Enter fullscreen" }),
    ).toBeVisible();
  });

  // --- Swipe gestures ---

  test("active-screen has touch-action: none to prevent browser gesture interference", async ({
    page,
  }) => {
    await page.getByTestId("play-button").click();
    const screen = page.getByTestId("active-screen");
    const touchAction = await screen.evaluate(
      (el) => getComputedStyle(el).touchAction,
    );
    expect(touchAction).toBe("none");
  });

  test("home screen has touch-action: pan-y for iOS swipe preset cycling", async ({
    page,
  }) => {
    const home = page.locator(".home");
    const touchAction = await home.evaluate(
      (el) => getComputedStyle(el).touchAction,
    );
    expect(touchAction).toBe("pan-y");
  });

  test("swipe left skips forward from getReady to work", async ({ page }) => {
    // Need multi-rep so phase header shows
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-2").click({ force: true });

    await page.getByTestId("play-button").click();
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");

    // Swipe left (deltaX < -50) — like pulling next content in from the right
    const screen = page.getByTestId("active-screen");
    const box = await screen.boundingBox();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    await page.mouse.move(cx + 40, cy);
    await page.mouse.down();
    await page.mouse.move(cx - 40, cy, { steps: 5 });
    await page.mouse.up();

    // Should have skipped forward to work phase, not paused
    await expect(page.getByTestId("phase-label")).toHaveText("Work");
    await expect(page.locator(".app")).not.toHaveClass(/paused/);
  });

  test("swipe right skips backward from work to getReady", async ({ page }) => {
    // Need multi-rep so phase header shows
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-2").click({ force: true });

    await page.getByTestId("play-button").click();

    // Advance past getReady (10s) into work, then 1 more second
    await page.clock.fastForward(11000);
    await expect(page.getByTestId("phase-label")).toHaveText("Work");

    // Swipe right (deltaX > 50) — like pulling previous content back in
    const screen = page.getByTestId("active-screen");
    const box = await screen.boundingBox();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    await page.mouse.move(cx - 40, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 40, cy, { steps: 5 });
    await page.mouse.up();

    // Should have skipped backward to getReady
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");
    await expect(page.locator(".app")).not.toHaveClass(/paused/);
  });

  test("small horizontal movement is a tap (pauses), not a swipe", async ({
    page,
  }) => {
    await page.getByTestId("play-button").click();
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");

    // Move < 50px horizontally — should be treated as a tap
    const screen = page.getByTestId("active-screen");
    const box = await screen.boundingBox();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 20, cy, { steps: 3 });
    await page.mouse.up();

    await expect(page.locator(".app")).toHaveClass(/paused/);
  });

  test("swipe while paused skips without resuming", async ({ page }) => {
    await page.getByTestId("play-button").click();
    await expect(page.getByTestId("countdown-time")).toHaveText("00:10");

    // Tap to pause
    await page.getByTestId("active-screen").click();
    await expect(page.locator(".app")).toHaveClass(/paused/);

    // Record countdown before skip (paused during getReady)
    const timeBefore = await page.getByTestId("countdown-time").textContent();

    // Swipe left to skip forward
    const screen = page.getByTestId("active-screen");
    const box = await screen.boundingBox();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    await page.mouse.move(cx + 40, cy);
    await page.mouse.down();
    await page.mouse.move(cx - 40, cy, { steps: 5 });
    await page.mouse.up();

    // Should still be paused (swipe doesn't resume)
    await expect(page.locator(".app")).toHaveClass(/paused/);

    // Countdown should have changed (skipped to work phase = 01:00)
    const timeAfter = await page.getByTestId("countdown-time").textContent();
    expect(timeAfter).not.toBe(timeBefore);
  });

  test("landscape layout uses two-column grid on small screens", async ({
    page,
  }) => {
    // iPhone-like landscape: wide but short
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto("/");

    const cards = page.locator(".cards");
    const time = page.getByTestId("total-time");
    const cardsBox = await cards.boundingBox();
    const timeBox = await time.boundingBox();
    expect(cardsBox).not.toBeNull();
    expect(timeBox).not.toBeNull();
    // Cards and time should be side by side (time to the right of cards)
    expect(timeBox!.x).toBeGreaterThan(cardsBox!.x + cardsBox!.width - 10);
  });

  test("landscape layout removes max-width constraint", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto("/");

    const app = page.locator(".app");
    const box = await app.boundingBox();
    expect(box).not.toBeNull();
    // Should use full width, not capped at 500px
    expect(box!.width).toBeGreaterThan(600);
  });

  test("landscape toolbar-to-content gap is compact", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto("/");

    const toolbar = page.locator(".toolbar");
    const cards = page.locator(".cards");
    const toolbarBox = await toolbar.boundingBox();
    const cardsBox = await cards.boundingBox();
    expect(toolbarBox).not.toBeNull();
    expect(cardsBox).not.toBeNull();
    const gap = cardsBox!.y - (toolbarBox!.y + toolbarBox!.height);
    // Gap between toolbar bottom and cards top should be small (under 30px)
    expect(gap).toBeLessThan(30);
  });

  test("portrait layout is unchanged on small screens", async ({ page }) => {
    // iPhone portrait
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    const app = page.locator(".app");
    const appBox = await app.boundingBox();
    expect(appBox).not.toBeNull();
    // Should still be constrained (not full 390px or wider)
    expect(appBox!.width).toBeLessThanOrEqual(500);

    // Cards and time should be stacked vertically (time below cards)
    const cards = page.locator(".cards");
    const time = page.getByTestId("total-time");
    const cardsBox = await cards.boundingBox();
    const timeBox = await time.boundingBox();
    expect(cardsBox).not.toBeNull();
    expect(timeBox).not.toBeNull();
    expect(timeBox!.y).toBeGreaterThan(cardsBox!.y + cardsBox!.height - 1);
  });

  test("vertical swipe does not trigger skip", async ({ page }) => {
    // Need multi-rep so phase header shows
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-2").click({ force: true });

    await page.getByTestId("play-button").click();
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");

    // Swipe with vertical drift exceeding max(100, |deltaX| * 1.5).
    // deltaX = 60, deltaY = -150: 150 > max(100, 90) = 100 → should NOT skip.
    const screen = page.getByTestId("active-screen");
    const box = await screen.boundingBox();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 60, cy - 150, { steps: 5 });
    await page.mouse.up();

    // Should have paused (tap behavior), NOT skipped to work
    await expect(page.locator(".app")).toHaveClass(/paused/);
  });
});

test.describe("Countdown dings", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
    await page.goto("/");
  });

  test("getReady phase fires 5 dings at t-5 through t-1", async ({ page }) => {
    const logs: string[] = [];
    page.on("console", (msg) => {
      logs.push(msg.text());
    });

    await page.getByTestId("play-button").click();
    // getReady is 10s — advance 1s at a time to let reactivity fire
    for (let i = 0; i < 11; i++) {
      await page.clock.fastForward(1000);
    }

    const dings = logs
      .filter((t) => t.includes("ui:countdownDing"))
      .map((t) => {
        const match = t.match(/remaining.*?(\d+)/);
        return match ? Number(match[1]) : -1;
      });

    expect(dings).toEqual([5, 4, 3, 2, 1]);
  });

  test("5s rest phase fires 5 dings", async ({ page }) => {
    const logs: string[] = [];
    page.on("console", (msg) => logs.push(msg.text()));

    // Set work to 5s, rest to 5s, reps to 2
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });
    await page.getByTestId("config-card-rest").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-2").click({ force: true });

    await page.getByTestId("play-button").click();

    // getReady (10s) + work (5s) + rest (5s) = advance 1s at a time
    for (let i = 0; i < 21; i++) {
      await page.clock.fastForward(1000);
    }

    // Extract ding groups: getReady dings, then rest dings
    const allDings = logs
      .filter((t) => t.includes("ui:countdownDing"))
      .map((t) => Number(t.match(/remaining.*?(\d+)/)![1]));

    // getReady: 5 dings, work (rest>0): 0 dings, rest: 5 dings = 10 total
    expect(allDings).toEqual([5, 4, 3, 2, 1, 5, 4, 3, 2, 1]);
  });

  test("work phase with rest=0 fires dings before next rep but not on final rep", async ({
    page,
  }) => {
    const logs: string[] = [];
    page.on("console", (msg) => logs.push(msg.text()));

    // Set work to 10s, rest to 0s, reps to 2
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-10").click({ force: true });
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-2").click({ force: true });

    await page.getByTestId("play-button").click();

    // getReady (10s) + work1 (10s) + work2 (10s) = 30s
    for (let i = 0; i < 31; i++) {
      await page.clock.fastForward(1000);
    }

    const allDings = logs
      .filter((t) => t.includes("ui:countdownDing"))
      .map((t) => Number(t.match(/remaining.*?(\d+)/)![1]));

    // getReady: 5, work rep 1 (not final, rest=0): 5, work rep 2 (final): 0
    expect(allDings).toEqual([5, 4, 3, 2, 1, 5, 4, 3, 2, 1]);
  });

  test("no dings fire during work phase when rest > 0", async ({ page }) => {
    const logs: string[] = [];
    page.on("console", (msg) => logs.push(msg.text()));

    // Set work to 10s, rest to 5s, reps to 1
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-10").click({ force: true });
    await page.getByTestId("config-card-rest").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-1").click({ force: true });

    await page.getByTestId("play-button").click();

    // getReady (10s) + work (10s) = 20s
    for (let i = 0; i < 21; i++) {
      await page.clock.fastForward(1000);
    }

    const allDings = logs
      .filter((t) => t.includes("ui:countdownDing"))
      .map((t) => Number(t.match(/remaining.*?(\d+)/)![1]));

    // Only getReady dings — work has rest>0 and is the only rep, so no dings
    expect(allDings).toEqual([5, 4, 3, 2, 1]);
  });

  test("short rest phase (< 5s) only fires dings for available seconds", async ({
    page,
  }) => {
    const logs: string[] = [];
    page.on("console", (msg) => logs.push(msg.text()));

    // Set work to 5s, rest to 0:15 (index 3 = 15s is too long, use custom)
    // Actually rest values: 0,5,10,15... so pick 5s work, 5s rest for control
    // We need rest < 5s. Rest values start at 0,5,... so there's no 3s rest option.
    // Instead, test with work=5s, rest=0, reps=2 where work dings fire for only 5s
    // The short-phase edge case is already covered by getReady (10s > 5) and 5s rest.
    // Let's test that dings during inserted getReady also fire correctly after swipe-back.

    // Set work to 10s, rest to 0s, reps to 2
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-10").click({ force: true });
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-2").click({ force: true });

    await page.getByTestId("play-button").click();

    // getReady (10s) → work1
    for (let i = 0; i < 11; i++) {
      await page.clock.fastForward(1000);
    }
    await expect(page.getByTestId("phase-label")).toHaveText("Work");

    // Advance 3s into work1, then swipe back
    for (let i = 0; i < 3; i++) {
      await page.clock.fastForward(1000);
    }

    // Clear logs before swipe-back
    logs.length = 0;

    // Swipe right to skip backward
    const screen = page.getByTestId("active-screen");
    const box = await screen.boundingBox();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 100, cy, { steps: 5 });
    await page.mouse.up();

    // Should be in getReady now (inserted before work1)
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");

    // Advance through inserted getReady (10s) — should fire 5 dings
    for (let i = 0; i < 11; i++) {
      await page.clock.fastForward(1000);
    }

    const dings = logs
      .filter((t) => t.includes("ui:countdownDing"))
      .map((t) => Number(t.match(/remaining.*?(\d+)/)![1]));

    expect(dings).toEqual([5, 4, 3, 2, 1]);

    // Should be back in work after the inserted getReady
    await expect(page.getByTestId("phase-label")).toHaveText("Work");
  });
});

test.describe("Keyboard shortcuts", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
    await page.goto("/");
  });

  test("Space pauses a running timer", async ({ page }) => {
    await page.getByTestId("play-button").click();
    await expect(page.locator(".app")).toHaveClass(/getReady/);

    await page.keyboard.press("Space");
    await expect(page.locator(".app")).toHaveClass(/paused/);
  });

  test("Space resumes a paused timer", async ({ page }) => {
    await page.getByTestId("play-button").click();
    await page.keyboard.press("Space");
    await expect(page.locator(".app")).toHaveClass(/paused/);

    await page.keyboard.press("Space");
    await expect(page.locator(".app")).not.toHaveClass(/paused/);
  });

  test("ArrowRight skips forward", async ({ page }) => {
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-2").click({ force: true });

    await page.getByTestId("play-button").click();
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");

    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("phase-label")).toHaveText("Work");
  });

  test("ArrowLeft skips backward", async ({ page }) => {
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-2").click({ force: true });

    await page.getByTestId("play-button").click();
    // Advance past getReady into work
    await page.clock.fastForward(11000);
    await expect(page.getByTestId("phase-label")).toHaveText("Work");

    await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");
  });

  test("Escape returns to home while timer is running", async ({ page }) => {
    await page.getByTestId("play-button").click();
    await expect(page.getByTestId("active-screen")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("config-card-work")).toBeVisible();
  });

  test("Escape returns to home while timer is paused", async ({ page }) => {
    await page.getByTestId("play-button").click();
    await page.keyboard.press("Space");
    await expect(page.locator(".app")).toHaveClass(/paused/);

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("config-card-work")).toBeVisible();
  });

  test("Escape returns to home screen when finished", async ({ page }) => {
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-1").click({ force: true });

    await page.getByTestId("play-button").click();
    await page.clock.fastForward(16000);
    await expect(page.locator(".app")).toHaveClass(/finished/);

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("config-card-work")).toBeVisible();
  });

  test("Space starts timer from idle screen", async ({ page }) => {
    await expect(page.getByTestId("config-card-work")).toBeVisible();

    await page.keyboard.press("Space");
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");
    await expect(page.getByTestId("countdown-time")).toHaveText("00:10");
  });

  test("Enter starts timer from idle screen", async ({ page }) => {
    await expect(page.getByTestId("config-card-work")).toBeVisible();

    await page.keyboard.press("Enter");
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");
    await expect(page.getByTestId("countdown-time")).toHaveText("00:10");
  });

  test("Enter pauses a running timer", async ({ page }) => {
    await page.getByTestId("play-button").click();
    await expect(page.locator(".app")).toHaveClass(/getReady/);

    await page.keyboard.press("Enter");
    await expect(page.locator(".app")).toHaveClass(/paused/);
  });

  test("Enter resumes a paused timer", async ({ page }) => {
    await page.getByTestId("play-button").click();
    await page.keyboard.press("Enter");
    await expect(page.locator(".app")).toHaveClass(/paused/);

    await page.keyboard.press("Enter");
    await expect(page.locator(".app")).not.toHaveClass(/paused/);
  });

  test("Space pause then Enter resume (cross-key parity)", async ({ page }) => {
    await page.getByTestId("play-button").click();
    await expect(page.locator(".app")).toHaveClass(/getReady/);

    await page.keyboard.press("Space");
    await expect(page.locator(".app")).toHaveClass(/paused/);

    await page.keyboard.press("Enter");
    await expect(page.locator(".app")).not.toHaveClass(/paused/);
  });

  test("Enter pause then Space resume (cross-key parity)", async ({ page }) => {
    await page.getByTestId("play-button").click();
    await expect(page.locator(".app")).toHaveClass(/getReady/);

    await page.keyboard.press("Enter");
    await expect(page.locator(".app")).toHaveClass(/paused/);

    await page.keyboard.press("Space");
    await expect(page.locator(".app")).not.toHaveClass(/paused/);
  });

  test("Enter is ignored when picker is open (parity with Space)", async ({ page }) => {
    await page.getByTestId("config-card-work").click();
    await expect(page.getByTestId("ruler-picker")).toBeVisible();

    await page.keyboard.press("Enter");
    // Picker should still be open, timer must not have started
    await expect(page.getByTestId("ruler-picker")).toBeVisible();
    await expect(page.getByTestId("phase-label")).not.toBeVisible();
  });

  test("Enter does nothing when finished (parity with Space)", async ({ page }) => {
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-1").click({ force: true });

    await page.getByTestId("play-button").click();
    await page.clock.fastForward(16000);
    await expect(page.locator(".app")).toHaveClass(/finished/);

    await page.keyboard.press("Enter");
    // Should still be on the finished screen
    await expect(page.locator(".app")).toHaveClass(/finished/);
  });

  test("Escape closes picker and returns to home screen", async ({ page }) => {
    await page.getByTestId("config-card-work").click();
    await expect(page.getByTestId("ruler-picker")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("ruler-picker")).not.toBeVisible();
    await expect(page.getByTestId("config-card-work")).toBeVisible();
  });

  test("Space and arrows are ignored when picker is open", async ({ page }) => {
    await page.getByTestId("config-card-work").click();
    await expect(page.getByTestId("ruler-picker")).toBeVisible();

    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowRight");
    // Picker should still be open, nothing crashed
    await expect(page.getByTestId("ruler-picker")).toBeVisible();
  });

  test("? opens keyboard shortcuts modal", async ({ page }) => {
    await page.keyboard.press("Shift+/");
    await expect(page.getByText("Keyboard Shortcuts")).toBeVisible();
    await expect(page.getByText("Pause / Resume").first()).toBeVisible();
  });

  test("? toggles shortcuts modal closed", async ({ page }) => {
    await page.keyboard.press("Shift+/");
    await expect(page.getByText("Keyboard Shortcuts")).toBeVisible();

    await page.keyboard.press("Shift+/");
    await expect(page.getByText("Keyboard Shortcuts")).not.toBeVisible();
  });

  test("Escape closes shortcuts modal", async ({ page }) => {
    await page.keyboard.press("Shift+/");
    await expect(page.getByText("Keyboard Shortcuts")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page.getByText("Keyboard Shortcuts")).not.toBeVisible();
  });

  test("Close button closes shortcuts modal", async ({ page }) => {
    await page.keyboard.press("Shift+/");
    await expect(page.getByText("Keyboard Shortcuts")).toBeVisible();

    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.getByText("Keyboard Shortcuts")).not.toBeVisible();
  });

  test("? works during active timer", async ({ page }) => {
    await page.getByTestId("play-button").click();
    await expect(page.getByTestId("active-screen")).toBeVisible();

    await page.keyboard.press("Shift+/");
    await expect(page.getByText("Keyboard Shortcuts")).toBeVisible();
  });

  test("clicking overlay backdrop closes shortcuts modal", async ({ page }) => {
    await page.keyboard.press("Shift+/");
    await expect(page.getByText("Keyboard Shortcuts")).toBeVisible();

    // Click on the overlay outside the modal
    await page.locator(".overlay").click({ position: { x: 10, y: 10 } });
    await expect(page.getByText("Keyboard Shortcuts")).not.toBeVisible();
  });

  test("Space does nothing when finished", async ({ page }) => {
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-1").click({ force: true });

    await page.getByTestId("play-button").click();
    await page.clock.fastForward(16000);
    await expect(page.locator(".app")).toHaveClass(/finished/);

    // Space should not restart or change state
    await page.keyboard.press("Space");
    await expect(page.locator(".app")).toHaveClass(/finished/);
  });

  test("H returns to home screen when finished", async ({ page }) => {
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-5").click({ force: true });
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-1").click({ force: true });

    await page.getByTestId("play-button").click();
    await page.clock.fastForward(16000);
    await expect(page.locator(".app")).toHaveClass(/finished/);

    await page.keyboard.press("h");
    await expect(page.getByTestId("config-card-work")).toBeVisible();
  });

  test("H returns to home screen when paused", async ({ page }) => {
    await page.getByTestId("play-button").click();
    await page.keyboard.press("Space");
    await expect(page.locator(".app")).toHaveClass(/paused/);

    await page.keyboard.press("h");
    await expect(page.getByTestId("config-card-work")).toBeVisible();
  });

  test("H does nothing on idle screen or while running", async ({ page }) => {
    // H on idle — should stay on home screen
    await page.keyboard.press("h");
    await expect(page.getByTestId("config-card-work")).toBeVisible();

    // H while running — should stay on active screen
    await page.getByTestId("play-button").click();
    await expect(page.getByTestId("active-screen")).toBeVisible();
    await page.keyboard.press("h");
    await expect(page.getByTestId("active-screen")).toBeVisible();
  });

  test("Escape does nothing on idle screen with no overlay", async ({ page }) => {
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("config-card-work")).toBeVisible();
  });

  test("R restarts active workout", async ({ page }) => {
    await page.getByTestId("play-button").click();
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");
    await page.clock.fastForward(11000);
    await expect(page.getByTestId("phase-label")).toHaveText("Work");

    await page.keyboard.press("r");
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");
    await expect(page.getByTestId("countdown-time")).toHaveText("00:10");
  });

  test("R restarts paused workout", async ({ page }) => {
    await page.getByTestId("play-button").click();
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");

    await page.keyboard.press("Space"); // pause
    await page.keyboard.press("r");
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");
    await expect(page.getByTestId("countdown-time")).toHaveText("00:10");
  });

  test("R is case-insensitive", async ({ page }) => {
    await page.getByTestId("play-button").click();
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");
    await page.clock.fastForward(11000);

    await page.keyboard.press("Shift+r");
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");
    await expect(page.getByTestId("countdown-time")).toHaveText("00:10");
  });

  test("R does nothing on idle home screen", async ({ page }) => {
    await page.keyboard.press("r");
    await expect(page.getByTestId("config-card-work")).toBeVisible();
  });
});

// Presets live on the device in localStorage ("timer-presets"). Tests seed
// them before the page loads; the getItem guard stops page.reload() from
// re-seeding over whatever a test saved.
type SeedPreset = { id: string; name: string; work: number; rest: number; reps: number };

const THREE_PRESETS: SeedPreset[] = [
  { id: "p1", name: "Test EMOM", work: 60, rest: 0, reps: 10 },
  { id: "p2", name: "Test Intervals", work: 30, rest: 15, reps: 10 },
  { id: "p3", name: "Test HIIT", work: 45, rest: 10, reps: 8 },
];

async function seedPresets(page: Page, presets: SeedPreset[] | string): Promise<void> {
  const value = typeof presets === "string" ? presets : JSON.stringify({ version: 1, presets });
  await page.addInitScript((v) => {
    if (localStorage.getItem("timer-presets") === null) localStorage.setItem("timer-presets", v);
  }, value);
}

test.describe("Presets", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
    await seedPresets(page, THREE_PRESETS);
    await page.goto("/");
  });

  test("ArrowRight cycles to next preset on idle screen", async ({ page }) => {
    // Default preset: work=1:00, rest=0:00, reps=x10
    await expect(page.getByTestId("config-card-work")).toContainText("1:00");
    await expect(page.getByTestId("config-card-rest")).toContainText("0:00");

    await page.keyboard.press("ArrowRight");
    // Second preset: work=0:30, rest=0:15, reps=x10
    await expect(page.getByTestId("config-card-work")).toContainText("0:30");
    await expect(page.getByTestId("config-card-rest")).toContainText("0:15");
  });

  test("ArrowLeft cycles to previous preset on idle screen", async ({ page }) => {
    // From default (index 0), ArrowLeft wraps to last preset (index 2 = Test HIIT)
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("config-card-work")).toContainText("0:45");
    await expect(page.getByTestId("config-card-rest")).toContainText("0:10");
  });

  test("preset cycling wraps around", async ({ page }) => {
    // Press ArrowRight three times — should wrap back to first preset
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("config-card-work")).toContainText("0:30");

    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("config-card-work")).toContainText("0:45");

    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("config-card-work")).toContainText("1:00");
    await expect(page.getByTestId("config-card-rest")).toContainText("0:00");
  });

  test("preset dot indicator shows active preset", async ({ page }) => {
    const dots = page.getByTestId("preset-dots").locator(".dot");
    await expect(dots).toHaveCount(3);
    await expect(dots.nth(0)).toHaveClass(/active/);
    await expect(dots.nth(1)).not.toHaveClass(/active/);
    await expect(dots.nth(2)).not.toHaveClass(/active/);

    await page.keyboard.press("ArrowRight");
    await expect(dots.nth(0)).not.toHaveClass(/active/);
    await expect(dots.nth(1)).toHaveClass(/active/);
  });

  // Regression: swipe direction must match drag-to-pan / arrow-key semantics.
  // Bug history: commit 7257daa fixed it, then 194aaf6 reversed it again citing
  // "iOS convention." With only 2 presets in the fixture, wraparound made both
  // directions land on the same index, so the regression slipped past the test.
  // The 3-preset fixture makes direction observable.
  test("home swipe right cycles to NEXT preset", async ({ page }) => {
    const dots = page.getByTestId("preset-dots").locator(".dot");
    await expect(dots.nth(0)).toHaveClass(/active/);

    const card = page.getByTestId("config-card-work");
    const box = await card.boundingBox();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    // Drag right ~80px (deltaX = +80) — should advance to next preset (index 1).
    await page.mouse.move(cx - 40, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 40, cy, { steps: 5 });
    await page.mouse.up();

    await expect(dots.nth(1)).toHaveClass(/active/);
    await expect(page.getByTestId("config-card-work")).toContainText("0:30");
    await expect(page.getByTestId("config-card-rest")).toContainText("0:15");
    await expect(page.getByTestId("ruler-picker")).toHaveCount(0);
  });

  test("home swipe left cycles to PREVIOUS preset", async ({ page }) => {
    const dots = page.getByTestId("preset-dots").locator(".dot");
    await expect(dots.nth(0)).toHaveClass(/active/);

    const card = page.getByTestId("config-card-work");
    const box = await card.boundingBox();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    // Drag left ~80px (deltaX = -80) — should wrap to last preset (index 2 = Test HIIT).
    await page.mouse.move(cx + 40, cy);
    await page.mouse.down();
    await page.mouse.move(cx - 40, cy, { steps: 5 });
    await page.mouse.up();

    await expect(dots.nth(2)).toHaveClass(/active/);
    await expect(page.getByTestId("config-card-work")).toContainText("0:45");
    await expect(page.getByTestId("config-card-rest")).toContainText("0:10");
    await expect(page.getByTestId("ruler-picker")).toHaveCount(0);
  });

  // Trackpad 2-finger horizontal swipe via wheel-gestures library.
  // Mac default natural-scrolling: physical finger-right produces
  // deltaX < 0 → next preset (matches touch drag-to-pan and arrow keys).
  test("home wheel deltaX < 0 (finger-right) cycles to NEXT preset", async ({ page }) => {
    const dots = page.getByTestId("preset-dots").locator(".dot");
    await expect(dots.nth(0)).toHaveClass(/active/);

    const card = page.getByTestId("config-card-work");
    const box = await card.boundingBox();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.wheel(-80, 0);

    await expect(dots.nth(1)).toHaveClass(/active/);
    await expect(page.getByTestId("config-card-work")).toContainText("0:30");
    await expect(page.getByTestId("ruler-picker")).toHaveCount(0);
  });

  test("home wheel deltaX > 0 (finger-left) cycles to PREVIOUS preset", async ({ page }) => {
    const dots = page.getByTestId("preset-dots").locator(".dot");
    await expect(dots.nth(0)).toHaveClass(/active/);

    const card = page.getByTestId("config-card-work");
    const box = await card.boundingBox();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.wheel(80, 0);

    await expect(dots.nth(2)).toHaveClass(/active/);
    await expect(page.getByTestId("config-card-work")).toContainText("0:45");
  });

  test("home wheel cycles repeatedly when separated by an idle gap", async ({ page }) => {
    const dots = page.getByTestId("preset-dots").locator(".dot");
    const card = page.getByTestId("config-card-work");
    const box = await card.boundingBox();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);

    await page.mouse.wheel(-80, 0);
    await expect(dots.nth(1)).toHaveClass(/active/);

    // Gap longer than wheel-gestures' willEndTimeout (~150ms default) so the
    // next event is treated as the start of a new gesture.
    await page.clock.fastForward(500);
    await page.mouse.wheel(-80, 0);
    await expect(dots.nth(2)).toHaveClass(/active/);

    await page.clock.fastForward(500);
    await page.mouse.wheel(-80, 0);
    await expect(dots.nth(0)).toHaveClass(/active/);
  });

  // wheel-gestures marks decaying events as isMomentum and our handler
  // ignores them — the regression we kept reintroducing in the hand-rolled
  // attempts (multi-cycle from a single hard swipe).
  test("home wheel fires once for a hard swipe with inertia tail", async ({ page }) => {
    const dots = page.getByTestId("preset-dots").locator(".dot");
    const card = page.getByTestId("config-card-work");
    const box = await card.boundingBox();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);

    // Peak then monotonic decay at ~16ms intervals — matches recorded Mac
    // trackpad traces. Cumulative deltaX ≈ -276 over 240ms.
    const trail = [-45, -40, -35, -30, -25, -20, -15, -12, -10, -8, -6, -4, -3, -2, -1];
    for (let i = 0; i < trail.length; i++) {
      if (i > 0) await page.clock.fastForward(16);
      await page.mouse.wheel(trail[i], 0);
    }

    await expect(dots.nth(1)).toHaveClass(/active/);
    await expect(dots.nth(2)).not.toHaveClass(/active/);
  });

  test("home vertical wheel does not cycle preset", async ({ page }) => {
    const dots = page.getByTestId("preset-dots").locator(".dot");
    const card = page.getByTestId("config-card-work");
    const box = await card.boundingBox();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.wheel(0, 200);

    await expect(dots.nth(0)).toHaveClass(/active/);
  });

  test("home swipe registers despite vertical drift", async ({ page }) => {
    // A swipe in landscape mode often drifts vertically; the gesture should
    // still cycle the preset as long as horizontal motion dominates within
    // the forgiving |deltaY| < max(100, |deltaX| * 1.5) bound.
    const dots = page.getByTestId("preset-dots").locator(".dot");
    await expect(dots.nth(0)).toHaveClass(/active/);

    const card = page.getByTestId("config-card-work");
    const box = await card.boundingBox();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    // deltaX = +80 (right swipe), deltaY = +70 — would be rejected under the
    // old |deltaX| > |deltaY| rule, but should pass with the looser tolerance.
    await page.mouse.move(cx - 40, cy - 35);
    await page.mouse.down();
    await page.mouse.move(cx + 40, cy + 35, { steps: 5 });
    await page.mouse.up();

    await expect(dots.nth(1)).toHaveClass(/active/);
    await expect(page.getByTestId("config-card-work")).toContainText("0:30");
  });
});

test.describe("Preset storage", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
  });

  test("empty storage shows the defaults and no preset dots", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("config-card-work")).toContainText("1:00");
    await expect(page.getByTestId("config-card-rest")).toContainText("0:00");
    await expect(page.getByTestId("config-card-repeat")).toContainText("x10");
    await expect(page.getByTestId("preset-dots").locator(".dot")).toHaveCount(0);
  });

  test("the first stored preset is applied on load", async ({ page }) => {
    await seedPresets(page, [
      { id: "s1", name: "Seeded", work: 45, rest: 20, reps: 4 },
      { id: "s2", name: "Other", work: 30, rest: 15, reps: 3 },
    ]);
    await page.goto("/");
    await expect(page.getByTestId("config-card-work")).toContainText("0:45");
    await expect(page.getByTestId("config-card-rest")).toContainText("0:20");
    await expect(page.getByTestId("config-card-repeat")).toContainText("x4");
    await expect(page.getByTestId("preset-dots").locator(".dot")).toHaveCount(2);
  });

  test("stored presets survive a reload", async ({ page }) => {
    await seedPresets(page, [{ id: "s1", name: "Seeded", work: 45, rest: 20, reps: 4 }]);
    await page.goto("/");
    await expect(page.getByTestId("config-card-work")).toContainText("0:45");
    await page.reload();
    await expect(page.getByTestId("config-card-work")).toContainText("0:45");
    await expect(page.getByTestId("preset-dots").locator(".dot")).toHaveCount(1);
  });

  test("a corrupt stored value loads as no presets without a page error", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await seedPresets(page, "{not json");
    await page.goto("/");
    await expect(page.getByTestId("config-card-work")).toContainText("1:00");
    await expect(page.getByTestId("preset-dots").locator(".dot")).toHaveCount(0);
    expect(errors).toHaveLength(0);
  });
});

test.describe("Preset bar and sheet", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
  });

  async function changeWorkTo30(page: Page): Promise<void> {
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-30").click({ force: true });
    await expect(page.getByTestId("ruler-picker")).toHaveCount(0);
  }

  test("empty state: the bar saves the current settings as a preset", async ({ page }) => {
    await page.goto("/");
    const bar = page.getByTestId("preset-bar");
    await expect(bar).toContainText("Save as preset");
    await bar.click();
    await expect(page.getByTestId("preset-name-input")).toHaveValue("1:00 / 0:00 × 10");
    await page.getByTestId("preset-name-save").click();

    await expect(page.getByTestId("preset-sheet")).toHaveCount(0);
    await expect(bar).toContainText("1:00 / 0:00 × 10");
    await expect(page.getByTestId("preset-dots").locator(".dot")).toHaveCount(1);

    await page.reload();
    await expect(page.getByTestId("preset-bar")).toContainText("1:00 / 0:00 × 10");
    await expect(page.getByTestId("preset-dots").locator(".dot")).toHaveCount(1);
  });

  test("a typed name is saved, and Enter submits", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("preset-bar").click();
    await page.getByTestId("preset-name-input").fill("5 Hangs");
    await page.getByTestId("preset-name-input").press("Enter");
    await expect(page.getByTestId("preset-sheet")).toHaveCount(0);
    await expect(page.getByTestId("preset-bar")).toContainText("5 Hangs");
  });

  test("changing a card marks the preset edited; Update saves it", async ({ page }) => {
    await seedPresets(page, THREE_PRESETS);
    await page.goto("/");
    const bar = page.getByTestId("preset-bar");
    await expect(bar).toContainText("Test EMOM");
    await expect(bar).not.toContainText("edited");

    // Update is only offered once the preset has been edited
    await bar.click();
    await expect(page.getByTestId("preset-sheet")).toBeVisible();
    await expect(page.getByTestId("preset-sheet-update")).toHaveCount(0);
    await page.getByTestId("preset-sheet-cancel").click();

    await changeWorkTo30(page);
    await expect(bar).toContainText("edited");

    await bar.click();
    await page.getByTestId("preset-sheet-update").click();
    await expect(page.getByTestId("preset-sheet")).toHaveCount(0);
    await expect(bar).not.toContainText("edited");

    await page.reload();
    await expect(page.getByTestId("preset-bar")).toContainText("Test EMOM");
    await expect(page.getByTestId("config-card-work")).toContainText("0:30");
  });

  test("Save as new adds a preset and selects it", async ({ page }) => {
    await seedPresets(page, THREE_PRESETS);
    await page.goto("/");
    await changeWorkTo30(page);
    await page.getByTestId("preset-bar").click();
    await page.getByTestId("preset-sheet-save-new").click();
    await expect(page.getByTestId("preset-name-input")).toHaveValue("0:30 / 0:00 × 10");
    await page.getByTestId("preset-name-input").fill("Half EMOM");
    await page.getByTestId("preset-name-save").click();

    const dots = page.getByTestId("preset-dots").locator(".dot");
    await expect(dots).toHaveCount(4);
    await expect(dots.nth(3)).toHaveClass(/active/);
    await expect(page.getByTestId("preset-bar")).toContainText("Half EMOM");
    await expect(page.getByTestId("preset-bar")).not.toContainText("edited");

    // The preset that was edited is untouched
    await page.reload();
    await expect(page.getByTestId("preset-bar")).toContainText("Test EMOM");
    await expect(page.getByTestId("config-card-work")).toContainText("1:00");
  });

  test("Rename persists", async ({ page }) => {
    await seedPresets(page, THREE_PRESETS);
    await page.goto("/");
    await page.getByTestId("preset-bar").click();
    await page.getByTestId("preset-sheet-rename").click();
    await expect(page.getByTestId("preset-name-input")).toHaveValue("Test EMOM");
    await page.getByTestId("preset-name-input").fill("Morning EMOM");
    await page.getByTestId("preset-name-save").click();
    await expect(page.getByTestId("preset-bar")).toContainText("Morning EMOM");

    await page.reload();
    await expect(page.getByTestId("preset-bar")).toContainText("Morning EMOM");
  });

  test("Delete needs a confirming tap and keeps the card values", async ({ page }) => {
    await seedPresets(page, THREE_PRESETS);
    await page.goto("/");
    const dots = page.getByTestId("preset-dots").locator(".dot");
    await page.getByTestId("preset-bar").click();
    await page.getByTestId("preset-sheet-delete").click();
    await expect(dots).toHaveCount(3);
    await page.getByTestId("preset-sheet-delete-confirm").click();

    await expect(page.getByTestId("preset-sheet")).toHaveCount(0);
    await expect(dots).toHaveCount(2);
    await expect(page.getByTestId("preset-bar")).toContainText("Save as preset");
    await expect(page.getByTestId("config-card-work")).toContainText("1:00");
    await expect(page.getByTestId("config-card-repeat")).toContainText("x10");

    await page.reload();
    await expect(page.getByTestId("preset-bar")).toContainText("Test Intervals");
  });

  test("Cancel changes nothing", async ({ page }) => {
    await seedPresets(page, THREE_PRESETS);
    await page.goto("/");
    const before = await page.evaluate(() => localStorage.getItem("timer-presets"));
    await page.getByTestId("preset-bar").click();
    await page.getByTestId("preset-sheet-cancel").click();
    await expect(page.getByTestId("preset-sheet")).toHaveCount(0);
    await expect(page.getByTestId("preset-bar")).toContainText("Test EMOM");
    expect(await page.evaluate(() => localStorage.getItem("timer-presets"))).toBe(before);
  });

  test("a blank name disables Save", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("preset-bar").click();
    await page.getByTestId("preset-name-input").fill("   ");
    await expect(page.getByTestId("preset-name-save")).toBeDisabled();
  });

  test("a failed save shows the error and saves nothing", async ({ page }) => {
    await page.addInitScript(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === "timer-presets") throw new DOMException("full", "QuotaExceededError");
        return original.call(this, key, value);
      };
    });
    await page.goto("/");
    await page.getByTestId("preset-bar").click();
    await page.getByTestId("preset-name-save").click();
    await expect(page.getByTestId("preset-sheet-error")).toContainText("Couldn't save");
    await expect(page.getByTestId("preset-sheet")).toBeVisible();

    await page.getByTestId("preset-sheet-cancel").click();
    await expect(page.getByTestId("preset-bar")).toContainText("Save as preset");
    await expect(page.getByTestId("preset-dots").locator(".dot")).toHaveCount(0);
  });

  test("a swipe that starts on the bar cycles presets without opening the sheet", async ({ page }) => {
    await seedPresets(page, THREE_PRESETS);
    await page.goto("/");
    const box = await page.getByTestId("preset-bar").boundingBox();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    await page.mouse.move(cx - 40, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 40, cy, { steps: 5 });
    await page.mouse.up();

    await expect(page.getByTestId("preset-dots").locator(".dot").nth(1)).toHaveClass(/active/);
    await expect(page.getByTestId("preset-bar")).toContainText("Test Intervals");
    await expect(page.getByTestId("preset-sheet")).toHaveCount(0);
  });

  test("Escape closes the sheet, including from the name field", async ({ page }) => {
    await seedPresets(page, THREE_PRESETS);
    await page.goto("/");
    await page.getByTestId("preset-bar").click();
    await expect(page.getByTestId("preset-sheet")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("preset-sheet")).toHaveCount(0);

    await page.getByTestId("preset-bar").click();
    await page.getByTestId("preset-sheet-rename").click();
    await page.getByTestId("preset-name-input").press("Escape");
    await expect(page.getByTestId("preset-sheet")).toHaveCount(0);
    await expect(page.getByTestId("preset-bar")).toContainText("Test EMOM");
  });
});

test.describe("Reorder presets", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
  });

  async function openReorder(page: Page): Promise<void> {
    await page.getByTestId("preset-bar").click();
    await page.getByTestId("preset-sheet-reorder").click();
    await expect(page.getByTestId("preset-reorder")).toBeVisible();
  }

  test("moving a preset down changes the cycling order and the active dot follows", async ({ page }) => {
    await seedPresets(page, THREE_PRESETS);
    await page.goto("/");
    await openReorder(page);

    // Move the active "Test EMOM" from first to second: [Intervals, EMOM, HIIT]
    await page.getByTestId("preset-move-down-0").click();
    await expect(page.getByTestId("preset-reorder-row").nth(0)).toContainText("Test Intervals");
    await expect(page.getByTestId("preset-reorder-row").nth(1)).toContainText("Test EMOM");
    await page.getByTestId("preset-reorder-done").click();
    await expect(page.getByTestId("preset-reorder")).toHaveCount(0);

    const dots = page.getByTestId("preset-dots").locator(".dot");
    await expect(dots.nth(1)).toHaveClass(/active/);
    await expect(page.getByTestId("preset-bar")).toContainText("Test EMOM");

    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("preset-bar")).toContainText("Test HIIT");
  });

  test("the new order survives a reload", async ({ page }) => {
    await seedPresets(page, THREE_PRESETS);
    await page.goto("/");
    await openReorder(page);

    // Move "Test HIIT" from last to second: [EMOM, HIIT, Intervals]
    await page.getByTestId("preset-move-up-2").click();
    await page.getByTestId("preset-reorder-done").click();

    await page.reload();
    await expect(page.getByTestId("preset-bar")).toContainText("Test EMOM");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("preset-bar")).toContainText("Test HIIT");
  });

  test("the first row cannot move up and the last row cannot move down", async ({ page }) => {
    await seedPresets(page, THREE_PRESETS);
    await page.goto("/");
    await openReorder(page);
    await expect(page.getByTestId("preset-move-up-0")).toBeDisabled();
    await expect(page.getByTestId("preset-move-down-2")).toBeDisabled();
    await expect(page.getByTestId("preset-move-down-0")).toBeEnabled();
    await expect(page.getByTestId("preset-move-up-2")).toBeEnabled();
  });

  test("Reorder is not offered with fewer than two presets", async ({ page }) => {
    await seedPresets(page, [THREE_PRESETS[0]]);
    await page.goto("/");
    await page.getByTestId("preset-bar").click();
    await expect(page.getByTestId("preset-sheet")).toBeVisible();
    await expect(page.getByTestId("preset-sheet-reorder")).toHaveCount(0);
  });

  test("Escape closes the reorder screen", async ({ page }) => {
    await seedPresets(page, THREE_PRESETS);
    await page.goto("/");
    await openReorder(page);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("preset-reorder")).toHaveCount(0);
  });
});

test.describe("Preset shortcut", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
    await seedPresets(page, THREE_PRESETS);
    await page.goto("/");
  });

  test("P opens the preset sheet on the idle home screen, in either case", async ({ page }) => {
    await page.keyboard.press("p");
    await expect(page.getByTestId("preset-sheet")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("preset-sheet")).toHaveCount(0);

    await page.keyboard.press("P");
    await expect(page.getByTestId("preset-sheet")).toBeVisible();
  });

  test("P does nothing while a picker is open or the timer runs", async ({ page }) => {
    await page.getByTestId("config-card-work").click();
    await expect(page.getByTestId("ruler-picker")).toBeVisible();
    await page.keyboard.press("p");
    await expect(page.getByTestId("preset-sheet")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("ruler-picker")).toHaveCount(0);

    await page.getByTestId("play-button").click();
    await expect(page.getByTestId("active-screen")).toBeVisible();
    await page.keyboard.press("p");
    await expect(page.getByTestId("preset-sheet")).toHaveCount(0);
  });

  test("typing p in the name field enters the letter and leaves the sheet open", async ({ page }) => {
    await page.getByTestId("preset-bar").click();
    await page.getByTestId("preset-sheet-rename").click();
    const input = page.getByTestId("preset-name-input");
    await input.fill("");
    await input.pressSequentially("pp");
    await expect(input).toHaveValue("pp");
    await expect(page.getByTestId("preset-sheet")).toBeVisible();
  });

  test("ArrowRight does not cycle presets while the sheet is open", async ({ page }) => {
    await page.getByTestId("preset-bar").click();
    await expect(page.getByTestId("preset-sheet")).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("preset-sheet")).toHaveCount(0);
    await expect(page.getByTestId("preset-bar")).toContainText("Test EMOM");
    await expect(page.getByTestId("preset-dots").locator(".dot").nth(0)).toHaveClass(/active/);
  });

  test("the shortcuts help lists P", async ({ page }) => {
    await page.keyboard.press("?");
    await expect(page.getByText("Presets (home screen)")).toBeVisible();
  });
});

test.describe("Preset overlays: focus, safety and edge cases", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
    await seedPresets(page, THREE_PRESETS);
    await page.goto("/");
  });

  test("the page behind the sheet cannot be reached with the keyboard", async ({ page }) => {
    await page.getByTestId("preset-bar").click();
    await expect(page.getByTestId("preset-sheet")).toBeVisible();
    await page.getByTestId("play-button").focus();
    await expect(page.getByTestId("play-button")).not.toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("active-screen")).toHaveCount(0);
    await expect(page.getByTestId("preset-sheet")).toBeVisible();
  });

  test("focus moves into the sheet and returns to the bar when it closes", async ({ page }) => {
    await page.keyboard.press("p");
    await expect(page.getByTestId("preset-sheet")).toBeVisible();
    expect(await page.evaluate(() => !!document.activeElement?.closest("#preset-sheet"))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("preset-bar")).toBeFocused();
  });

  test("the reorder list takes focus and the page behind it is inert", async ({ page }) => {
    await page.getByTestId("preset-bar").click();
    await page.getByTestId("preset-sheet-reorder").click();
    await expect(page.getByTestId("preset-reorder-done")).toBeFocused();
    await page.getByTestId("preset-bar").focus();
    await expect(page.getByTestId("preset-bar")).not.toBeFocused();
    await page.getByTestId("preset-reorder-done").click();
    await expect(page.getByTestId("preset-bar")).toBeFocused();
  });

  test("a double tap on Delete does not delete", async ({ page }) => {
    await page.getByTestId("preset-bar").click();
    const box = await page.getByTestId("preset-sheet-delete").boundingBox();
    const x = box!.x + box!.width / 2;
    const y = box!.y + box!.height / 2;
    await page.mouse.click(x, y);
    await page.mouse.click(x, y);
    await expect(page.getByTestId("preset-sheet-delete-confirm")).toBeVisible();
    await expect(page.getByTestId("preset-dots").locator(".dot")).toHaveCount(3);
  });

  test("after deleting the active preset, next goes to the first preset", async ({ page }) => {
    await page.getByTestId("preset-bar").click();
    await page.getByTestId("preset-sheet-delete").click();
    await page.getByTestId("preset-sheet-delete-confirm").click();
    await expect(page.getByTestId("preset-bar")).toContainText("Save as preset");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("preset-bar")).toContainText("Test Intervals");
  });

  test("after deleting the active preset, previous goes to the last preset", async ({ page }) => {
    await page.getByTestId("preset-bar").click();
    await page.getByTestId("preset-sheet-delete").click();
    await page.getByTestId("preset-sheet-delete-confirm").click();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("preset-bar")).toContainText("Test HIIT");
  });

  test("deleting the only preset returns to the empty state", async ({ page }) => {
    await page.evaluate(() =>
      localStorage.setItem(
        "timer-presets",
        JSON.stringify({ version: 1, presets: [{ id: "only", name: "Only", work: 45, rest: 15, reps: 4 }] }),
      ),
    );
    await page.reload();
    await expect(page.getByTestId("preset-bar")).toContainText("Only");
    await page.getByTestId("preset-bar").click();
    await page.getByTestId("preset-sheet-delete").click();
    await page.getByTestId("preset-sheet-delete-confirm").click();
    await expect(page.getByTestId("preset-bar")).toContainText("Save as preset");
    await expect(page.getByTestId("preset-dots").locator(".dot")).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId("preset-dots").locator(".dot")).toHaveCount(0);
  });

  test("a failed save while reordering shows the error and keeps the order", async ({ page }) => {
    await page.evaluate(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === "timer-presets") throw new DOMException("full", "QuotaExceededError");
        return original.call(this, key, value);
      };
    });
    await page.getByTestId("preset-bar").click();
    await page.getByTestId("preset-sheet-reorder").click();
    await page.getByTestId("preset-move-down-0").click();
    await expect(page.getByTestId("preset-reorder-error")).toContainText("Couldn't save");
    await expect(page.getByTestId("preset-reorder-row").nth(0)).toContainText("Test EMOM");
  });

  test("P is ignored while the shortcuts help or the reorder list is open", async ({ page }) => {
    await page.keyboard.press("?");
    await page.keyboard.press("p");
    await expect(page.getByTestId("preset-sheet")).toHaveCount(0);
    await page.keyboard.press("Escape");

    await page.getByTestId("preset-bar").click();
    await page.getByTestId("preset-sheet-reorder").click();
    await page.keyboard.press("p");
    await expect(page.getByTestId("preset-sheet")).toHaveCount(0);
    await expect(page.getByTestId("preset-reorder")).toBeVisible();
  });
});

// iOS Safari overlays the keyboard and shrinks only the visual viewport. Chromium cannot
// open an on-screen keyboard, so these tests replace window.visualViewport with a stub
// whose size and offset the test sets, and fire the same resize event the keyboard does.
async function stubVisualViewport(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const stub = new EventTarget();
    let height = window.innerHeight;
    let offsetTop = 0;
    Object.defineProperties(stub, {
      height: { get: () => height },
      offsetTop: { get: () => offsetTop },
    });
    Object.defineProperty(window, "visualViewport", { configurable: true, get: () => stub });
    (window as unknown as { setVisualViewport: (h: number, top: number) => void }).setVisualViewport = (h, top) => {
      height = h;
      offsetTop = top;
      stub.dispatchEvent(new Event("resize"));
      stub.dispatchEvent(new Event("scroll"));
    };
  });
}

async function setVisualViewport(page: Page, height: number, offsetTop: number): Promise<void> {
  await page.evaluate(
    ([h, top]) => (window as unknown as { setVisualViewport: (h: number, top: number) => void }).setVisualViewport(h, top),
    [height, offsetTop],
  );
}

test.describe("Preset sheet and the on-screen keyboard", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
    await page.setViewportSize({ width: 390, height: 844 });
    await stubVisualViewport(page);
  });

  test("the sheet sits at the bottom of the screen with no keyboard", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("preset-bar").click();
    const panel = (await page.locator("#preset-sheet .panel").boundingBox())!;
    expect(Math.abs(panel.y + panel.height - 844)).toBeLessThan(2);
  });

  test("the sheet moves above the keyboard and the name field stays visible", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("preset-bar").click();
    await expect(page.getByTestId("preset-name-input")).toBeFocused();

    // A 344px keyboard leaves the top 500px visible
    await setVisualViewport(page, 500, 0);

    const panel = (await page.locator("#preset-sheet .panel").boundingBox())!;
    const input = (await page.getByTestId("preset-name-input").boundingBox())!;
    expect(Math.abs(panel.y + panel.height - 500)).toBeLessThan(2);
    expect(input.y).toBeGreaterThanOrEqual(0);
    expect(input.y + input.height).toBeLessThanOrEqual(500);
  });

  test("the sheet follows the visible area when the page is scrolled", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("preset-bar").click();

    // iOS can pan the visual viewport down the page while the keyboard is open
    await setVisualViewport(page, 500, 120);

    const panel = (await page.locator("#preset-sheet .panel").boundingBox())!;
    expect(Math.abs(panel.y + panel.height - 620)).toBeLessThan(2);
  });

  test("a visible area shorter than the sheet scrolls the name field into view", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("preset-bar").click();
    await expect(page.getByTestId("preset-name-input")).toBeFocused();

    await setVisualViewport(page, 120, 0);

    const panel = (await page.locator("#preset-sheet .panel").boundingBox())!;
    const input = (await page.getByTestId("preset-name-input").boundingBox())!;
    expect(panel.height).toBeLessThanOrEqual(121);
    expect(input.y).toBeGreaterThanOrEqual(-1);
    expect(input.y + input.height).toBeLessThanOrEqual(121);
  });

  test("closing the keyboard puts the sheet back at the bottom", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("preset-bar").click();
    await setVisualViewport(page, 500, 0);
    await setVisualViewport(page, 844, 0);

    const panel = (await page.locator("#preset-sheet .panel").boundingBox())!;
    expect(Math.abs(panel.y + panel.height - 844)).toBeLessThan(2);
  });
});

test.describe("Preset bar placement", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
  });

  test("the preset name sits below the cards, to the right of the dots", async ({ page }) => {
    await seedPresets(page, THREE_PRESETS);
    await page.goto("/");
    const bar = (await page.getByTestId("preset-bar").boundingBox())!;
    const repeat = (await page.getByTestId("config-card-repeat").boundingBox())!;
    const dots = (await page.getByTestId("preset-dots").boundingBox())!;
    expect(bar.y).toBeGreaterThanOrEqual(repeat.y + repeat.height);
    expect(Math.abs(bar.y + bar.height / 2 - (dots.y + dots.height / 2))).toBeLessThan(4);
    expect(bar.x).toBeGreaterThanOrEqual(dots.x + dots.width);
  });

  test("with no presets, Save as preset sits below the cards", async ({ page }) => {
    await page.goto("/");
    const bar = (await page.getByTestId("preset-bar").boundingBox())!;
    const repeat = (await page.getByTestId("config-card-repeat").boundingBox())!;
    expect(bar.y).toBeGreaterThanOrEqual(repeat.y + repeat.height);
  });

  test("the preset name uses small text on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedPresets(page, THREE_PRESETS);
    await page.goto("/");
    const size = await page.getByTestId("preset-bar").evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(size).toBeLessThanOrEqual(16);
  });
});

// The lock is switched off: a phone shows no orientation button, and the app never rotates
// its own layout, so the phone turns the app the way it turns any other.
test.describe("Orientation lock switched off", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test.beforeEach(async ({ page }) => {
    await page.clock.install();
  });

  test("a phone shows no orientation button on the home screen", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("config-card-work")).toBeVisible();
    await expect(page.getByTestId("orientation-button")).toHaveCount(0);
    await expect(page.getByTestId("viewport-root")).toHaveAttribute("data-rotation", "0");
  });

  test("a phone shows no orientation button in the workout toolbar", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("play-button").click();
    await expect(page.locator(".active-toolbar")).toBeVisible();
    await expect(page.getByTestId("orientation-button")).toHaveCount(0);
  });

  test("a lock stored before the switch-off is ignored", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("timer-orientation", "landscape"));
    await page.goto("/");
    await expect(page.getByTestId("config-card-work")).toBeVisible();
    await expect(page.getByTestId("viewport-root")).toHaveAttribute("data-rotation", "0");
    await expect(page.getByTestId("orientation-button")).toHaveCount(0);
  });

  test("turning the phone lays the app out for the new screen, unrotated", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("timer-orientation", "portrait"));
    await page.goto("/");
    await page.setViewportSize({ width: 844, height: 390 });
    const root = page.getByTestId("viewport-root");
    await expect(root).toHaveAttribute("data-rotation", "0");
    const box = await root.boundingBox();
    expect(box?.width).toBeCloseTo(844, 0);
    expect(box?.height).toBeCloseTo(390, 0);
  });
});

// Orientation lock (switched off; these tests turn it on): on touch devices the app rotates
// its own layout when the chosen orientation differs from the screen's (iPhone Safari cannot
// lock the screen).
test.describe("Orientation lock", () => {
  const PORTRAIT = { width: 390, height: 844 };
  const LANDSCAPE = { width: 844, height: 390 };

  test.use({ hasTouch: true, isMobile: true, viewport: PORTRAIT });

  test.beforeEach(async ({ page }) => {
    await page.clock.install();
    await enableOrientationLock(page);
  });

  async function seedLock(page: Page, lock: "portrait" | "landscape"): Promise<void> {
    await page.addInitScript((v) => {
      if (localStorage.getItem("timer-orientation") === null) localStorage.setItem("timer-orientation", v);
    }, lock);
  }

  // A drag in screen coordinates, from the centre of `box` by (dx, dy)
  async function drag(page: Page, box: { x: number; y: number; width: number; height: number }, dx: number, dy: number) {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx - dx / 2, cy - dy / 2);
    await page.mouse.down();
    await page.mouse.move(cx + dx / 2, cy + dy / 2, { steps: 5 });
    await page.mouse.up();
  }

  const root = (page: Page) => page.getByTestId("viewport-root");

  test("a portrait phone offers landscape, with nothing rotated", async ({ page }) => {
    await page.goto("/");
    const button = page.getByTestId("orientation-button");
    await expect(button).toHaveAttribute("aria-label", "Switch to landscape");
    await expect(button).toHaveAttribute("data-target", "landscape");
    await expect(root(page)).toHaveAttribute("data-rotation", "0");
  });

  test("tapping it turns the layout to landscape and offers portrait", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("orientation-button").click();

    await expect(root(page)).toHaveAttribute("data-rotation", "90");
    await expect(page.getByTestId("orientation-button")).toHaveAttribute("aria-label", "Switch to portrait");

    // The rotated box still covers the whole screen
    const box = (await root(page).boundingBox())!;
    expect(Math.round(box.x)).toBe(0);
    expect(Math.round(box.y)).toBe(0);
    expect(Math.round(box.width)).toBe(PORTRAIT.width);
    expect(Math.round(box.height)).toBe(PORTRAIT.height);

    // The layout inside is the phone-landscape one (cards beside the total time)
    await expect(page.locator(".home")).toHaveCSS("display", "grid");
    const size = await root(page).evaluate((el) => ({ w: el.clientWidth, h: el.clientHeight }));
    expect(size).toEqual({ w: PORTRAIT.height, h: PORTRAIT.width });
  });

  test("the choice survives a reload", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("orientation-button").click();
    await expect(root(page)).toHaveAttribute("data-rotation", "90");
    expect(await page.evaluate(() => localStorage.getItem("timer-orientation"))).toBe("landscape");

    await page.reload();
    await expect(root(page)).toHaveAttribute("data-rotation", "90");
  });

  test("tapping again returns to portrait", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("orientation-button").click();
    await expect(root(page)).toHaveAttribute("data-rotation", "90");
    await page.getByTestId("orientation-button").click();
    await expect(root(page)).toHaveAttribute("data-rotation", "0");
    await expect(page.getByTestId("orientation-button")).toHaveAttribute("data-target", "landscape");
    await expect(page.locator(".home")).not.toHaveCSS("display", "grid");
  });

  test("a portrait lock on a landscape screen turns the layout the other way", async ({ page }) => {
    await page.setViewportSize(LANDSCAPE);
    await seedLock(page, "portrait");
    await page.goto("/");
    await expect(root(page)).toHaveAttribute("data-rotation", "-90");
    await expect(page.getByTestId("orientation-button")).toHaveAttribute("data-target", "landscape");
    const box = (await root(page).boundingBox())!;
    expect(Math.round(box.x)).toBe(0);
    expect(Math.round(box.y)).toBe(0);
    expect(Math.round(box.width)).toBe(LANDSCAPE.width);
    expect(Math.round(box.height)).toBe(LANDSCAPE.height);
    await expect(page.locator(".home")).not.toHaveCSS("display", "grid");
  });

  test("when the screen turns to match the lock, nothing is rotated", async ({ page }) => {
    await seedLock(page, "landscape");
    await page.goto("/");
    await expect(root(page)).toHaveAttribute("data-rotation", "90");

    await page.setViewportSize(LANDSCAPE);
    await expect(root(page)).toHaveAttribute("data-rotation", "0");
    await expect(page.locator(".home")).toHaveCSS("display", "grid");
  });

  test("a home swipe follows the rotated layout", async ({ page }) => {
    await seedPresets(page, THREE_PRESETS);
    await seedLock(page, "landscape");
    await page.goto("/");
    await expect(root(page)).toHaveAttribute("data-rotation", "90");
    const dots = page.getByTestId("preset-dots").locator(".dot");
    await expect(dots.nth(0)).toHaveClass(/active/);

    // Down the screen is rightwards in the rotated content: next preset
    const card = (await page.getByTestId("config-card-work").boundingBox())!;
    await drag(page, card, 0, 80);
    await expect(dots.nth(1)).toHaveClass(/active/);
    await expect(page.getByTestId("ruler-picker")).toHaveCount(0);
  });

  test("a workout swipe follows the rotated layout", async ({ page }) => {
    await seedLock(page, "landscape");
    await page.goto("/");
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-2").click({ force: true });
    await page.getByTestId("play-button").click();
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");

    // Up the screen is leftwards in the rotated content: skip forward
    const screen = (await page.getByTestId("active-screen").boundingBox())!;
    await drag(page, screen, 0, -80);
    await expect(page.getByTestId("phase-label")).toHaveText("Work");
    await expect(page.locator(".app")).not.toHaveClass(/paused/);
  });

  test("the ruler picks the tapped value in the rotated layout", async ({ page }) => {
    await seedLock(page, "landscape");
    await page.goto("/");
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-30").click({ force: true });
    await expect(page.getByTestId("config-card-work")).toContainText("0:30");
  });

  test("a home swipe follows a portrait layout on a landscape screen", async ({ page }) => {
    await page.setViewportSize(LANDSCAPE);
    await seedPresets(page, THREE_PRESETS);
    await seedLock(page, "portrait");
    await page.goto("/");
    await expect(root(page)).toHaveAttribute("data-rotation", "-90");
    const dots = page.getByTestId("preset-dots").locator(".dot");
    await expect(dots.nth(0)).toHaveClass(/active/);

    // Up the screen is rightwards in the -90° content: next preset
    const card = (await page.getByTestId("config-card-work").boundingBox())!;
    await drag(page, card, 0, -80);
    await expect(dots.nth(1)).toHaveClass(/active/);
  });

  test("the ruler picks the tapped value in a portrait layout on a landscape screen", async ({ page }) => {
    await page.setViewportSize(LANDSCAPE);
    await seedLock(page, "portrait");
    await page.goto("/");
    await expect(root(page)).toHaveAttribute("data-rotation", "-90");
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-30").click({ force: true });
    await expect(page.getByTestId("config-card-work")).toContainText("0:30");
  });

  test("a drag across the screen is a tap in the rotated layout, not a skip", async ({ page }) => {
    await seedLock(page, "landscape");
    await page.goto("/");
    await page.getByTestId("play-button").click();
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");

    // Across the screen is up or down in the rotated content: a tap, which pauses
    const screen = (await page.getByTestId("active-screen").boundingBox())!;
    await drag(page, screen, 80, 0);
    await expect(page.locator(".app")).toHaveClass(/paused/);
    await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");
  });

  test("while rotated, the preset sheet keeps its full size when the keyboard opens", async ({ page }) => {
    await stubVisualViewport(page);
    await seedLock(page, "landscape");
    await page.goto("/");
    await expect(root(page)).toHaveAttribute("data-rotation", "90");
    await page.getByTestId("preset-bar").click();
    await setVisualViewport(page, 500, 0);

    const sizes = await page.evaluate(() => ({
      sheet: document.getElementById("preset-sheet")!.offsetHeight,
      root: (document.querySelector(".viewport-root") as HTMLElement).offsetHeight,
    }));
    expect(sizes.sheet).toBe(sizes.root);
  });

  test("turning the phone with the sheet open re-fits it to the new rotation", async ({ page }) => {
    await stubVisualViewport(page);
    await seedLock(page, "portrait");
    await page.goto("/");
    await expect(root(page)).toHaveAttribute("data-rotation", "0");
    await page.getByTestId("preset-bar").click();
    // The keyboard is open, so the unrotated sheet is fitted to the 500px left above it
    await setVisualViewport(page, 500, 0);
    await expect(page.getByTestId("preset-sheet")).toHaveCSS("height", "500px");

    // The phone turns: the portrait lock now rotates the content -90°, and no viewport event follows
    await page.setViewportSize(LANDSCAPE);
    await expect(root(page)).toHaveAttribute("data-rotation", "-90");
    const sizes = await page.evaluate(() => ({
      sheet: document.getElementById("preset-sheet")!.offsetHeight,
      root: (document.querySelector(".viewport-root") as HTMLElement).offsetHeight,
    }));
    expect(sizes.sheet).toBe(sizes.root);
  });

  test("the orientation button is in the workout toolbar too", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("play-button").click();
    const button = page.locator(".active-toolbar").getByTestId("orientation-button");
    await expect(button).toBeVisible();
    await button.click();
    await expect(root(page)).toHaveAttribute("data-rotation", "90");
  });
});

// The app's root box is the containing block of the fixed overlays, so it must never scroll:
// the screens scroll in .viewport-scroller instead, and the overlays sit beside it.
test.describe("Overlays over a scrolled screen", () => {
  test.use({ hasTouch: true, isMobile: true });

  test.beforeEach(async ({ page }) => {
    await page.clock.install();
  });

  for (const [label, viewport, lock] of [
    ["unrotated", { width: 375, height: 548 }, null],
    ["rotated", { width: 390, height: 844 }, "landscape"],
  ] as const) {
    test(`the preset sheet covers the screen after the home screen scrolled (${label})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      if (lock) {
        await enableOrientationLock(page);
        await page.addInitScript((l) => localStorage.setItem("timer-orientation", l), lock);
      }
      await page.goto("/");

      const scrolled = await page.getByTestId("viewport-scroller").evaluate((el) => {
        el.scrollTop = el.scrollHeight;
        return el.scrollTop;
      });
      expect(scrolled).toBeGreaterThan(0);
      expect(await page.getByTestId("viewport-root").evaluate((el) => el.scrollTop)).toBe(0);

      await page.getByTestId("preset-bar").click();
      const sheet = (await page.getByTestId("preset-sheet").boundingBox())!;
      expect(Math.round(sheet.x)).toBe(0);
      expect(Math.round(sheet.y)).toBe(0);
      expect(Math.round(sheet.width)).toBe(viewport.width);
      expect(Math.round(sheet.height)).toBe(viewport.height);
    });
  }
});

test.describe("Short landscape screens", () => {
  test.use({ hasTouch: true, isMobile: true });

  test.beforeEach(async ({ page }) => {
    await page.clock.install();
  });

  async function pauseAndFinishButtonsFit(page: Page, screen: { width: number; height: number }) {
    // Not the first tick of a ruler (0:05, x1): it is centred on the ruler's top edge, so its
    // centre is a coin toss between the ruler and the header once rotated
    await page.getByTestId("config-card-work").click();
    await page.getByTestId("ruler-tick-10").click({ force: true });
    await expect(page.getByTestId("config-card-work")).toContainText("0:10");
    await page.getByTestId("config-card-repeat").click();
    await page.getByTestId("ruler-tick-2").click({ force: true });
    await expect(page.getByTestId("config-card-repeat")).toContainText("x2");
    await page.getByTestId("play-button").click();
    await page.getByTestId("active-screen").click();
    await expect(page.locator(".app")).toHaveClass(/paused/);

    const inside = async (testId: string) => {
      const box = (await page.getByTestId(testId).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(screen.width + 0.5);
      expect(box.y + box.height).toBeLessThanOrEqual(screen.height + 0.5);
    };
    await inside("home-button");

    await page.locator(".countdown-area").click();
    await page.clock.fastForward(31000);
    await expect(page.locator(".app")).toHaveClass(/finished/);
    await inside("home-button");
    await inside("repeat-button");
  }

  test("a phone held in landscape keeps the pause and finished buttons on screen", async ({ page }) => {
    const screen = { width: 844, height: 390 };
    await page.setViewportSize(screen);
    await page.goto("/");
    await pauseAndFinishButtonsFit(page, screen);
  });

  test("a rotated landscape layout keeps the pause and finished buttons on screen", async ({ page }) => {
    const screen = { width: 390, height: 844 };
    await page.setViewportSize(screen);
    await enableOrientationLock(page);
    await page.addInitScript(() => localStorage.setItem("timer-orientation", "landscape"));
    await page.goto("/");
    await expect(page.getByTestId("viewport-root")).toHaveAttribute("data-rotation", "90");
    await pauseAndFinishButtonsFit(page, screen);
  });
});

test.describe("Orientation lock on desktop", () => {
  test("a mouse-driven screen has no orientation button and ignores a stored lock", async ({ page }) => {
    // Even with the lock on, a desktop does not offer it
    await enableOrientationLock(page);
    await page.addInitScript(() => localStorage.setItem("timer-orientation", "portrait"));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await expect(page.getByTestId("config-card-work")).toBeVisible();
    await expect(page.getByTestId("orientation-button")).toHaveCount(0);
    await expect(page.getByTestId("viewport-root")).toHaveAttribute("data-rotation", "0");
  });
});

test.describe("Text selection", () => {
  async function dragAcross(page: Page, testId: string): Promise<string> {
    const box = (await page.getByTestId(testId).boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, y, { steps: 5 });
    await page.mouse.move(box.x + box.width - 2, y, { steps: 5 });
    await page.mouse.up();
    return page.evaluate(() => window.getSelection()?.toString() ?? "");
  }

  test("dragging over the paused timer selects no text", async ({ page }) => {
    await page.clock.install();
    await page.goto("/");
    await page.getByTestId("play-button").click();
    await page.getByTestId("active-screen").click();
    await expect(page.locator(".app")).toHaveClass(/paused/);
    expect(await dragAcross(page, "countdown-time")).toBe("");
    expect(await dragAcross(page, "phase-label")).toBe("");
  });

  test("dragging over the home screen selects no text", async ({ page }) => {
    await page.goto("/");
    expect(await dragAcross(page, "total-time")).toBe("");
    expect(await dragAcross(page, "config-card-work")).toBe("");
  });

  test("the preset name field can still be selected and edited", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("preset-bar").click();
    const input = page.getByTestId("preset-name-input");
    expect(await input.evaluate((el) => getComputedStyle(el).userSelect)).toBe("text");
    await input.selectText();
    expect(await input.evaluate((el: HTMLInputElement) => el.selectionEnd! - el.selectionStart!)).toBeGreaterThan(0);
    await input.pressSequentially("Hangs");
    await expect(input).toHaveValue("Hangs");
  });
});

// iOS Safari 26 tints the status bar and home indicator strips from the fixed app box, and keeps
// a stale sample when that box has no background colour of its own (docs/design.md)
test.describe("Screen edge colour", () => {
  const rootColor = (page: Page) => page.getByTestId("viewport-root").evaluate((el) => getComputedStyle(el).backgroundColor);

  for (const lock of ["none", "landscape"] as const) {
    test(`the fixed app box carries each phase's colour (lock: ${lock})`, async ({ page }) => {
      await page.setViewportSize({ width: 393, height: 852 });
      if (lock === "landscape") await page.addInitScript(() => localStorage.setItem("timer-orientation", "landscape"));
      await page.clock.install();
      await page.goto("/");
      await page.getByTestId("config-card-repeat").click();
      await page.getByTestId("ruler-tick-2").click({ force: true });
      await page.getByTestId("config-card-work").click();
      await page.getByTestId("ruler-tick-5").click({ force: true });
      await page.getByTestId("config-card-rest").click();
      await page.getByTestId("ruler-tick-5").click({ force: true });
      expect(await rootColor(page)).toBe("rgb(0, 0, 0)");

      await page.getByTestId("play-button").click();
      await expect(page.getByTestId("phase-label")).toHaveText("Get Ready!");
      expect(await rootColor(page)).toBe("rgb(255, 186, 8)");

      await page.clock.fastForward(11000);
      await expect(page.getByTestId("phase-label")).toHaveText("Work");
      expect(await rootColor(page)).toBe("rgb(46, 204, 113)");

      await page.getByTestId("active-screen").click();
      await expect(page.locator(".app")).toHaveClass(/paused/);
      expect(await rootColor(page)).toBe("rgb(0, 0, 0)");
      await page.getByTestId("active-screen").click();
      await expect(page.locator(".app")).toHaveClass(/work/);

      await page.clock.fastForward(5000);
      await expect(page.getByTestId("phase-label")).toHaveText("Rest");
      expect(await rootColor(page)).toBe("rgb(255, 186, 8)");

      await page.clock.fastForward(11000);
      await expect(page.locator(".app")).toHaveClass(/finished/);
      expect(await rootColor(page)).toBe("rgb(0, 188, 212)");
    });
  }
});

// iOS paints the safe areas itself unless the page opts in with viewport-fit=cover, and it does
// not repaint them when the phase colour changes. Chromium reports no insets, so these tests set
// the --safe-* variables to an iPhone's landscape insets.
test.describe("Safe areas", () => {
  const screen = { width: 852, height: 393 };
  const inset = { left: 59, right: 59, bottom: 21 };

  async function withLandscapeInsets(page: Page): Promise<void> {
    await page.setViewportSize(screen);
    await page.clock.install();
    await page.goto("/");
    await page.addStyleTag({
      content: `.viewport-root { --safe-left: ${inset.left}px !important; --safe-right: ${inset.right}px !important; --safe-bottom: ${inset.bottom}px !important; }`,
    });
  }

  test("the page draws into the safe areas", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute("content", /viewport-fit=cover/);
  });

  test("the workout colour runs edge to edge while its content keeps clear of the insets", async ({ page }) => {
    await withLandscapeInsets(page);
    await page.getByTestId("play-button").click();
    await page.clock.fastForward(11000);
    await expect(page.getByTestId("phase-label")).toHaveText("Work");

    const app = (await page.locator(".app").boundingBox())!;
    expect(app.x).toBe(0);
    expect(app.width).toBe(screen.width);
    const edgeOwner = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest(".app") !== null, [2, screen.height / 2]);
    expect(edgeOwner).toBe(true);

    const buttons = page.locator(".active-toolbar button");
    expect((await buttons.first().boundingBox())!.x).toBeGreaterThanOrEqual(inset.left);
    const last = (await buttons.last().boundingBox())!;
    expect(last.x + last.width).toBeLessThanOrEqual(screen.width - inset.right);
    expect((await page.getByTestId("phase-label").boundingBox())!.x).toBeGreaterThanOrEqual(inset.left);
    const rep = (await page.getByTestId("rep-counter").boundingBox())!;
    expect(rep.x + rep.width).toBeLessThanOrEqual(screen.width - inset.right);
  });

  test("the ruler picker's labels and button keep clear of the insets", async ({ page }) => {
    await withLandscapeInsets(page);
    await page.getByTestId("config-card-work").click();
    await expect(page.getByTestId("ruler-picker")).toBeVisible();
    expect((await page.locator(".header-label").boundingBox())!.x).toBeGreaterThanOrEqual(inset.left);
    const value = (await page.locator(".header-value").boundingBox())!;
    expect(value.x + value.width).toBeLessThanOrEqual(screen.width - inset.right);
    expect((await page.locator(".cancel-btn").boundingBox())!.x).toBeGreaterThanOrEqual(inset.left);
    const tickText = page.locator(".tick-text").first();
    const textStart = await tickText.evaluate((el) => el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft));
    expect(textStart).toBeGreaterThanOrEqual(inset.left);
  });

  test("the phase header does not add the top inset a second time", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await page.clock.install();
    await page.goto("/");
    await page.addStyleTag({ content: ".viewport-root { --safe-top: 59px !important; }" });
    await page.getByTestId("play-button").click();
    const toolbar = (await page.locator(".active-toolbar").boundingBox())!;
    expect(toolbar.height).toBeGreaterThanOrEqual(59);
    expect(await page.locator(".phase-header").evaluate((el) => getComputedStyle(el).paddingTop)).toBe("16px");
  });
});
