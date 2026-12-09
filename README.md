# 卫戍 DPS 时间轴

用于《明日方舟》——“卫戍协议: 规程”的 DPS、输出周期计算器，支持干员配装、盟约配置、多配置伤害对比、伤害曲线与技能时间轴、JSON 导入导出，适配手机端，并提供 MCP 接口。

## 演示

### 网页

三套配置对 Boss「测试木桩」（联合模拟 · 终极模拟，180 秒窗口）：

- 精锐玛恩纳，卡西米尔 500 层；
- 同一配置转职突袭（变形同构体 + 进阶突袭手雷，突袭 200 层）；
- 精锐逻各斯，奥术 300 层。

主图叠加三条总伤曲线，高亮当前选中的「转职突袭」。下方泳道是各自的开技周期，底栏是保存的对比项。

![网页主界面：总伤曲线与输出周期](docs/images/web-main.png)

展开「对比表」后，各项指标旁标出相对选中项的涨跌：

![网页对比表](docs/images/web-compare.png)

手机端布局：

<img src="docs/images/web-mobile.png" alt="手机端" width="300">

### MCP

客户端一次调用 `compare` 传入三套配置，参数与 `calculate` 相同：

```json
{
  "configs": [
    { "operator": "玛恩纳", "bonds": { "卡西米尔": 500 }, "name": "玛恩纳" },
    { "operator": "玛恩纳", "bonds": { "卡西米尔": 500, "突袭": 200 }, "transfer": "突袭", "name": "转职突袭" },
    { "operator": "逻各斯", "bonds": { "奥术": 300 }, "name": "逻各斯" }
  ],
  "selected": 1
}
```

返回内容依次为：

- 文字结果：

  ```text
  卫戍协议 · DPS 对比（180 秒 · 现实 2×）
  配置｜循环均伤/秒｜技能/秒｜非技能/秒｜窗口总伤｜击杀
  玛恩纳｜13,856｜105,504｜0｜2,494,083｜769.8 秒
  转职突袭｜24,336｜181,956｜0｜4,380,408｜344.8 秒
  逻各斯｜34,305｜40,963｜14,332｜6,174,912｜190.8 秒
  ```

- 对比表图片：

  ![MCP 对比表](docs/images/mcp-compare-table.png)

- 叠加曲线：

  ![MCP 叠加曲线](docs/images/mcp-compare-curve.png)

`structuredContent.rows` 中还有每套配置的完整数据。

从游戏结算截图导入时，客户端模型先读出盟约和装备，再调用 `import_loadout`：

```json
{
  "operator": "玛恩纳",
  "bonds": [{ "name": "卡西米尔", "stacks": 486 }, { "name": "突袭", "stacks": 215, "tier": 2 }, { "name": "看不清", "stacks": 30 }],
  "equipment": [{ "name": "变形同构体" }, { "name": "竞技旗", "tier": "b" }]
}
```

返回匹配表、未识别项和网页配置链接。传了 `operator` 时，同时附上计算结果：

```text
导入结果（截图 → 计算器）：
- 盟约「卡西米尔」→ 卡西米尔 486 层/6 人（未给档位，按满档）
- 盟约「突袭」→ 突袭 215 层/2 人
- 装备「变形同构体」→ 变形同构体（普通）
- 装备「竞技旗」→ 卡西米尔竞技旗（进阶）（模糊匹配，请核对）
- 盟约「看不清」未识别
网页配置：http://127.0.0.1:8787/#v1.…
```

完整参数见 [MCP 接入](docs/MCP.md)。

## 启动

用 Git 克隆仓库，并在仓库根目录使用 Node.js 24 及以上版本运行以下命令。

```powershell
npm ci
npm run dev        # http://127.0.0.1:5180
```

计算引擎位于 [`engine/`](engine)，源自 [qingjingshenghuo/stronghold-dps-calculator](https://github.com/qingjingshenghuo/stronghold-dps-calculator)（MIT），已在本项目中修改，来源声明见 [engine/README.md](engine/README.md)。

| 命令 | 作用 |
|---|---|
| `npm test` | 单元测试 |
| `npm run typecheck` | 类型检查 |
| `npm run build` | 构建网页到 `dist/` |
| `npm run build:server` | 构建 Node.js 服务到 `dist-server/` |

## 构建与部署

### 静态网页

完成「启动」一节中的依赖安装后即可构建。可按需[下载图标](docs/ENGINE.md#素材)供本地使用。

```powershell
npm --prefix engine ci
npm --prefix engine run assets
npm run icons
```

`npm run icons` 用下载的素材生成 MCP 截图导入用的盟约和装备图标对照图，随素材一起构建到 `dist/assets/reference/`。

```powershell
npm run build
npm run preview
```

用 `npm run preview` 本地验收后，将 **`dist/` 的全部内容**发布到静态站点的根路径。浏览器通过 Web Worker 计算，静态站点可以独立使用。

### Node.js 服务与 MCP

在已安装依赖的构建环境中执行 `npm run build:server`。将根目录的 `package.json`、`package-lock.json` 和完整的 **`dist-server/`** 复制到目标目录。要让同一服务同时提供网页，再把 `npm run build` 生成的 **`dist/`** 放在同一级。MCP 的 `icon_reference` 从同级 `dist/assets/reference/` 读取图标对照图；只部署 MCP 时，把构建机上生成的该目录复制到目标机，并用环境变量 `REFERENCE_DIR` 指向它。

在目标目录安装运行依赖并启动服务。

```powershell
npm ci --omit=dev
npm start
```

服务默认监听 `127.0.0.1:8787`，访问 `/healthz` 可检查状态。MCP 客户端连接 `http://127.0.0.1:8787/mcp`，使用 Streamable HTTP。图表文字先用思源黑体（Noto Sans CJK SC）的 OTF 文件转成矢量路径再渲染，Linux 上需要安装它（默认在 `/usr/share/fonts/google-noto-cjk/` 等常见位置查找）；也可以用环境变量 `REPORT_FONT` 指定任一 TTF/OTF 中文字体文件。找不到字体时退回逐段渲染文字，速度会慢很多。内存较小的机器建议用 `NODE_OPTIONS=--max-old-space-size=256` 限制堆大小。

## 开发文档

- [开发指南](docs/DEVELOPMENT.md)涵盖代码结构、改动入口和验收方法。
- [引擎维护](docs/ENGINE.md)涵盖时间口径、计算规则、数据和素材更新。
- [MCP 接入](docs/MCP.md)涵盖工具参数、示例和响应结构。
- [BUGLIST](docs/BUGLIST.md)记录可复现的缺陷及修复验证。
- [待办](docs/TODO.md)记录尚未排期的功能需求。

## 使用

- 时间默认按**现实秒**（卫戍战斗固定 2 倍速）；图表右上可切到逻辑 1×。
- 时间窗口可选固定秒数或「到击杀」。
- 配置保存在网址里，复制网址即可分享，浏览器后退可撤销切换。

### 对比

- 按 `P` 或底栏的「保存为对比项 / 复制为新对比项」按钮新建对比项（以当前配置为准），最多 6 个，保存在本机浏览器里。只有点这个按钮才会新建。
- 选中某个对比项后修改配置，直接改的就是它；想保留原配置，先「复制为新对比项」再改。
- 点击底栏的对比项即可切换过去，双击名称可重命名。浏览器前进后退时会自动选中配置相同的那一项。
- 「对比表」列出各项指标，点击表头排序。每个数值旁的标签是相对**当前选中项**的增减百分比，绿色表示更好、红色表示更差：DPS、总伤多了是绿色；击杀用时、初动、回技力这类越久越差的指标，多了是红色（仍显示 +%）。
- 主图叠加各对比项的曲线，只有选中项高亮；输出周期的泳道按对比表的排序排列。
- 对比项统一按当前的时间窗口和倍速计算。

### 盟约

可以配置各盟约的激活档位和层数。引擎按所选干员的成员身份计算专属效果，并计入适用的全场效果。需要额外条件的盟约会在配置区提供对应选项。

### 快捷键

| 键 | 作用 |
|---|---|
| `Ctrl K` | 搜索干员（支持拼音和首字母） |
| `P` | 以当前配置新建对比项 |
| `1` `2` `3` | 切换技能 |
| `[` `]` | 上一个 / 下一个 Boss |

在输入框和下拉框里按键不会触发快捷键。

## 对比 JSON

在底部先「保存为对比项」，再点「导出 JSON」。JSON 保存已添加的对比项、名称、选中项和时间口径。导入会校验文件，确认后替换现有对比项并展开对比表。运行 Node.js 服务后，可访问 `/examples/mlynar.json`，下载可直接导入的四套玛恩纳示例。

## MCP

- `calculate` 计算单个干员的 DPS、伤害分项和技能周期，接受干员、配装、盟约、Boss 等参数。
- `compare` 对比 2–6 套配置，接受与 `calculate` 相同的参数列表、网页配置链接、预设名称或网页导出的 JSON，返回对比表图片和叠加曲线。
- `calculate` 和 `compare` 的配置都可以用 `transfer` 转职：装备变形同构体和对应盟约的转职道具，受装备槽限制。
- `icon_reference` 和 `import_loadout` 用于截图导入：前者给出盟约和装备的图标对照图，后者把读出的盟约、层数和装备套进配置并返回网页链接，干员在网页里手动更换。提示 `screenshot_import` 给出完整步骤。

计算默认按限伤处理（对 Boss 的单次伤害达到 300000 时整次作废），触发时结果中会说明。参数示例见 [MCP 接入](docs/MCP.md)。
