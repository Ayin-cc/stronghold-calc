# 更新日志

## 2026-12-08

### 调整：计算引擎改为项目内本地代码

- 计算引擎、游戏数据生成工具和生成数据移入 [`engine/`](engine)，直接在本项目中修改。来源为 [qingjingshenghuo/stronghold-dps-calculator](https://github.com/qingjingshenghuo/stronghold-dps-calculator) 提交 `1a77bb1`（MIT），来源声明见 [engine/README.md](engine/README.md)。
- 移除 Git 子模块 `vendor/stronghold-dps-calculator`、补丁 `patches/stronghold-engine.patch` 和 `npm run engine:prepare`。安装依赖后即可开发和构建。
- `@engine`、`@engine-ui`、`@gamedata` 别名改指 `engine/` 下的目录，可用环境变量 `ENGINE_ROOT` 覆盖。
- 图片素材改为 `npm --prefix engine run assets` 下载，仍不进入仓库。
