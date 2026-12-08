# 开发指南

使用 Node.js 24 及以上版本，按 [README](../README.md#启动)安装依赖。计算引擎在 [`engine/`](../engine)，维护方法见[引擎维护](ENGINE.md)。运行 `npm run dev` 后打开 `http://127.0.0.1:5180`。准备图片素材的方法见[引擎维护](ENGINE.md#素材)。

## 代码入口

| 目录或文件 | 用途 |
|---|---|
| [`src/App.tsx`](../src/App.tsx)、[`src/components/`](../src/components) | 页面布局、配置面板、指标、伤害图表和对比表 |
| [`src/styles/`](../src/styles) | 配色、排版、响应式布局和触控样式。新增界面优先复用现有令牌与控件 |
| [`src/state/config.ts`](../src/state/config.ts)、[`src/state/store.ts`](../src/state/store.ts) | 配置归一化、引擎输入转换、当前配置与网址的同步 |
| [`src/state/compare.ts`](../src/state/compare.ts)、[`src/state/compare-file.ts`](../src/state/compare-file.ts) | 对比项、排序、指标差值与版本化 JSON 导入导出 |
| [`src/calc/`](../src/calc) | Web Worker 请求、统一计算入口、曲线采样和时间换算 |
| [`src/server/`](../src/server) | 本机 MCP、预设、计算结果和 PNG 图表 |

## 修改与验证

- 调整界面时，在窄屏和桌面各走一次受影响的流程。涉及对比时，检查选中项切换、表格横向滚动和 JSON 导出后重新导入。
- 增加配置项时，核对默认值、无效输入、旧分享链接和旧版对比文件的归一化结果。装备、技能和盟约等候选值从 `src/data/` 的数据索引读取。
- 修改 Web Worker 或图表时，确认连续修改下最终结果对应最后一组输入。图表和技能周期应使用同一时间窗口。伤害公式的改动按[引擎维护](ENGINE.md)验证。

```powershell
npm test
npm run typecheck
npm run build
```

修改 MCP 工具或共有计算链路时，额外运行 `npm run build:server`，并按 [MCP 接入](MCP.md)验证返回结果。交付构建的步骤见 [README](../README.md#构建与部署)。
