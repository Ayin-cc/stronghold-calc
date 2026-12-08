# 引擎维护

引擎源码位于 [`engine/`](../engine)，源自 [qingjingshenghuo/stronghold-dps-calculator](https://github.com/qingjingshenghuo/stronghold-dps-calculator)，在本项目中直接修改。网页和 MCP 通过 `@engine`、`@engine-ui`、`@gamedata` 别名引用其中的 `src/engine`、`src/ui/lib` 和 `src/data/generated`，别名在 [`scripts/engine-paths.mjs`](../scripts/engine-paths.mjs) 和 `tsconfig.json` 中定义。[原始 MIT 许可证](../engine/LICENSE)的副本 `public/third-party/stronghold-dps-calculator.LICENSE.txt` 随构建产物提供。

## 计算链路

1. [`src/state/config.ts`](../src/state/config.ts)把网页或 MCP 配置转换为 `CalcInput`。
2. [`src/calc/sample.ts`](../src/calc/sample.ts)调用 `src/engine/calc.ts` 中的 `calculate()`，并在同一窗口内采样累计伤害。
3. [`src/calc/realtime.ts`](../src/calc/realtime.ts)转换结果单位。网页的 Worker 和 MCP 共用这条链路。

引擎内部使用游戏逻辑秒。默认显示按现实 2 倍速，配置时刻与窗口乘以 2 后传入引擎，输出时刻除以 2，DPS 乘以 2。切到逻辑 1 倍速时直接显示逻辑口径。单次伤害及面板属性保持原值。

## 调整规则

- 通用计算从 `src/engine/calc.ts` 入手。盟约和装备效果位于 `src/engine/effects/`，干员专属机制位于 `src/engine/skills/overrides/`。
- 通用部署、击倒等情景选项在 `src/engine/scenario.ts` 定义，干员专属选项在对应的 override 定义。扩展选项时一起核对应用层配置归一化与默认行为。
- 限伤：对 Boss 的单次伤害向上取整后达到 300000 时整次作废（记 0，不截断），由 `src/engine/damage.ts` 的 `damage()` 统一判定，弱点伤害先按未作废的伤害选类型再判定，概率提升攻击力的两个分支各自判定；结算后还要再乘的倍率（塔露拉怒火、锡人天赋、卡西米尔竞技旗）用 `withHitScale()` 包住结算，按乘完后的单次伤害判定，概率分支各自判定；竞技旗倍率叠加在累计伤害曲线上，只在最高单次伤害乘倍率后可能达到限伤时，才按该倍率重算一次时间轴并扣掉作废的命中；作废命中对灼燃积累、叠层等后续状态的影响不回溯，结果中标为近似。灼燃维式重锤锁条期间的减抗增伤按循环平均法伤占比折算，无法逐段判限伤，放大后可能达到限伤时只在结果中说明可能偏高。塔露拉、妮芙、烛煌的自带时间轴在窗口之后连续 1800 秒无伤害即停止模拟（不再按开局快照预判能否造成伤害）。伺夜 S2 的强化差额两次命中各自判限伤，差额不低于 0。逻各斯 S2 的倍率爬升按各分项单段伤害（含竞技旗等结算后倍率）越过限伤的时刻拆段，越过前照常计伤。叠加伤害（竞技旗、灼燃、叙拉古裁度）改变累计伤害后，击杀用时仍按原轴的处决判定求解：原轴直接伤害全部作废、或竞技旗推迟了击杀时，处决都可能先发生。先结算再扣减或取保底的伤害，用 `unlimited()` 算出最终值后再用 `limitedPerHit()` 判定；需要比较两种结算方式时（如弱点伤害、赤刃明霄陈「形意洞照」）也在 `unlimited()` 内比较。情景选项 `hitLimit: false` 关闭。触发时结果的 `assumptions` 写明最高单次伤害。数值来自社区反馈与同人复刻 [sganggs/Stronghold-Protocol](https://github.com/sganggs/Stronghold-Protocol) 的拆包记录，待官方确认。
- 击杀用时搜索（`src/engine/swift.ts` 的 `firstCrossing`）在 1800–3600 逻辑秒内伤害完全不增长时直接判定无法击杀，避免限伤作废全部伤害后逐次模拟到极远处。
- 模拟按技力就绪自动开技。突袭再部署保留技力，不屈触发再部署后按初始技力重新计算。修改这些机制时，应同时验收开技时间轴与伤害结果。
- 对近似机制，把计算所用假设写进结果的 `assumptions` 或 `notes`。覆盖范围见 [`engine/docs/engine-coverage.md`](../engine/docs/engine-coverage.md)。

## 数据更新与回归

以下命令在 `engine/` 内执行。

```powershell
npm ci
npm run check
npm test -- src/engine
```

更新生成数据时运行 `npm run data`。该命令按 `tools/gamedata.lock.json` 中锁定的 [ArknightsGameData](https://github.com/Kengxxiao/ArknightsGameData) 版本下载或复用原始数据，再生成 `src/data/generated/`。检查 `docs/data-report.md` 和生成文件差异。只需下载原始数据供全量测试使用时，运行 `node tools/fetch-gamedata.ts`，再运行 `npm test`。

## 素材

在 `engine/` 执行 `npm ci` 后运行 `npm run assets`，统一准备干员头像、Boss、装备和盟约等素材，并更新对应的生成数据引用。素材保存在该目录的 `public/assets/`，网页构建时会一并复制。原始数据缓存和下载的图片在 Git 忽略范围内。

图标来源由引擎的 `tools/assets.config.json` 配置，包括 [ArknightsGameResource](https://github.com/yuanyan3060/ArknightsGameResource)、[ArknightsAssets2](https://github.com/ArknightsAssets/ArknightsAssets2) 和 [PRTS Wiki](https://prts.wiki/)。
