# Timer

A workout interval timer web app with configurable work/rest durations, rep counts, and presets you save on the device. Features audio cues (bells, chimes, countdown dings, fanfare), color-coded phases, keyboard shortcuts, and wake lock support.

Built with SvelteKit as a static site, designed for touch interfaces and optimized for mobile/iOS.

## Setup

Requires Node.js 22+.

```sh
npm install
```

## Development

```sh
npm run dev
```

## Build

Produces static output in `build/`.

```sh
npm run build
```

## Lint

```sh
npm run lint
```

## Tests

```sh
# Unit tests
npm run test:unit

# E2E tests (Playwright)
npm run test:e2e

# All tests
npm test
```

`tests/hardening.test.ts` checks that the page makes no request outside its own origin and runs under its Content-Security-Policy. By default it runs against `vite preview` and adds the header from `nginx.conf` itself. To run it against the built image and real nginx:

```sh
docker build -t gym-timer .
docker run -d --rm --name timer-check -p 8099:80 gym-timer
TIMER_IMAGE_URL=http://localhost:8099 npx playwright test tests/hardening.test.ts
docker stop timer-check
```

E2e tests import `test` and `expect` from `tests/fixtures.ts`, whose `page.goto` and `page.reload` wait until the prerendered page has hydrated. Clicking earlier is silently lost, which is what made the suite flaky (#17).

## Documentation

- [Timer engine](docs/timer-engine.md): phases, the wall-clock timeline, pause/resume and skipping
- [Audio](docs/audio.md): sound cues, volume and iOS audio-session handling
- [Design](docs/design.md): layout, colours, safe areas, text selection, gestures, the preset bar and sheet, and keyboard shortcuts
- [Presets](docs/presets.md): on-device preset storage, cycling, editing and test seeding
- [Slider scales](docs/slider-scales.md): the value steps used by the Work, Rest and Repeat pickers
- [Wake lock](docs/wake-lock.md): keeping the screen on during a workout
- [Orientation lock](docs/orientation.md): holding portrait or landscape on phones that cannot lock the screen (switched off; the phone turns the app itself)

## Presets

Workout presets (name, work, rest, reps) are created in the app and stored on the device in `localStorage`, so each browser or home-screen install keeps its own list. The app ships with none. See [docs/presets.md](docs/presets.md).

## Security headers

The page loads nothing from other sites: Bebas Neue is served from `static/fonts/` (SIL Open Font License, `static/fonts/OFL.txt`). Its Content-Security-Policy comes in two parts, and a browser applies both:

- `svelte.config.js` (`kit.csp`, hash mode) writes a `<meta>` policy into each page at build time, holding the hash of SvelteKit's inline bootstrap script. Any other inline script is refused.
- `nginx.conf` sends the rest as a header: everything from the app's own origin (plus `data:` images and audio: Start plays a silent `data:` WAV to unlock audio on iOS), no plugins, no framing (`frame-ancestors 'none'`, which a `<meta>` policy cannot carry). Its `script-src` allows inline script, so only the page's hash decides which inline script runs.
The one exception is Cloudflare Web Analytics: Cloudflare's edge injects its beacon script from `https://static.cloudflareinsights.com` into the page, so both policies' `script-src` admit that origin. The beacon reports to this origin's `/cdn-cgi/rum`, which `default-src 'self'` covers.

nginx shows no version (`server_tokens off`), and the base image's `/50x.html` answers 404.

## Public demo

The production deployment is public: anyone can use it without signing in. It has no accounts or server-side data; presets and volume stay in the visitor's own browser.

## Deployment

The app is packaged as a Docker image (nginx serving the static build) and published to GHCR on every push to `main`.

### Pull the image

```sh
docker pull ghcr.io/johnmathews/gym-timer:latest
```

Or pin to a specific version:

```sh
docker pull ghcr.io/johnmathews/gym-timer:1.0.0
```

### Run with Docker

```sh
docker run -d -p 8080:80 ghcr.io/johnmathews/gym-timer:latest
```

The app will be available at `http://localhost:8080`.

### Run with Docker Compose

```yaml
# docker-compose.yml
services:
  gym-timer:
    image: ghcr.io/johnmathews/gym-timer:latest
    ports:
      - "8080:80"
    restart: unless-stopped
```

```sh
docker compose up -d
```

### Build locally

```sh
docker build -t gym-timer .
docker run -d -p 8080:80 gym-timer
```

### Releasing a new version

Push a semver tag to trigger a versioned image build:

```sh
git tag v1.0.0
git push origin v1.0.0
```

This publishes the image tagged as `1.0.0`, `1.0`, `1`, and `latest`.
