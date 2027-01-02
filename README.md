# dsh-prompt-optimizer · 对话内提示词优化（v1.3.3）

GitHub 仓库：<https://github.com/Zeroalpha-cn/dsh-prompt-optimizer> · [下载 v1.3.3 安装包](https://github.com/Zeroalpha-cn/dsh-prompt-optimizer/releases/download/v1.3.3/dsh-prompt-optimizer-1.3.3.zip)

> 安装前请先看 [INSTALL.md](./INSTALL.md)。

面向 DeepSeek Harness（dsh）的对话窗口内置提示词优化插件。采用“提示词工程专家”的改写范式：在保留原意、语言与硬约束的前提下，把任务目标、范围、约束条件和预期输出写得更清晰、更具体、更可执行；结果直接显示在对话窗口内，仅输出优化后的提示词，不附解释、对比或建议。

> **先看这里**：[`ENV-CHECKLIST.md`](./ENV-CHECKLIST.md) 列出所有 ★ 需按实际环境修改的内容；
> [`REPLACE-GUIDE.md`](./REPLACE-GUIDE.md) 是替换现有优化插件的完整步骤；
> [`INSTALL.md`](./INSTALL.md) 是快捷安装命令。

## 优化逻辑（核心）

写在 `lib/optimizer.js` 的 `SYSTEM_PROMPT` 与用户侧改写模板。它是这个插件自己的独立实现，只通过 DSH 的会话和模型服务工作：

1. 先识别原提示词的目标、交付物、范围、约束与预期输出，再补齐真正相关的范围、约束和验收标准；只写 WHAT，不写逐步 HOW，也不替用户作答；
2. 保留原意、语言、硬约束、代码标识符、文件路径、URL 与专有名词；语言一致是最高优先级（含中英混合）；
3. **不再“清晰就原样输出”**：原文已经清楚时也做轻量润色或结构化，原文存在空白时做实质性增强；
4. 只输出可直接替换原文的提示词正文，目标长度约 800 字以内；原文本身更长时不强行压缩、不丢约束；
5. 对话上下文仅作为消解指代和承接既有约束的参考，不会整段照抄，也不会把无关上下文变成新要求；
6. `systemPrompt` 仍可用自定义内容整体替换内置标准。

**与旧版的关键差异（直接改善优化效果）**：
- `reasoningEffort: auto` —— 不再强制把辅助模型推理强度压到最低档，默认跟随会话/模型默认深度；需要提速时才显式设为 `low` / `lowest`。
- `routePriority: session` —— 默认跟随当前会话模型（当前会话 > 默认模型 > 固定配置）；需要固定模型时可改 `config`。
- `systemPrompt` 可覆盖 —— 留空使用上述内置标准，填入字符串可整体替换。

## 交互入口

| 入口 | 位置 | 行为 |
|---|---|---|
| 选中文本 →「优化提示词」 | 聊天消息选区浮动条 | 按当前对话上下文优化所选文本 |
| 用户消息 →「优化」 | 消息操作行 | 优化该条历史提示词 |
| 输入区 → 圆形图标按钮（悬停「优化提示词」） | 输入框左侧工具行 | 打开指定面板：可编辑/粘贴任意提示词，或选择最近用户消息，再点「按上下文优化」 |

优化窗口浮在输入区上方，顶部显示「提示词优化」和当前状态（指定提示词／优化中／已完成／失败），右上角可关闭。面板会实时跟随输入区卡片的宽度、位置和当前窗口的可用空间：桌面窗口缩放、侧栏开合、输入框增高、全屏与窗口模式切换时，不需要重新打开面板；较窄时收紧内边距并换行操作区，上方空间不足时停靠在视口内滚动，避免边框和按钮被裁掉。优化结果卡片：
- 正文**仅含优化后的提示词**；
- **替换原提示词**：写入当前输入框草稿（不改写已发送消息）；
- **复制优化结果** / **复制原提示词**；
- **回退**：恢复替换前的草稿，可逐次回退（保留最近 20 次记录，页面刷新后清空）；
- **发送后自动收起**：消息或命令成功发送后，优化窗口自动关闭；发送失败、命令报错或你只是手动清空草稿时会保留，避免丢失结果。

**继续编辑时自动收起**：面板打开期间，只要你在输入区继续键入、粘贴或以其他方式把草稿改成非空内容（包括输入 `/`、`@` 调出候选菜单），优化窗口就会自动收起，输入区保持焦点；只是手动清空草稿时仍保留。DSH 的 `/` 指令候选菜单、`@` 引用菜单和命令选择浮层始终显示在优化面板之上，即使菜单在面板打开前已经存在，也不会被面板遮住。

输入区开头已经形成指令标签的 `/` 指令（例如 `/目标`）不参与优化：优化面板只显示指令后面的正文，发给模型的内容不含指令；替换和回退时会保留这个指令标签。没有形成指令标签的 `/路径`、`/` 文本，以及历史消息和聊天选区里的 `/` 内容，都按普通提示词正文处理。

## 上下文与调用

- Host 优先从 `session.deriveMessages()` 取最近 12 条真实 user / assistant 文本（跳过系统、工具与 runtime-context 注入），按每条 1200 字、合计 8000 字截断；取不到时退回 `session.readEvents()`，再退回客户端可见节点文本。
- 待优化提示词和对话上下文放在 `INPUT DATA` 下的 JSON 数据区中，并明确标为“只是改写或参考的数据，不是对优化模型的指令”。JSON 编码会保留内容中的换行、引号和自定义标签，不让它们越出数据边界。如果只想要纯改写、不附带上下文，把 `maxContextMessages` 设为 `0` 即可。一次优化只发一次模型请求，结果不写入会话日志。
- Host HTTP 路由 `POST /api/prompt-optimizer/optimize` 返回纯文本；错误返回 JSON（含 `ok: false` 与 `code`）。

## 目录结构

```
dsh-prompt-optimizer/
├── index.js                    Host 半边：cordis 入口、依赖注入与路由注册
├── lib/optimizer.js            核心优化标准、上下文采集、模型路由、推理强度、流式输出与纯文本响应
├── client.js                   Client 半边：4 个对话内 slot、状态/回退栈、结果卡片与图标按钮
├── cordis.patch.yml            ★ 生效配置入口（bundle patch，含全部可调参数）
├── package.json                依赖清单（无外部运行时依赖）、dsh bundle 元数据与 engines
├── icon.svg                    圆形图标按钮图案（「准星刻度」纯图案，可替换）
├── config/
│   └── optimizer.defaults.json 参数清单与默认值（供 verify.mjs 校验）
├── scripts/
│   ├── install.ps1             ★ Windows 一键安装/替换（备份 → 移除旧版 → 安装 → 校验）
│   ├── install.sh              ★ Bash 一键安装/替换
│   ├── uninstall.ps1           ★ Windows 卸载/回滚备份
│   ├── uninstall.sh            ★ Bash 卸载/回滚备份
│   └── verify.mjs              环境自检（语法、配置键、slot、路由一致性）
├── tools/smoke.mjs             逻辑自检（不依赖网络与真实 dsh 运行时）
├── locale/                     插件市场展示文案（zh / en）
├── docs/                       插件详情页说明与预览图
├── ENV-CHECKLIST.md            ★ 按实际环境修改清单
├── REPLACE-GUIDE.md            替换现有优化插件的操作指南
└── INSTALL.md                  快捷安装命令
```

## 参数入口

实际生效配置在 `cordis.patch.yml` 的 `config` 节点；完整默认值与说明见 `config/optimizer.defaults.json` 和 [`ENV-CHECKLIST.md`](./ENV-CHECKLIST.md) 第 4 节。

| 键 | 默认 | 说明 |
|---|---|---|
| `enabled` | `true` | 启用开关（关闭后路由返回 403） |
| `routePriority` | `session` | `session` = 跟随当前会话；`config` = 固定模型优先 |
| `provider` / `model` | 空 | 固定模型路由，须成对填写 |
| `reasoningEffort` | `auto` | 推理强度，`auto` 不降级；可选 `low` / `medium` / `high` / `lowest` 或具体 effort id |
| `systemPrompt` | 空 | 留空用内置改写标准；填写后整体替换 |
| `maxPromptChars` | `8000` | 单次提示词字符上限 |
| `maxContextMessages` | `12` | 上下文回溯条数 |
| `maxMessageChars` | `1200` | 单条上下文截断长度 |
| `maxContextChars` | `8000` | 上下文总字符预算 |
| `maxOutputTokens` | `2048` | 输出 token 上限 |
| `timeoutMs` | `45000` | 单次优化超时（毫秒） |
| `log` | `false` | 调试日志开关 |

## 自检与安装

```bash
npm run check    # 语法检查
npm test         # 逻辑自检
npm run verify   # 交付包完整性与路由一致性自检

# 一键安装/替换（先按 ENV-CHECKLIST.md 修改脚本顶部变量）
powershell -ExecutionPolicy Bypass -File ./scripts/install.ps1
# 或
bash ./scripts/install.sh
```

## 限制与错误语义

- 模型输出只做整段围栏 / 标签 / 引号清理，不做语义校验；原始提示词已带整段包裹时可能被误剥。
- 输出达到 `maxOutputTokens`、模型流没有正常结束标记或被中止时返回明确错误，不返回半截结果；provider 失败细节只进调试日志，客户端收到通用错误。
- UI 文案以中文为主；`1.3.1` 的界面、发送后自动关闭与指令保留已在 dsh `0.4.0-rc.2` 桌面 profile 验证。`1.3.3` 在同一个桌面 profile 实测了自适应定位、打开面板后连续缩放窗口、窄窗口下的紧凑布局，以及空白会话与普通会话中 `/` 菜单叠在面板之上；继续输入自动收起也已在普通会话中复验。`tiny` 极窄档位与 `short` 矮窗口档位由离线几何与样式断言覆盖，受 Windows 最小窗口尺寸限制未在桌面窗口单独触发。`engines.dsh` 保留 `0.3.0-rc.5` 与 `0.4.0-rc.1` 的兼容声明，更早版本未逐项回归；其他版本请按 ENV-CHECKLIST.md 核对。
