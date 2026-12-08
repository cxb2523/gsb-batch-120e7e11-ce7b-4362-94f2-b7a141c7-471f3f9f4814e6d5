# TerraCraft 10-round probe report (parent)

- seed: `20261209`
- rounds: 10
- verdict: **PASS**

## Per-worker-process metrics

| Round | Blocks | Visible | Drawn | RSS sampled peak (KB) | Process peak (KB) | Saved blocks | OK |
|---:|---:|---:|---:|---:|---:|---:|:---:|
| 1 | 35972 | 565 | 209 | 245404 | 255812 | 35972 | yes |
| 2 | 35972 | 565 | 209 | 246804 | 259048 | 35972 | yes |
| 3 | 35972 | 565 | 209 | 268860 | 281116 | 35972 | yes |
| 4 | 35972 | 565 | 209 | 268640 | 280216 | 35972 | yes |
| 5 | 35972 | 565 | 209 | 258772 | 258780 | 35972 | yes |
| 6 | 35972 | 565 | 209 | 247224 | 258888 | 35972 | yes |
| 7 | 35972 | 565 | 209 | 246220 | 257880 | 35972 | yes |
| 8 | 35972 | 565 | 209 | 246792 | 258452 | 35972 | yes |
| 9 | 35972 | 565 | 209 | 258328 | 258336 | 35972 | yes |
| 10 | 35972 | 565 | 209 | 269952 | 280332 | 35972 | yes |

## Gates

- [x] **worker-all-ok** — every worker scenario self-check passed
- [x] **A5-block-count-stable** — distinct block totals: [35972]
- [x] **A5-visible-count-stable** — distinct visible counts: [565]
- [x] **A3-child-peak-growth<=30pct** — sampled peaks KB=[245404, 246804, 268860, 268640, 258772, 247224, 246220, 246792, 258328, 269952] ratio=1.100
- [x] **A3-process-peak-growth<=30pct** — lifetime peaks KB=[255812, 259048, 281116, 280216, 258780, 258888, 257880, 258452, 258336, 280332] ratio=1.099
