# MCP 接入

按 [README 的 Node.js 服务步骤](../README.md#nodejs-服务与-mcp)启动。支持 Streamable HTTP 的客户端连接 `http://127.0.0.1:8787/mcp`。服务的 `HOST` 和 `PORT` 默认是 `127.0.0.1` 和 `8787`，修改端口时同步更新客户端地址。工具返回的网页配置链接默认指向同一服务，网页另行部署时用环境变量 `SITE_URL` 指定地址，例如 `http://127.0.0.1:5180/`。

MCP 入口供本机客户端访问。公开网页可以单独发布静态构建产物。使用面向公网的反向代理发布网页时，请将 `/mcp` 保留为本机入口。

所有计算默认按**限伤**处理：对 Boss 的单次伤害向上取整后达到 300000 时整次作废，按 0 计。触发时，文字结果开头和该项说明里带 `⚠` 提示，对比表图片在该项名称旁标“限伤”，`structuredContent.rows[].hitLimit` 给出说明。`calculate` 传 `"hitLimit": false` 可关闭。

## `calculate`

计算单个干员。`operator` 可用干员名称或 ID。可以传技能号、棋子阶级、装备、盟约、Boss、难度与时间窗口。盟约值可以直接写层数，也可以用 `{ "stacks": 100, "activeChars": 3 }` 指定人数。装备名后加“+”表示进阶，只写名称时按进阶。

```json
{
  "operator": "莫菲丝",
  "skill": 3,
  "bonds": { "维多利亚": 100, "奥术": 200, "精准": 200, "灵巧": 100 },
  "seconds": 180,
  "speed": 2
}
```

`transfer` 填盟约名即“转职”：自动装备变形同构体和该盟约的转职道具（默认进阶，维多利亚取维式重锤；`equipment` 里已有该盟约的转职道具时沿用它，如灼燃维式重锤），并在未设置时添加该盟约（0 层、满档）。两件道具各占一格，加上 `equipment` 超出干员装备槽时报错；没有转职道具的盟约（如远见、助力）不能转职。

```json
{ "operator": "玛恩纳", "transfer": "突袭", "bonds": { "卡西米尔": 500, "突袭": 200 } }
```

默认按精锐、干员默认技能、无装备、测试木桩、联合模拟终极、现实 2 倍速和 180 秒窗口计算。结果末尾附网页配置链接。

## `compare`

对比 2–6 套配置，返回对比表图片（与网页对比表相同的列和相对选中项的涨跌标签）和叠加曲线。多套配置要在一次调用里传入，分别调用 `calculate` 时每张图只有一个干员。四种输入任选其一：

- `configs`：每项参数与 `calculate` 相同，可加 `name`。
- `links`：网页地址栏中带 `#v1.` 的配置链接，可用 `names` 命名。
- `presets`：预设名称数组。
- `file`：网页导出的完整对比 JSON 对象。

`selected` 指定涨跌基准项（从 1 起），`seconds` 和 `toKill` 设置窗口。

```json
{
  "configs": [
    { "operator": "玛恩纳", "bonds": { "卡西米尔": 500 }, "name": "原版" },
    { "operator": "玛恩纳", "bonds": { "卡西米尔": 500, "突袭": 200 }, "transfer": "突袭", "name": "转职突袭" }
  ],
  "selected": 1
}
```

在 Node.js 服务上访问 `/examples/mlynar.json` 可下载示例配置，供网页导入或传给 `compare`。

## 截图导入

客户端模型自己看截图，MCP 提供图标对照和名称匹配。提示 `screenshot_import` 给出完整步骤，可选参数 `base` 为要合并的网页配置链接。

### `icon_reference`

`kind` 取 `bonds`、`equipment` 或 `all`（缺省），返回带名称的图标对照图和按图中顺序排列的名称列表。盟约图每格依次是三种终端主题的配色：卫戍协议终端（默认，结算界面也用这套）、“全能的”可露希尔、乌萨斯齐心团。装备的普通与进阶共用一个图标。

对照图由 `npm run icons` 从引擎素材生成，需要先在 `engine/` 安装依赖并下载素材，见 [README](../README.md#静态网页)。

### `import_loadout`

把读出的盟约和装备套进配置，返回匹配表、未识别项（附候选）、提醒和网页配置链接。识别不了的不中断。

- `bonds`：`name`、`stacks`；`tier` 为图标上方的罗马数字档位（I=1、II=2），对应游戏里的激活人数（如坚守 I 档为 2 人、II 档为 3 人）。结算界面没有档位就不填：原配置已有该盟约时沿用其档位，否则按满档；没给层数时同样沿用原配置。匹配表中会注明。
- `equipment`：`name`，`tier` 填 `a`（普通）或 `b`（进阶）；`effect` 填截图中可见的效果文字，按数值区分普通与进阶；都没有时按进阶并注明。截图中的装备视为该干员的全部装备：认出任意一件就整体替换原装备，一件都没认出时保留原装备并提醒。
- `transfer`、`transferTier`：转职，规则同 `calculate`。装备里已有该盟约的转职道具时沿用它；明确给了 `transferTier` 时换成该档。
- `base`：在这个网页配置链接上合并；不填时用默认配置。`replace: true` 时清空原有的盟约和装备。
- `operator`、`skill`、`tier`：可选。不填时干员沿用链接或默认配置，打开链接后在网页里更换；填了会同时计算。不填 `skill` 时，换干员取其默认技能；同一干员只改 `tier` 时保留原技能（新阶级不可用时改取默认技能）。

名称依次按精确、简称（如“维”）、同音（如“萨尔供”）、形近或部分名称匹配。模糊匹配只在明显最优时采用，并在匹配表中提示核对。超出装备槽的装备不装上，列入提醒。

## 响应与开发入口

计算类工具返回文本结果、`structuredContent` 和 `image/png` 图片：`compare` 依次是对比表和曲线，`calculate` 只有曲线。程序读取 `structuredContent.rows` 获取每套配置、伤害指标、伤害分项、开技时刻、限伤说明和备注。`import_loadout` 的匹配表在 `structuredContent.matches`，另有 `link`、`config`、`unmatched` 和 `warnings`；传 `operator` 时同时带上计算结果的 `rows`。

修改工具名称、入参或返回结构时，从 [`src/server/mcp.ts`](../src/server/mcp.ts)核对 schema，在 [`configs.ts`](../src/server/configs.ts)调整配置解析，在 [`loadout.ts`](../src/server/loadout.ts)维护名称匹配、导入与转职，在 [`report.ts`](../src/server/report.ts)维护结果、对比表和曲线图。出图前 [`outline.ts`](../src/server/outline.ts)把 SVG 文字转成矢量路径，resvg 只负责光栅化；新增文字样式（字号、粗细、对齐、基线）时在这里核对。[`mcp.test.ts`](../src/server/mcp.test.ts)通过内存连接调用全部工具；重新构建后再用 MCP 客户端列出工具，各调用一次，检查结构化行数和图片。
