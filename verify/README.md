# Dungeon mapper verification

These scripts load the real engine and mapper plugin source in an isolated VM
(same concatenation order as `build.mjs`) and drive the game through the actual
`mapper.sceneGame.update` input path. Canvas rasterization, fonts, and audio are
stubbed; tilemaps, ECS, input, scenes, and every mapper system are the shipped
code.

Run from the repository root:

```bash
node verify/run-acceptance.mjs   # acceptance scenarios; exits non-zero on failure
node verify/stress.mjs           # long continuous-operation soak
npm test                          # includes tests/mapper-state-consistency.test.js
```

`run-acceptance.mjs` covers:

1. **Normal completion path** - pushing a crate onto a plate opens its gate in
   the same frame; a bomb removes a wooden door, a crate, and a breakable wall
   tile in one frame; a portal lands the player on the destination entrance;
   a same-map portal does not drag the player back.
2. **200 round trips in and out of one level** - prints entity and timer-task
   counts every 50 rounds. Round 200 must match round 1 exactly, and counts
   must not drift between any two consecutive rounds. The round-200 transition
   time must stay within 1.5x of round 1.
3. **1000 push/plate settlements** - each single plate settlement must finish
   under 5ms; the script prints the worst observed time.
4. **Shared-cell pushes** - several pushables in one cell move in fixed order
   without overlapping.
5. **Plate release/re-trigger** - leaving and re-entering a plate releases and
   fires the gate in the same frame.
6. **Reload persistence** - pushed crates, destroyed props, collected items,
   and plate-driven gates all survive a level reload unchanged.

`stress.mjs` interleaves 1000 plate settlements, 400 portal round trips, and 50
blast-and-reload cycles while asserting no entity/timer growth, correct landing
cells, and bounded per-transition timing.

The fixture maps live in `dungeon-map.mjs`; the loader is `harness.mjs`.
