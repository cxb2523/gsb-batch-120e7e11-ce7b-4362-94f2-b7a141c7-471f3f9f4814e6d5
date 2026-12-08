# TerraCraft 10-round probe report (all)

- seed: `20261209`
- rounds: 10
- verdict: **PASS**

## Per-round metrics (post save/reload settle)

| Round | Blocks | Visible sectors | Drawn lists | Loaded sectors | RSS peak (KB) | RSS end (KB) | Save/reload identical |
|---:|---:|---:|---:|---:|---:|---:|:---:|
| 1 | 35972 | 565 | 209 | 689 | 416456 | 379296 | yes |
| 2 | 35972 | 565 | 209 | 689 | 395000 | 384660 | yes |
| 3 | 35972 | 565 | 209 | 689 | 395132 | 384928 | yes |
| 4 | 35972 | 565 | 209 | 689 | 395344 | 385268 | yes |
| 5 | 35972 | 565 | 209 | 689 | 395232 | 386900 | yes |
| 6 | 35972 | 565 | 209 | 689 | 395324 | 387188 | yes |
| 7 | 35972 | 565 | 209 | 689 | 395076 | 386760 | yes |
| 8 | 35972 | 565 | 209 | 689 | 395060 | 389072 | yes |
| 9 | 35972 | 565 | 209 | 689 | 395372 | 389212 | yes |
| 10 | 35972 | 565 | 209 | 689 | 469816 | 369852 | yes |

Process lifetime peak RSS: **472176 KB**

## Gates

- [x] **A5-block-count-stable** — distinct block totals across rounds: [35972]
- [x] **A5-visible-count-stable** — distinct visible counts across rounds: [565]
- [x] **A4-save-reload-consistent** — every round snapshot matched after reload
- [x] **A3-memory-growth<=30pct** — round peaks KB=[416456, 395000, 395132, 395344, 395232, 395324, 395076, 395060, 395372, 469816]; round1=416456; max later=469816; ratio=1.128
- [x] **A3-end-rss-growth<=30pct** — round end RSS KB=[379296, 384660, 384928, 385268, 386900, 387188, 386760, 389072, 389212, 369852]; ratio=1.026
- [x] **A2-concurrency-dedup** — {"ok": true, "drained": true, "sectors": [[-1, 0, 0], [0, -1, 0], [0, 0, -1], [0, 0, 0], [0, 0, 1], [0, 1, 0], [1, 0, 0]], "pending_left": 0, "unique_sector_registration": true, "shown_keys_subset": true, "build_error": null, "queue_errors": [], "blocks": 1302}
- [x] **no-build-errors** — no sector mesh rebuild or queue operation raised
- [x] **A1-round-checks** — all per-round stream/dig/restore checks passed

## Concurrency / boundary check

```json
{
  "ok": true,
  "drained": true,
  "sectors": [
    [
      -1,
      0,
      0
    ],
    [
      0,
      -1,
      0
    ],
    [
      0,
      0,
      -1
    ],
    [
      0,
      0,
      0
    ],
    [
      0,
      0,
      1
    ],
    [
      0,
      1,
      0
    ],
    [
      1,
      0,
      0
    ]
  ],
  "pending_left": 0,
  "unique_sector_registration": true,
  "shown_keys_subset": true,
  "build_error": null,
  "queue_errors": [],
  "blocks": 1302
}
```
