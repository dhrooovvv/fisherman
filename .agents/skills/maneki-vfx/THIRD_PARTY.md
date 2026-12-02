# Third-party material and media

Everything in this repository is under the MIT license in [LICENSE](LICENSE), except the files listed here and in
[TRADEMARKS.md](TRADEMARKS.md).

## Fonts

The landing page ships three fonts in `docs/site/fonts/`, under the SIL Open Font License 1.1. Each license is
beside the fonts:

- Geist and Geist Mono, by Vercel in collaboration with basement.studio: `OFL-Geist.txt`.
- Jersey 10, by The Soft Type Project Authors: `OFL-Jersey10.txt`.

## Models

- `tests/fixtures/follow/motions/rogue_slice_diagonal.motion.json` is motion baked from the Rogue in KayKit's
  Character Pack: Adventurers, by Kay Lousberg, CC0 1.0. The model itself is not in this repository.
- The stage in the README's clips and the landing page's clips includes rock models from
  [Poly Haven](https://polyhaven.com), CC0 1.0.

## Demo media

The game screenshot and the fighter character shown in the README and on the landing page are from Pluh Inc.'s own
games. They are not covered by the MIT license. The screenshot is `docs/media/match-game.jpg`; the fighter appears
in `docs/media/follow-*.webp` and in the landing page's `follow-fists`, `kick` and `aura` clips in
`docs/site/deck/`.

## Made in this repository

The textures in `addons/maneki_vfx/styles/kit/` and `addons/maneki_vfx/textures/flipbooks/` are drawn by
`addons/maneki_vfx/tools/make_kit.gd` and `addons/maneki_vfx/tools/make_flipbooks.gd`. The test fixtures' model,
textures and clip are made by scripts in `tests/fixtures/` and by this addon. All of them are under the MIT
license, like the code.
