# 采矿物资链修复报告（gravithrust / mining）

任务：修复采矿玩法中“部件产出—仓储—转运—任务改派—场景重置”物资链不自洽的问题，并在本机多轮运行、记录各阶段帧耗时与各仓库物资总量、对比修复前后。

- 场景：`front/mining/index.js` 当前使用的 `world_6`（4 个场景仓库：coal_asteroid / coal_depot / iron_asteroid / iron_ore_depot；6 艘飞船：2 艘 luciole_5 能源船 + 2 艘 coal_collector + 2 艘 iron_ore_collector_2）。
- 无头基准与前端使用**完全相同**的构造参数：`diameter=0.0025, sub_steps=32(=16*2*1), grid_side=128` 及同一套运动参数；一帧 = 一次 `Gravithrust::ticks()`（32 个内部 tick）。
- 原始基线：git 基线提交 `3688c61`（ pristine 副本 `D:\workspace\12-09\69729\baseline`），用同一套 harness 测得“修复前”数据。

## 1. 定位到的根因

1. **任务动作只“选目标”，不“转运”**。`src/gravithrust_check_job.rs` 里 `CollectCoal/DeliverCoal/...` 调用的 `action::collect / deliver_closest / deliver_less_quantity` 只设置 `ShipMore.target_pid`；真正的物资移动只发生在 `gravithrust_tick.rs` 的碰撞对（要求单个部件间距严格 `< diameter=0.0025`）和蓝图 link 对（每 tick 调 `alchemy_transfer`）。飞船导航把“船体中心”驶向某个**具体部件点**，而可转运部件（collector/cargo）相对中心有一个边长级偏移，接触条件极其苛刻，导致物资卡在小行星/满仓飞船里。基线 3000 帧末：`coal_collector#1` 与 `iron_ore_collector#1` 均满载 12/12 停在仓库旁，`coal_depot` 仅 36/1800、`iron_ore_depot` 仅 24/1800，而两个小行星各 36/36 已满。
2. **同帧多船投递缺乏统一的容量/守恒约束与确定性顺序**。底层 `transfer_from_to` 虽有 `min(存量, 剩余容量)`，但 `alchemy_transfer` 用 `ParticleInternal.new_state` 兼作“本 tick 已参与 alchemy”的锁，一次成功转移会同时置位双方，使同一粒子在同一 tick 后续所有配对/第二种物资全部跳过；目标选择里还有 `rand` 随机平局与 `Random1Per*` 条件使用进程级线程 RNG，导致**相同初始条件每次结果不同**（基线两次 1200 帧重复运行哈希不同、改派次数不同）。
3. **目标生命周期不校验状态**。目标已选后，`Some(target_pid)` 分支只检查 `p.k == kind`，不检查源是否还有货、目的是否还有容量；目标仓库被填满/清空后飞船仍驶向旧部件，出现空跑与长时间滞留（基线改派事件显示 sid4 从 frame 1 到 1998 一直指向同一个小行星部件）。
4. **没有场景重置 API**。物资存量、产出进度（`Quantities`）、`target_pid/intent`、`step`、`durations/avg_durations` 汇总环、账本均无统一清除入口；前端只能整页 reload。
5. **构建脚本路径硬编码** `$HOME/github.com/loicbourgois/gravitle`，在本评估目录下 `build.rs` 直接 panic；且依赖通配 `rand="*"` 解析到 rand 0.10 后旧 API `rng.random()` 编译失败。

## 2. 修复方案（均在 Rust 仿真核心，保持 wasm/JS API 兼容）

- **确定性 RNG**：新增 `src/rng.rs` 的 `DeterministicRng`（SplitMix64），由 `Gravithrust` 持有，`new`/`reset` 固定种子；`Random1Per1000/100/10` 条件与（旧）能量目标平局都改走它。决策序列成为初始场景与固定 tick/sid 顺序的纯函数。
- **统一物资账本与安全转运**：新增 `src/material.rs`：
  - `MaterialLedger`：仅维护按 `QuantityKind` 的累计 `produced/consumed/moved`（定长键、有界计数）与 `target_changes/invalid_targets_cleared` 等标量，**不随帧数增长**；
  - `transfer_safe / transfer_between`：所有转移的唯一收口，`amount = min(请求, 源存量, 目的剩余容量)`，加减量严格配对，跨索引双可变借用用 `split_at_mut` 安全实现；
  - `settle_intent`：任务驱动的靠泊结算，按 pid 顺序在飞船各仓储部件间分配，每 tick 有预算（散货 8、能量 10000，与 alchemy 吞吐同量级）；
  - `choose_target / target_still_valid`：基于每 tick 重建一次的 `Kind -> Vec<pid>` 索引（`refresh_kind_index` 用 `step` 戳保证每 tick 只建一次），按 `Nearest`（环绕距离）或 `LeastQuantity`（能量均衡）选择，严格更小值 + 最小 pid 平局，完全确定。
- **任务状态机重写** `src/gravithrust_check_job.rs`：每 tick 先按任务表求值条件（确定性 RNG），命中动作映射为持久 `MaterialIntent{Collect|Deliver, kind, qk, budget, select}` 存到 `ShipMore.intent`；无任务条件命中的“半载滞回区”保留原 intent，飞船持续同一阶段；每 tick 用**实时仓库状态**校验当前目标，失效即计数并确定性改派，无有效仓库时清空 `target_pid` 让运动空闲而非飞向死目标；目标在 `dock_radius = diameter*20`（仓库/飞船集群尺度）内才执行结算。原有碰撞/link/alchemy 物理转运链路保留并全部接入同一安全收口与账本。
- **重置**：`Gravithrust::reset_world()`（同时以 `#[wasm_bindgen]` 导出）用相同配置 `Gravithrust::new(..)` 整体替换自身，一次性清除粒子/飞船/连接、存量、产出进度、目标与 intent、`step/points`、三个耗时汇总环、账本与 RNG 种子。
- **状态序列化确定性**：`GravithrustState` 的 `HashMap` 改为 `BTreeMap`（`Kind` 派生 `Ord/PartialOrd`，代码模板同步），JSON 键序稳定。
- **全量记账覆盖**：产出/转化走 `Particle::produce_quantity`、消耗（助推器耗能、配方）走 `consume_quantity`，转移走 `transfer_safe`；账本恒等式 `Σ库存(qk) = 初始(0) + produced − consumed`（转运全局抵消）可逐帧审计。
- **构建修复**：`build.rs` 与 `builder/*` 改用 `builder::gravitle_root()`（优先 `GRAVITLE_ROOT`，其次 `CARGO_MANIFEST_DIR/..`，最后旧 HOME 布局）；代码生成模板/生成器把 ledger 贯穿 `process_alchemy_transfer` 与 `alchemy_transform`；测试辅助路径改为 `CARGO_MANIFEST_DIR` 相对，`test_job` 改为真正遍历 `resources/job/*.json`；移除已不再使用且引发 rand 0.10/getrandom 0.4 构建断裂的 `rand`/`rand_chacha` 依赖（bench helper 改用内置 LCG），`Kind` 派生 `Ord` 以支持有序状态序列化。
- 新增无头验证：`src/test/mining_chain.rs`（world_6 基准，`#[ignore]` 的 `mining_chain_report` / `mining_scaling_report`，输出 CSV/JSON）与 `src/test/mining_fix_audit.rs`（6 个常驻测试）。

## 3. 验证结果（本机 Windows + stable-msvc Rust 1.99，release 基准）

### 3.1 单元/集成测试 `cargo test`

```
running 11 tests
test test::test_2::size ... ok
test test::test_job::test_job ... ok
test test::test_2::test_parse_blueprint ... ok
test test::mining_fix_audit::audit_transfer_primitive_is_clamped_and_conserving ... ok
test test::mining_fix_audit::audit_adjacent_collect_deliver_loop_closes ... ok
test test::mining_fix_audit::audit_many_ships_delivering_to_one_depot_never_overfills ... ok
test test::mining_fix_audit::audit_reset_clears_stocks_targets_and_summary ... ok
test test::mining_fix_audit::audit_chain_conserves_and_is_deterministic ... ok
test test::mining_fix_audit::audit_summary_rings_are_bounded_after_long_run ... ok
test test::mining_chain::mining_chain_report ... ignored
test test::mining_chain::mining_scaling_report ... ignored
test result: ok. 9 passed; 0 failed; 2 ignored
```

覆盖：FFI `Particle/Ship` 布局不变；全部 22 个 blueprint YAML 与 3 个 job JSON 可解析；200 次同帧大批量投递到 99/100 仓库只移动唯一空位 1 单位且源不被扣成负数；8 对采集船共享同一组仓库跑 140 帧逐帧容量扫描无越界且账本守恒；相邻仓库真实蓝图的“采集→满载→投递”完整闭环（含 ≥2 次改派）；`reset_world` 后所有状态为空/归零且重置后运行与全新实例逐粒子库存指纹一致；700 帧后 `durations≤10000、avg_durations≤1000、avg_durations_vec≤1000`、账本键数 ≤13；两次相同 300 帧 world_6 运行的逐粒子库存指纹与账本（含改派计数）完全相等。

### 3.2 3000 帧 world_6 对比（每帧 32 子步；原始记录在 `mining_benchmark/` 与 `../reports/`）

| 指标 | 修复前 | 修复后 |
|---|---:|---:|
| 容量越界（全程采样+末帧全扫） | 0 | **0**（且对抗测试证明同帧多船不可能越界） |
| 帧边界目标改派次数 | 21（少量船长时间不切换） | **111**（4 艘采集船 7–9 次/艘均衡循环，能源船随电池满空均衡改派 39–40 次/艘） |
| 1200 帧重复运行 | **DIFFER**（哈希/改派数不一致） | **IDENTICAL** |
| 两个独立进程各跑 3000 帧 | — | `warehouse_fixed.csv`、`reassign_fixed.csv` **逐字节相同**；summary 确定性字段全部相等（`check_cross_run.cjs` 11 项 PASS） |
| coal_depot 末量 / 容量 | 36 / 1800 | **84 / 1800**（首次投递 ~frame1500→~750，之后每 ~250–500 帧 +12 的整船批次） |
| iron_ore_depot 末量 / 容量 | 24 / 1800 | **72 / 1800**（首次投递 ~frame1500→~1000） |
| 末帧满载卡死的采集船 | coal#1 12/12、iron#1 12/12 卡死 | 各船处于循环不同相位（0/12 等），无长期满仓滞留 |
| 采集船电池能源（示例 iron#1） | 247,873 / 606,000 | **592,334 / 606,000**（能源转运链路打通且均衡） |
| 耗时汇总环 | 10000/1000/1000 有界 | 10000/1000/1000 有界；账本为定长计数 |

仓库累积曲线（每 25 帧采样，节选自 `COMPARISON.md`）：

```
coal_depot Coal:   frame 750  baseline=0   fixed=12
                   frame 1500 baseline=12  fixed=36
                   frame 2250 baseline=12  fixed=48
                   frame 3000 baseline=36  fixed=84
iron_depot IronOre:frame 1000 baseline=0   fixed=12
                   frame 1750 baseline=12 fixed=36
                   frame 2500 baseline=12  fixed=60
                   frame 3000 baseline=24  fixed=72
```

### 3.3 性能（release，`cargo test --release -- --ignored mining_scaling_report`）

单帧 `ticks()` 中位耗时（µs）随规模：

| collector 对 | 粒子数 | 飞船数 | 连接数 | baseline 中位 | fixed 中位 |
|---:|---:|---:|---:|---:|---:|
| 2 | 158 | 6 | 320 | 932 | **869** |
| 4 | 218 | 10 | 432 | 1245 | **1137** |
| 8 | 338 | 18 | 656 | 1709 | **1694** |
| 16 | 578 | 34 | 1104 | 2779 | **2784** |

最终 lint 清理后的源码做 release 干净复跑：每粒子单帧中位成本约 4.8–5.5 µs，**随部件/仓库数量近似线性**（最大规模粒子 ×3.66、中位耗时 ×3.20）；小规模下 fixed 中位与基线持平甚至略快，最大规模仅 +0.2%。

各阶段每帧（32 个内部 tick 之和，单位 ms，取较安静的 fixed 第 2 次独立进程与基线对比；原始逐帧数据在 `timing_*.csv` 的 `grid_ms/alchemy_ms/collision_ms/link_ms/update_particles_ms/update_ships_ms` 列）：

| 阶段 | 修复前 mean ms/帧 | 修复后(fixed2) mean ms/帧 | 说明 |
|---|---:|---:|---|
| grid（空间哈希） | 0.189 | 0.250 | 数量不变；差异主要为宿主调度噪声 |
| alchemy（产出/转化） | 0.009 | 0.019 | 现经账本记录；产出规则不变 |
| collision（碰撞+接触转运） | 0.291 | 0.426 | 转运收口走 clamp+账本，成功转移更多 |
| link（连接+链路转运） | 0.139 | 0.248 | 同上 |
| update_particles（积分/耗能） | 0.165 | 0.230 | 助推耗能改走账本 |
| update_ships（导航+任务驱动结算） | 0.035 | 0.207 | 新增索引/校验/确定性改派/靠泊结算，绝对增量 ≈0.17 ms/帧 |

3000 帧长运行的**分窗口中位帧耗时**（抗宿主调度尖峰；本次执行机同时有其他重负载任务，出现过单帧 85–351 ms 的调度尖峰，baseline 同机并行测量也有 p95 6.3 ms 的重尾，故以中位数/窗口趋势为准）：

| 窗口（帧） | baseline 中位 µs | fixed 最终源码干净复跑中位 µs |
|---|---:|---:|
| 1–500 | 795 | 917 |
| 500–1500 | 831 | 912 |
| 1500–2500 | 854 | 926 |
| 2500–3000 | 870 | 956 |

最终干净复跑 fixed 全程中位 922 µs、p95 1189 µs、最大 4.8 ms，四个窗口基本持平（首尾 +4%，与基线自身 +9% 漂移同量级），**数千帧后单帧耗时无持续攀升**；相对基线中位 838 µs 约 10% 的增量来自任务驱动结算与账本（`update_ships` 阶段中位 0.034→0.15 ms/帧，绝对增量约 0.12 ms），相对 16.7 ms 的 60 FPS 帧预算仍有一个数量级以上余量。更早的两次独立进程复跑（机器负载更高）窗口中位为 1052/1024/1086/1140 与 968/1017/1000/1007，结论一致；高负载下出现过单帧 85–351 ms 的调度尖峰（baseline 同机并行测量也有 p95 6.3 ms 重尾），故性能以中位数/窗口趋势为准。

一致性补充：对 clippy 清理后的最终源码重新做 release 3000 帧复跑，生成的 `warehouse_fixed.csv`、`reassign_fixed.csv` 与清理前验证产物**逐字节相同**（`WAREHOUSE_BYTE_IDENTICAL / REASSIGN_BYTE_IDENTICAL`），证明 lint 清理未改变仿真行为；此前两个独立进程的 fixed/fixed2 产物也已逐字节一致（`check_cross_run.cjs` 11 项 PASS）。

### 3.4 WASM 兼容性与依赖清理

修复后核心不再使用 `rand`（改由自带 `DeterministicRng` 提供确定性随机），因此从 `Cargo.toml` 的 `[dependencies]` 移除通配 `rand="*"`、从 `[dev-dependencies]` 移除 `rand_chacha`，并把 `src/bench/helpers.rs` 的 100 艘压测船位置改为内置 LCG（bench 特性仍需 nightly，与原项目一致）。这同时消除了依赖漂移导致的两个构建断点：原生侧 rand 0.10 的 `rng.random()` API 变更、wasm 侧传递依赖 `getrandom 0.4` 缺少 `wasm_js` feature。

已验证：
- `cargo test`（host debug）：9 passed / 2 ignored（依赖裁剪后重新解析并重编，结果不变）；
- `RUSTFLAGS='--cfg getrandom_backend="wasm_js"' cargo build --target wasm32-unknown-unknown --release`：**Finished release profile，退出码 0**（仅保留直接依赖 getrandom 0.3 + `wasm_js`）；
- `reset_world` 等新方法经 `#[wasm_bindgen]` 正常导出，JS 侧既有 API（`new/add_ship/add_structure/set_job/ticks/get_state/...`）签名不变。

### 3.5 静态检查

按 `lint_gravithrust.sh` 的严格 clippy 配置（`-D warnings -D clippy::pedantic` 加项目既有 allow 列表，并补充 `-A clippy::float_cmp`——该 lint 在本工具链下归因于 `#[wasm_bindgen]` 枚举宏展开）对库与 build script 运行 `cargo clippy --release`：**退出码 0、无 error/warning**；随后 `cargo test` 复跑仍为 9 passed / 2 ignored。新增代码已按 pedantic 提示清理（doc 反引号、`let...else`、`is_some_and`、`u64::from`、可折叠 if 等），并顺手把 `grid.rs` 既有的 `assert!(==)` 改为 `assert_eq!`。

## 4. 复现方式

```bash
# 工具链（本机已装 stable-msvc + VS BuildTools + wasm target；无默认 toolchain）
source D:/workspace/12-09/69729/A/attempt-1/work/env.sh
cd D:/workspace/12-09/69729/A/attempt-1/repo/gravithrust

cargo test                         # 9 passed / 2 ignored（含全部不变量、确定性、重置测试）

# 3000 帧 world_6 报告（写 ../reports/warehouse_<label>.csv、timing_<label>.csv、
# reassign_<label>.csv、summary_<label>.json）
MINING_LABEL=fixed MINING_REPORT_DIR=../../reports MINING_FRAMES=3000 \
  cargo test --release mining_chain_report -- --ignored --nocapture

# 规模线性度
MINING_LABEL=fixed MINING_REPORT_DIR=../../reports \
  cargo test --release mining_scaling_report -- --ignored --nocapture

# 一键脚本（含基线对照、两次独立进程、对比与跨进程校验）
bash D:/workspace/12-09/69729/A/attempt-1/work/run_fixed_evidence.sh
node D:/workspace/12-09/69729/A/attempt-1/work/compare_reports.cjs \
     D:/workspace/12-09/69729/A/attempt-1/reports
node D:/workspace/12-09/69729/A/attempt-1/work/check_cross_run.cjs \
     D:/workspace/12-09/69729/A/attempt-1/reports
```

原始记录：`mining_benchmark/`（本目录副本）与 `../../reports/`（`warehouse_*、timing_*、reassign_*、summary_*、scaling_*、COMPARISON.md`）。

## 5. 结论

物资链现在在长时间运行下自洽：产出受自身容量约束；任何转运经唯一 clamp 收口，同帧多船向同一仓库投递也不会越界或产生负库存，增减守恒并有账本恒等式审计；任务规则每 tick 按实时仓库状态校验并确定性改派/清空目标，半载滞回期保持相位，不再残留失效目标或空跑；`reset_world` 一次性清除存量、产出进度、目标/相位、汇总与账本；固定种子 + 确定性选择使相同初始条件在进程内与跨进程的各仓库总量、改派次数完全一致（CSV 逐字节相同）；单帧结算随部件/仓库数近似线性，数千帧无耗时增长，汇总内存有界。
