# TinyBOS

TinyBOS is an interactive orthographic miniature of Boston Logan and its harbor. The scene and eight demo aircraft run from bundled data.

## Run

Use Node.js 24.22.3 and pnpm 11.25.0. The repository pins both tools for local builds, CI and Cloudflare Pages.

```sh
pnpm install --frozen-lockfile
pnpm dev --port 3000 --strictPort
```

Drag to pan, scroll or pinch to zoom toward the pointer, and use Orbit to turn the model. Right drag also orbits on desktop. The compass switches to north up and the framing icon restores the harbor view. When the map has keyboard focus, use the arrows, +, −, N and Home. Select a plane on the map or with the aircraft chooser. Follow smoothly centers it until you move the map or stop following. Narrow screens start with a lower pixel ratio, lighter peripheral detail and baked shadows. Set `/?quality=low` or `/?quality=standard` to override the initial quality tier. Reduced motion freezes the demonstration at a repeatable time and makes camera commands immediate.

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm preview --port 3000 --strictPort
```

Browser checks use Playwright Chromium. Install its browser with `pnpm exec playwright install chromium` or point `CHROMIUM_PATH` at a compatible installation. Run `pnpm build && pnpm test:browser` to smoke test the production build. With a server running, use `TINYBOS_URL=http://localhost:3000/ pnpm capture` or `pnpm profile` with the same URL to reproduce the visual review or software rendering measurements. See [Deployment](DEPLOYMENT.md) for Cloudflare Pages and tinybos.com.

## Scene boundaries

- `packages/geo/enu.ts` implements WGS84 geodetic to Earth-Centered Earth-Fixed and then a local East-North-Up rotation at the FAA airport reference point. Three.js uses **x = east, y = up, z = south**. The map projects each source point through the same frame as the demo provider. The scene flattens the tangent plane for visual surfaces, uses separate stylized model heights, and compresses the synthetic airborne altitude for display.
- `apps/web/src/geo/airport.ts` describes an airport's source geometry, framing, and named places. The camera, model renderer and provider consume this interface.
- `packages/contracts` defines the aircraft provider boundary. `apps/web/src/providers/demo.ts` samples deterministic runway and taxiway paths by elapsed time. `world` holds camera and simulation rules, `render` updates Three.js objects and `ui` and `main.tsx` own the user controls.
- The static build compiles and compresses both scene quality tiers from the checked-in extracts. The application loads one tier, decodes it and renders it with the existing scene and demo provider.
- [Geographic provenance and QA](assets/README.md) records the pinned source files, review results and current limits. [M1.5 verification](screenshots/m15/README.md) compares the current miniature to M1.
