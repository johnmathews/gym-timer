import { readFileSync } from "node:fs";
import { type Page } from "@playwright/test";
import { test, expect } from "./fixtures";

/**
 * The public page's hardening: no request leaves the app's own origin (the font is served
 * from the image), and the page runs under the CSP that `nginx.conf` sends plus the one
 * SvelteKit writes into the page with the bootstrap script's hash (`svelte.config.js`).
 *
 * By default these run against `vite preview`, which sends no headers of its own, so the
 * header is added here from `nginx.conf`. With `TIMER_IMAGE_URL` set (the built image, run
 * with `docker run -p 8099:80`), they run against real nginx and its own headers instead:
 * see the readme's "Tests" section.
 */

const imageUrl = process.env.TIMER_IMAGE_URL;
if (imageUrl) test.use({ baseURL: imageUrl });

function nginxCsp(): string {
  const conf = readFileSync(new URL("../nginx.conf", import.meta.url), "utf8");
  const found = conf.match(/add_header Content-Security-Policy "([^"]+)" always;/);
  if (!found) throw new Error("nginx.conf sends no Content-Security-Policy");
  return found[1];
}

test("makes no request outside its own origin", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const elsewhere: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol !== "data:" && url.origin !== origin) elsewhere.push(request.url());
  });
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  expect(elsewhere).toEqual([]);
});

test("loads Bebas Neue from the app", async ({ page }) => {
  await page.goto("/");
  const loaded = await page.evaluate(async () => {
    await document.fonts.load('1em "Bebas Neue"');
    return document.fonts.check('1em "Bebas Neue"');
  });
  expect(loaded).toBe(true);
  const response = await page.request.get("/fonts/bebas-neue-latin.woff2");
  expect(response.status()).toBe(200);
});

test("the page carries the bootstrap script's hash, not 'unsafe-inline'", async ({ page }) => {
  await page.goto("/");
  const meta = await page
    .locator('meta[http-equiv="content-security-policy"]')
    .getAttribute("content");
  expect(meta).toMatch(/script-src [^;]*'sha256-/);
  expect(meta).not.toContain("'unsafe-inline'");
});

/** Serve the page under nginx's CSP (added from nginx.conf on `vite preview`, nginx's own on the
 * image), and collect every CSP violation and console error from then on. */
async function underCsp(page: Page): Promise<() => Promise<string[]>> {
  const csp = nginxCsp();
  if (imageUrl) {
    const response = await page.request.get("/");
    expect(response.headers()["content-security-policy"]).toBe(csp);
  } else {
    await page.route("**/*", async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: { ...response.headers(), "content-security-policy": csp },
      });
    });
  }
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __violations: string[] }).__violations = seen;
    document.addEventListener("securitypolicyviolation", (e) =>
      seen.push(`${e.violatedDirective} ${e.blockedURI}`),
    );
  });
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return async () => [
    ...(await page.evaluate(() => (window as unknown as { __violations: string[] }).__violations)),
    ...errors,
  ];
}

test("runs under nginx's CSP with no violation or error", async ({ page }) => {
  const problems = await underCsp(page);
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  // Hydrated (the fixture waited for it) and interactive: a click opens the picker.
  await page.getByTestId("config-card-work").click();
  await expect(page.getByTestId("ruler-picker")).toBeVisible();
  expect(await problems()).toEqual([]);
});

test("starting a workout unlocks audio under the CSP", async ({ page }) => {
  // Start plays a silent data: WAV through an <audio> element to unlock iOS audio
  // (resumeAudioContext in src/lib/timer.ts); media-src must admit it.
  const problems = await underCsp(page);
  await page.goto("/");
  await page.getByTestId("play-button").click();
  await page.waitForTimeout(500);
  expect(await problems()).toEqual([]);
});

test("an inline script the build did not hash does not run", async ({ page }) => {
  const csp = nginxCsp();
  await page.route("**/*", async (route) => {
    const response = await route.fetch();
    const headers = { ...response.headers() };
    if (!imageUrl) headers["content-security-policy"] = csp;
    if (route.request().resourceType() !== "document") {
      await route.fulfill({ response, headers });
      return;
    }
    const body = (await response.text()).replace(
      "</head>",
      "<script>window.__tampered = true</script></head>",
    );
    await route.fulfill({ response, headers, body });
  });
  await page.goto("/");
  expect(await page.evaluate(() => "__tampered" in window)).toBe(false);
});

test("Cloudflare Web Analytics' beacon, injected at the edge, runs under both policies", async ({
  page,
}) => {
  // Cloudflare's edge adds <script defer src="https://static.cloudflareinsights.com/beacon.min.js">
  // to the page; it must pass the header's script-src and the page's own. The beacon is stubbed,
  // so no request leaves the machine. Playwright tries the route added last first.
  const beacon = "https://static.cloudflareinsights.com/beacon.min.js";
  const problems = await underCsp(page);
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    const response = await route.fetch();
    const headers = { ...response.headers() };
    if (!imageUrl) headers["content-security-policy"] = nginxCsp();
    const body = (await response.text()).replace(
      "</body>",
      `<script defer src="${beacon}"></script></body>`,
    );
    await route.fulfill({ response, headers, body });
  });
  await page.route(beacon, (route) =>
    route.fulfill({ contentType: "text/javascript", body: "window.__beacon = true;" }),
  );
  await page.goto("/");
  await expect.poll(() => page.evaluate(() => "__beacon" in window)).toBe(true);
  expect(await problems()).toEqual([]);
});

test("the header holds what a meta CSP cannot, and leaves inline script to the page's hash", () => {
  const directives = new Map(
    nginxCsp()
      .split(";")
      .map((d) => d.trim().split(/\s+/))
      .map(([name, ...values]) => [name, values] as const),
  );
  expect(directives.get("frame-ancestors")).toEqual(["'none'"]);
  expect(directives.get("media-src")).toEqual(["'self'", "data:"]);
  // A header script-src without 'unsafe-inline' would block the bootstrap whatever the page's
  // hash says, since a script must pass both policies.
  expect(directives.get("script-src")).toContain("'unsafe-inline'");
  expect(directives.get("script-src")).toContain("https://static.cloudflareinsights.com");
});

test("error pages name no server version", async ({ page }) => {
  test.skip(!imageUrl, "needs the built image (TIMER_IMAGE_URL)");
  const missing = await page.request.get("/_app/immutable/missing.js");
  expect(missing.status()).toBe(404);
  expect(await missing.text()).not.toMatch(/nginx\/\d/);
  expect(missing.headers()["server"] ?? "").not.toMatch(/\d/);
  expect((await page.request.get("/50x.html")).status()).toBe(404);
});
