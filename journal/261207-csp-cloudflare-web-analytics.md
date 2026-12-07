# CSP Admits Cloudflare Web Analytics

**Date:** 2026-12-07

## Summary

Cloudflare Web Analytics injects its beacon (`https://static.cloudflareinsights.com/beacon.min.js`) into the page at Cloudflare's edge. The CSP added on 2026-12-03 refused it, so the site recorded no analytics. Both halves of the policy now admit that origin in `script-src`.

## Decisions

- **Both policies change.** A script must pass the `nginx.conf` header and the `<meta>` policy SvelteKit writes (`svelte.config.js`, `kit.csp`), so the origin is added to `script-src` in each. Adding it to only one still blocks the beacon; the new test fails with the meta change reverted.
- **No `connect-src`.** The edge-injected beacon posts to the site's own `/cdn-cgi/rum`, which `default-src 'self'` already allows. Nothing else in the policy changed.

## Tests

`tests/hardening.test.ts`: a new test adds the beacon `<script>` to the page as the edge does (the beacon stubbed, so nothing leaves the machine) and checks that it runs with no CSP violation. The header test also asserts the origin is in `script-src`.
