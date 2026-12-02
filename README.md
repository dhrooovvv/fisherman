# Slackwater — browser / Devvit build

A quiet top-down fishing lagoon in Three.js. You start on a wooden raft, grow your fleet, cast where the weed is thick, wait for the float to dip, then reel the fish home. Everything ships locally: no CDN, no backend and no runtime downloads.

## local

    npm ci
    npm run dev

Production preview:

    npm run build
    npm run preview

## controls

- Click or tap the water to row there; arrow keys also row.
- Double-click or double-tap, or press space, to cast toward the pointer.
- When the float dips, click or press space to hook the fish.
- Hold to reel and release to ease the tension. Hold too long and the line snaps.

The light drifts from noon to golden hour over about 2½ minutes. The Lantern Carp only bites in golden light.

## what's in the scene

- **Rowboat and fisherman** (`src/visual/boat.ts`): a parametric hull with a painted exterior, planked interior, gunwale rail, thwarts, floorboards, lantern, buoy, rope coil and basket. The fisherman wears a straw hat, a striped shirt and overalls. He rows with two oars, turns toward the line, bends the rod under load, and holds the catch up when he lands it. A white foam collar sits at the waterline.
- **Lagoon** (`src/visual/lagoon.ts`): a painterly floor made of domain-warped, posterised brush tones with caustics. It also has instanced rocks, lettuce clumps, seagrass, tube sponges, urchins, starfish, coral, and lily pads with lotus that bob on the swell.
- **Red seaweed** (`src/visual/red-seaweed.ts`): the supplied lite model retains the full version's frond silhouette at 6,256 triangles / 122 kB (versus 20,768 / 379 kB). Loose clumps form rock-adjacent beds, rooted to the seabed and rendered as one instanced mesh. Shared current deformation in the color and depth passes keeps sway and shadows aligned; the existing caustics, refraction and underwater absorption provide the lighting. Only the lite asset ships.
- **Sea-fan coral** (`src/visual/red-seaweed.ts`): the supplied lite fan model forms small rock-adjacent accents, sharing the instanced reef loader, caustics and matching sway/shadow shaders. Its movement is much quieter than the seaweed.
- **Otter** (`src/visual/otter.ts`): the supplied GLB replaces the procedural animal, preserving its belly-up pose. Seven meshes share one material; the exported limb/tail pivots and an eye-only morph animate breathing, paws, tail and irregular blinks. A mostly resting companion occasionally paddles alongside, avoids all five vessel footprints, and uses localized low-strength ripples plus cast/contact shadows. The existing water renderer is retained.
- **Water** (`src/visual/water.ts`): a refraction pass of everything underwater, with depth-based teal absorption. The surface adds crisp thresholded sun glints, twinkling star sparkles, and thin white ripple rings for wakes, oar dips, the float, the otter and catches.
- **Ambient ecosystem** (`src/visual/schooling.ts`, `ambient-population.ts`): 170 decorative fish in 58 independent groups across the map. Koi (3–5), yellow tangs (3–6), anthias (4–8), parrotfish (1–2), perch (2–4), bream (2–3), puffers (solo), plus retained small turquoise groups. Two additional mixed groups (5–8) only form occasionally. Each group chooses separate habitat-relative destinations, speeds and depths; 30 Hz spatially indexed separation/alignment/cohesion supports excursions, hiding, hovering, banking and smooth speed-dependent tail strokes. Static clearance comes from rendered reef asset bounds; local hull/cast disturbances never make schools follow the player. Fish sizes vary ±16%. Models, catchable fish rules, progression, lighting and the water shader are retained. Manta, whale shark and otter remain independent.
- **Fish rendering** (`src/visual/creatures.ts`): one instanced draw per model, with visible-instance compaction and stable per-fish animation phases in color and depth passes. Parrotfish scales retain their embedded texture. The optimized yellow tang's native -x orientation is corrected to the common +x heading.
- **Giant clams** (`src/visual/giant-clams.ts`): six solitary, seabed-rooted clams at least 11 m apart, with slow partial closures, caustics and aligned shadows. One instanced mesh handles the entire population.
- **Asset preparation** (`scripts/prepare-reef-models.mjs`): regenerates the four `*_game.glb` assets from the supplied lite files using offline mesh optimization. Original models and the embedded painted scale image are retained; no simplifier or WASM runs in the browser.
- **Rules** (`src/game/fishing.ts`): pure and deterministic, with a fixed 60 Hz step. They cover rowing, casting, bites, reeling tension, the four species and the day clock.

## Reddit

`devvit.json` uses a static post entrypoint. Before uploading, the app name `slackwater-fish` must belong to the signed-in Reddit developer.

    npm run reddit:playtest -- r/YOUR_TEST_SUBREDDIT

## validation

`npm run check` runs strict TypeScript plus the node tests: rules, the fixed-clock runtime at 30–144 Hz, and the wave field. Shaders are precompiled with `compileAsync` before the start button enables.

Dev-only helpers: `?demo` plays itself, `?golden` starts in golden light, and `?play` skips the title. With the dev server running, `window.__tick(n)` steps the real loop `n` frames.

## boat progression

The five vessels unlock at cumulative catches: wooden raft (0), rowboat (5), wooden sailboat (15), cabin fishing boat (30), and fishing trawler (50). Upgrades happen automatically when a catch reaches a threshold; fish are never spent. Upgrades preserve active gameplay and ease the camera out for larger vessels. Progress and collection save locally under `slackwater.progression`; reloading restores the vessel, catches and position with fishing idle.

For isolated admin testing, click the dev-only admin button or open `/?play&admin=true` (`?debug=true` also works). The temporary panel switches vessels, steps previous/next, simulates catches, starts a chosen species fight, changes the light, and resets only test progression. It never reads or writes the normal save and is omitted from production builds.

Rowing now uses pooled, visible paired water-contact crests and a restrained stern wake. In development, append `&legacyRipples=true` to compare the previous rowing effect. Water, reflections, environment, character design and the original rowboat are retained.

Fish now have distinct fights: perch are gentle, koi dart then recover, bream pull steadily, and lantern carp make long runs. Larger specimens need more work. The hint tells you when a fish is running or resting; release to ease tension.

`npm run reddit:check` checks types/tests, builds the self-contained client, validates the installed Devvit config schema, and verifies that admin controls are absent from production. It does not upload or publish. Run `npm run reddit:playtest -- r/YOUR_TEST_SUBREDDIT` for the actual Reddit webview/device check. Browser saves are local to the app origin; cross-device/cross-version progress requires a Reddit Redis backend, which is not part of this static build.
