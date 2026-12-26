# 按实际环境修改清单（★）

本交付包默认对齐当前环境：`dsh` 桌面版、`desktop` profile、`0.3.0-rc.5+`、Node `>=22.19.0`。
跨机器或换 profile 安装前，请按下面顺序逐项核对标 ★ 的内容；未标 ★ 的通常无需改动。

---

## 1. 解压位置 ★

把压缩包内的 `dsh-prompt-optimizer/` 整个目录解压到一个**长期稳定**的位置（不要放在临时下载目录或会被清理的目录），例如：

```
%USERPROFILE%/dsh-plugins/dsh-prompt-optimizer
```

后续安装脚本会以这个目录作为 `link:` 源；源目录被移动或删除会导致 profile 依赖失效。

---

## 2. 安装脚本顶部变量 ★★（最关键）

| 文件 | 变量 | 说明 | 本机参考值 |
|---|---|---|---|
| `scripts/install.ps1` | `$DSH_CLI` | dsh CLI 路径；留空则从 `DSH_NODE_EXECUTABLE`、常见安装位置与 PATH 中探测 | 留空即可；探测不到时填实际 `dsh.cmd` 路径 |
| | `$PROFILE_NAME` | 目标 profile 名称 | `desktop` |
| | `$PLUGIN_ID` | 插件包名，必须与 `package.json` 的 `name` 一致 | `dsh-prompt-optimizer` |
| | `$PLUGIN_DIR` | 解压后的插件目录；留空则取脚本所在目录的上一级 | 见第 1 节 |
| | `$REMOVE_EXISTING` | 是否先移除同名旧插件再安装（替换场景设 `$true`） | `$true` |
| `scripts/install.sh` | `DSH_CLI` / `PROFILE_NAME` / `PLUGIN_ID` / `PLUGIN_DIR` / `REMOVE_EXISTING` | 同上（macOS / Linux / Git Bash） | 同上 |

卸载脚本 `scripts/uninstall.ps1` / `scripts/uninstall.sh` 使用同一组变量，改动时需同步。

---

## 3. 插件身份与 bundle 声明 ★

| 文件 | 位置 | 需核对项 |
|---|---|---|
| `package.json` | `name` | 与 `cordis.patch.yml` 的 `id`/`name`、安装脚本的 `$PLUGIN_ID` 三处一致；若改插件名，三处必须同步修改 |
| `package.json` | `engines.node` / `engines.dsh` | 按实际 dsh 与 Node 版本核对；版本不匹配时调整区间 |
| `cordis.patch.yml` | `id` / `name` | 不得与 profile 自身 `cordis.patch.yml` 中的其他条目重复 |
| `package.json` | `dsh.bundle.patch` | 指向 `./cordis.patch.yml`，一般无需改 |
| `package.json` | `dsh.client.platform` | 当前为 `web`（桌面内嵌 Web 对话页）；若目标端不同需调整 |

---

## 4. 优化参数（生效入口：`cordis.patch.yml` 的 `config`）★

完整默认值见 `config/optimizer.defaults.json`，`scripts/verify.mjs` 会校验这些键是否齐全。

| 键 | 默认 | 何时需要改 |
|---|---|---|
| `enabled` | `true` | 临时停用优化功能时设 `false` |
| `routePriority` | `session` | 默认跟随当前会话模型（与当前助手一致）；需要强制固定模型时改 `config` |
| `provider` / `model` | 空 | 仅当 `routePriority: config` 时成对填写；只填一半会被忽略并记日志 |
| `reasoningEffort` | `auto` | **默认不降级推理强度**，保证优化质量；只有在追求速度/成本时才改 `low` / `medium` / `high` / `lowest` 或模型支持的具体 effort id |
| `systemPrompt` | 空 | 留空使用内置的提示词工程改写标准（对齐 WorkBuddy）；填写后整体替换内置标准（支持多行 YAML 字符串） |
| `maxPromptChars` | `8000` | 单次待优化提示词字符上限 |
| `maxContextMessages` | `12` | 回溯上下文消息条数，设 `0` 可完全关闭上下文 |
| `maxMessageChars` | `1200` | 单条上下文截断长度 |
| `maxContextChars` | `8000` | 上下文总字符预算 |
| `maxOutputTokens` | `2048` | 优化输出 token 上限；长提示词被截断时调高 |
| `timeoutMs` | `45000` | 单次优化超时（毫秒） |
| `log` | `false` | 排查模型路由/上下文问题时设 `true` |

---

## 5. 接口路径与 UI 槽位（仅在冲突或 dsh 版本差异时改）★

| 文件 | 内容 | 说明 |
|---|---|---|
| `lib/optimizer.js` | `ROUTE_PATH = '/api/prompt-optimizer/optimize'` | Host HTTP 路由；与其他插件冲突时改这里 |
| `client.js` | `const API = '/api/prompt-optimizer/optimize'` | **必须与 `ROUTE_PATH` 保持一致** |
| `client.js` | `ctx.slots.inject(...)` 的 4 个槽位名 | 仅在 dsh UI 槽位变更时调整：`conversation.chat.selection-actions`、`conversation.chat.user-actions`、`conversation.input.left`、`conversation.input.overlay` |

---

## 6. 外观与文案（可选）★

- `icon.svg`：输入区圆形图标按钮的图案（当前为「准星刻度」纯图案，可替换为自己的 SVG）。
- `client.js` 中图标按钮的 `<svg>` 内联片段：与 `icon.svg` 对应，修改图标时两处同步。
- `locale/zh.json`、`locale/en.json`：插件市场/管理页展示的标题与说明文案。
- `docs/DETAIL.zh.md`、`docs/preview.svg`：插件详情页说明与预览图。

---

## 7. 安装后验证 ★

```powershell
# PowerShell（Windows）
powershell -ExecutionPolicy Bypass -File ./scripts/install.ps1

# 或 Git Bash / macOS / Linux
bash ./scripts/install.sh

# 自检（不依赖真实 dsh 运行时）
npm run check
npm test
npm run verify
```

安装脚本执行后会提示重启 dsh 并刷新对话页面。若安装后无入口，先跑 `npm run verify` 并查看 `log: true` 下的调试日志。
