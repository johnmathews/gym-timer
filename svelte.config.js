import adapter from "@sveltejs/adapter-static";

/** @type {import('@sveltejs/kit').Config} */
const config = {
  kit: {
    adapter: adapter(),
    // SvelteKit writes this into each prerendered page as a <meta http-equiv> CSP, with the
    // hash of the inline bootstrap script, which changes with every build. nginx.conf sends
    // the rest of the policy as a header (frame-ancestors cannot go in a meta tag); a browser
    // applies both, so inline script runs only if it matches this hash.
    csp: {
      mode: "hash",
      directives: {
        // Cloudflare Web Analytics: the edge injects its beacon script from this origin.
        "script-src": ["self", "https://static.cloudflareinsights.com"],
      },
    },
  },
  onwarn(warning, handler) {
    if (warning.code === "a11y_click_events_have_key_events") return;
    handler(warning);
  },
};

export default config;
