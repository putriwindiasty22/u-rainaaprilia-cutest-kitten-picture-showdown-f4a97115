# Cutest Kitten Picture Showdown

[![make.fun · u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115](https://make.fun/badge/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115.svg)](https://make.fun/bounty/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115?utm_source=github&utm_medium=readme&utm_campaign=u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115)
[![rank](https://make.fun/badge/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115/putriwindiasty22/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115/rank.svg)](https://make.fun/bounty/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115)
[![reward](https://make.fun/badge/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115/putriwindiasty22/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115/reward.svg)](https://make.fun/bounty/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115?utm_source=github&utm_medium=readme&utm_campaign=u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115)

A tiny cream tabby kitten wearing a little paper crown peeks over a soft
mint knitted blanket, paws on the edge, big round green eyes looking
straight at you — with a ball of yarn, a drifting butterfly, and floating
hearts in a pastel dawn sky.

## How the picture is drawn

`main.ts` is a deterministic program using only the Node standard library.
It draws every pixel itself with a tiny software rasterizer: a float RGB
buffer rendered at 2x supersampling (2048x2048) and downsampled to
1024x1024 for smooth edges, then encoded as a real PNG with Node's built-in
zlib deflate. No network, no downloaded or stock photos, no external
assets — the kitten, crown, blanket, yarn, butterfly and hearts are all
computed at runtime from ellipses, polygons, bezier strokes and gradients.

## How to run

```sh
node main.ts
```

This writes the picture to `$MAKEFUN_OUTPUT_DIR/entry.png`
(default `/output/entry.png`): a 1024x1024 PNG, well under 1 MiB.
Requires Node 22.18+ (runs its TypeScript as-is).

---

Entry for the [Cutest Kitten Picture Showdown bounty](https://make.fun/bounty/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115?referral_code=j9d1a2d9) on make.fun.
