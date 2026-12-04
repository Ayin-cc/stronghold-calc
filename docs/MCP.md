# MCP 接入

按 [README 的 Node.js 服务步骤](../README.md#nodejs-服务与-mcp)启动。支持 Streamable HTTP 的客户端连接 `http://127.0.0.1:8787/mcp`。服务的 `HOST` 和 `PORT` 默认是 `127.0.0.1` 和 `8787`，修改端口时同步更新客户端地址。

MCP 入口供本机客户端访问。公开网页可以单独发布静态构建产物。使用面向公网的反向代理发布网页时，请将 `/mcp` 保留为本机入口。

## `calculate`

计算单个干员。`operator` 可用干员名称或 ID。可以传技能号、棋子阶级、装备、盟约、Boss、难度与时间窗口。盟约值可以直接写层数，也可以用 `{ "stacks": 100, "activeChars": 3 }` 指定人数。

```json
{
  "operator": "莫菲丝",
  "skill": 3,
  "bonds": { "维多利亚": 100, "奥术": 200, "精准": 200, "灵巧": 100 },
  "seconds": 180,
  "speed": 2
}
```

默认按精锐、干员默认技能、无装备、测试木桩、联合模拟终极、现实 2 倍速和 180 秒窗口计算。

## `compare`

对比 2–6 套配置。可传预设名称数组 `presets`，也可把网页导出的完整对比 JSON 对象作为 `file`。一次调用选择其中一种输入。

```json
{
  "presets": ["突袭玛恩纳", "灵巧玛恩纳", "双狙击镜玛恩纳", "谢拉格玛恩纳"]
}
```

在 Node.js 服务上访问 `/examples/mlynar.json` 可下载示例配置，供网页导入或传给 `compare`。

## 响应与开发入口

两个工具均返回文本结果、`structuredContent` 和 `image/png` 图表。程序读取 `structuredContent.rows` 获取每套配置、伤害指标、伤害分项、开技时刻和备注。

修改工具名称、入参或返回结构时，从 [`src/server/mcp.ts`](../src/server/mcp.ts)核对 schema，在 [`configs.ts`](../src/server/configs.ts)调整配置解析，在 [`report.ts`](../src/server/report.ts)维护结果和图表。重新构建后用 MCP 客户端列出工具，各调用一次，并检查结构化行数和 PNG。
