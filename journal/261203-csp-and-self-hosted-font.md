# Content-Security-Policy and a Self-Hosted Font

**Date:** 2026-12-03

## Summary

The timer is a public demo on the home server, so the page now loads nothing from other sites and runs under a Content-Security-Policy. Bebas Neue is served from `static/fonts/` instead of Google Fonts. nginx no longer shows its version, and the base image's `/50x.html` answers 404. Part of the home-server public-demos run (`manual-20261202T200250Z`, unit W14).

## Decisions

- **Two-part CSP.** SvelteKit's inline bootstrap script names the build's hashed chunks, so its hash changes with every build and cannot be fixed in `nginx.conf`. `kit.csp` in hash mode writes a `<meta>` policy with the hash into each prerendered page. `nginx.conf` sends the rest as a header, including `frame-ancestors 'none'`, which a `<meta>` policy cannot carry. A browser applies both, so the header's `script-src` keeps `'unsafe-inline'`: a header without it would block the bootstrap whatever the page's hash says.
- **`media-src 'self' data:`.** Start plays a silent `data:` WAV through an `<audio>` element to unlock iOS audio (`resumeAudioContext` in `src/lib/timer.ts`). Without `data:` the policy refused it and the code's `.catch` swallowed the refusal; the first gate review caught it, and a test now presses Start under the policy.
- **Inline styles stay allowed.** Svelte sets `style` attributes, and `src/app.html` has one.
- **Headers at server level.** Cache-Control moved into a `map`, so every header is set once in the `server` block. Before, each `location` repeated them, because nginx drops inherited `add_header` lines in a location that declares its own. `X-Frame-Options` is now `DENY`, matching the CSP; the Expires header from `expires` is gone, and Cache-Control carries the same lifetimes.
- **The font's two subsets** (latin, latin-ext) are Google Fonts' v16 files with their unicode ranges; the latin one is preloaded.

## Tests

`tests/hardening.test.ts`: no request leaves the origin; the font loads from the app; the page's `<meta>` policy holds a `sha256-` hash and no `'unsafe-inline'`; the page hydrates and works under the header with no violation or console error; pressing Start (the audio unlock) raises no violation; an inline script injected into the page does not run; the header carries `frame-ancestors`. They run against `vite preview` in CI, and against the built image with `TIMER_IMAGE_URL` (readme, "Tests"), which also checks that error pages name no version. Without `kit.csp` the hash and the injected-script tests fail.
