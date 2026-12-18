# namerek-business-card

An interactive business-card site built as a small dieselpunk elevator scene:
you ride a lift between floors (Home / Services / Projects / Contacts)
through a WebGL shaft, cage and corridor set.

## Stack

- React 19 + Vite
- react-three-fiber / three.js for the scene
- Vitest + Testing Library for tests
- oxlint for linting

## Getting started

```bash
npm ci            # install exactly what the lockfile pins
npm run dev       # start the dev server
npm run build      # production build
npm run preview    # serve the production build locally
npm test           # run the test suite
npm run lint        # lint
npm run og          # rebuild the link preview, public/og-image.jpg
```

## Project layout

- `src/scene/` — the shaft, cage, doors, lighting and lamps that make up the 3D scene
- `src/lift/` — ride/floor state and the animation ticker driving the shaft
- `src/decks/` — the content shown on each floor
- `src/ui/`, `src/theme/` — shared UI pieces and the dieselpunk styling system

## Deployment

The site is static — the only code that runs on a server is the small
[statistics proxy](#visitor-statistics) in `functions/` — so it is published to
[Cloudflare Pages](https://pages.cloudflare.com/) from
`.github/workflows/ci.yml`. Every push to `main` and every pull request is
linted, tested and built, but not deployed. A release is a version tag:

```sh
git tag v1.2.0
git push origin v1.2.0
```

The tag runs the same checks, and only a build that survives them is deployed,
as the production deployment of `main`.

Caching and security headers live in `public/_headers`, which Cloudflare reads
and does not serve.

### One-time setup

1. Create a Pages project named `namerek-business-card` in the Cloudflare
   dashboard, using **Direct Upload** rather than the Git integration — the
   workflow here is what uploads, and connecting Git as well would publish the
   same commit twice.
2. Create an API token with the **Cloudflare Pages: Edit** permission.
3. Add two repository secrets under *Settings → Secrets and variables →
   Actions*: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

## Visitor statistics

[Umami](https://umami.is/docs) counts visitors, their devices, referrers and
countries, and the floors they reach. It is a stack of its own on a private
server, shared with other sites; its panel opens only inside the tailnet, at
`http://<server>.<tailnet>.ts.net:3000`.

The page loads `/stats/script.js` without waiting for it and sends visits to
`/stats/api/send`, both on the site's own address. A Cloudflare Pages Function,
`functions/stats/[[path]].js`, passes them on to Umami. `wrangler pages deploy`
picks the folder up by itself. When Umami is down, `/stats/` answers within
three seconds, with the last cached tracker if there is one.

Umami sets no cookies: it tells visitors apart by a hash of the address, the
browser and a salt that changes over time, so the site needs no cookie banner.

A floor counts as a page of its own once the visitor has stayed on it for a
second: `/` is the ground floor, then `/#leistungen`, `/#projekte` and
`/#kontakt`. It is the same in the scene and on the flat card.

### Setup

1. In the panel, open **Settings → Websites**, add the site with its public host
   as the domain and copy its **Website ID**.
2. In the Pages project, open **Settings → Variables and Secrets** and set two
   variables for production:
   - `UMAMI_URL` — the public address of the Umami server. Only `/script.js` and
     `/api/send` have to be reachable there.
   - `UMAMI_WEBSITE_ID` — the ID from step 1.
3. Release a version: a deployment keeps the variables it was published with.

Until `UMAMI_WEBSITE_ID` is set, nothing is counted and `/stats/` returns 404.
Neither value belongs in this repository, which is public.

### Your own visits

Umami skips a browser whose `localStorage` holds `umami.disabled` for the site's
address. Set it once in each browser you use.

- On a computer, open the site, then the browser's developer console, and run
  `localStorage.setItem('umami.disabled', '1')`.
- On a phone, bookmark any page and change the bookmark's address to
  `javascript:localStorage.setItem('umami.disabled','1');alert('Visits from this browser are not counted')`.
  Open the site and choose the bookmark; in Chrome, type the bookmark's name in
  the address bar and pick it from the suggestions.

`localStorage.removeItem('umami.disabled')` counts the browser again. Clearing
the site's data in the browser does the same.

## License

All rights reserved — see [LICENSE](LICENSE).
