# 引擎维护

[`vendor/stronghold-dps-calculator/`](../vendor/stronghold-dps-calculator) 固定原仓库的提交。`npm run engine:prepare` 取出计算相关文件和生成数据，应用 [项目补丁](../patches/stronghold-engine.patch)，生成 `.cache/stronghold-engine/` 供网页和 MCP 构建使用。[原始 MIT 许可证](../public/third-party/stronghold-dps-calculator.LICENSE.txt)随构建产物提供。

## 计算链路

1. [`src/state/config.ts`](../src/state/config.ts)把网页或 MCP 配置转换为 `CalcInput`。
2. [`src/calc/sample.ts`](../src/calc/sample.ts)调用 `src/engine/calc.ts` 中的 `calculate()`，并在同一窗口内采样累计伤害。
3. [`src/calc/realtime.ts`](../src/calc/realtime.ts)转换结果单位。网页的 Worker 和 MCP 共用这条链路。

引擎内部使用游戏逻辑秒。默认显示按现实 2 倍速，配置时刻与窗口乘以 2 后传入引擎，输出时刻除以 2，DPS 乘以 2。切到逻辑 1 倍速时直接显示逻辑口径。单次伤害及面板属性保持原值。

## 调整规则

- 通用计算从 `src/engine/calc.ts` 入手。盟约和装备效果位于 `src/engine/effects/`，干员专属机制位于 `src/engine/skills/overrides/`。
- 通用部署、击倒等情景选项在 `src/engine/scenario.ts` 定义，干员专属选项在对应的 override 定义。扩展选项时一起核对应用层配置归一化与默认行为。
- 模拟按技力就绪自动开技。突袭再部署保留技力，不屈触发再部署后按初始技力重新计算。修改这些机制时，应同时验收开技时间轴与伤害结果。
- 对近似机制，把计算所用假设写进结果的 `assumptions` 或 `notes`。覆盖范围见准备后引擎目录中的 `docs/engine-coverage.md`。

维护补丁时，在单独的上游工作树检出补丁首行 `# Base:` 指定的提交，应用现有补丁并修改源码。将相对该提交的完整差异更新到项目补丁，保留 `# Base:` 首行，再运行 `npm run engine:prepare` 验证。更新上游版本时同步更新子模块指针和补丁基线。

## 数据更新与回归

以下命令在准备后的 `.cache/stronghold-engine/` 内执行。

```powershell
npm ci
npm run check
npm test -- src/engine
```

更新生成数据时运行 `npm run data`。该命令按 `tools/gamedata.lock.json` 中锁定的 [ArknightsGameData](https://github.com/Kengxxiao/ArknightsGameData) 版本下载或复用原始数据，再生成 `src/data/generated/`。检查 `docs/data-report.md` 和生成文件差异，并将要保留的更新纳入项目补丁。只需下载原始数据供全量测试使用时，运行 `node tools/fetch-gamedata.ts`，再运行 `npm test`。

## 素材

在 `.cache/stronghold-engine/` 执行 `npm ci` 后运行 `npm run assets`，统一准备干员头像、Boss、装备和盟约等素材，并更新对应的生成数据引用。素材保存在该目录的 `public/assets/`，网页构建时会一并复制。原始数据缓存和下载的图片在 Git 忽略范围内。

图标来源由引擎的 `tools/assets.config.json` 配置，包括 [ArknightsGameResource](https://github.com/yuanyan3060/ArknightsGameResource)、[ArknightsAssets2](https://github.com/ArknightsAssets/ArknightsAssets2) 和 [PRTS Wiki](https://prts.wiki/)。
