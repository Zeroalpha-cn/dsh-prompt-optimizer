# 替换现有提示词优化插件 · 操作指南

适用于用本包替换 dsh 中已安装的提示词优化插件（无论旧插件是同名 `dsh-prompt-optimizer` 还是其他包名）。

---

## 0. 先确认当前环境

```powershell
# 查看当前 profile 的插件清单与 bundle 列表
dsh --profile desktop --dump-config
```

在 `~/.dsh/profiles/<profile>/package.json` 中查看：
- `dependencies` 里是否已存在 `dsh-prompt-optimizer` 或其他优化类插件；
- `dsh.profile.bundles` 里是否已包含对应 bundle 名。

如果旧插件是**另一个包名**（例如 `some-prompt-optimizer`），记下该包名，替换前需要移除它，避免两个插件同时注册优化入口造成冲突。

---

## 1. 解压并修改环境参数

1. 解压 `dsh-prompt-optimizer-delivery.zip`，得到 `dsh-prompt-optimizer/`，放到长期稳定的目录。
2. 按 [`ENV-CHECKLIST.md`](./ENV-CHECKLIST.md) 核对并修改：
   - `scripts/install.ps1`（或 `install.sh`）顶部的 `$DSH_CLI`、`$PROFILE_NAME`、`$PLUGIN_DIR`、`$REMOVE_EXISTING`；
   - 若旧插件是其他包名，把 `$OLD_PLUGIN_ID` 设为该包名；
   - `cordis.patch.yml` 中的优化参数（通常保持默认即可）。

---

## 2. 一键替换（推荐）

在解压后的 `dsh-prompt-optimizer/` 目录执行：

```powershell
powershell -ExecutionPolicy Bypass -File ./scripts/install.ps1
```

脚本会自动完成：
1. 备份 profile 的 `package.json`、`pnpm-lock.yaml`、`cordis.patch.yml` 到 `~/.dsh/profiles/<profile>/.prompt-optimizer-backup-<timestamp>/`；
2. 移除同名旧插件（以及指定的 `$OLD_PLUGIN_ID`）；
3. 以 `link:<插件目录>` 方式安装本包，并确认 bundle 已加入 `dsh.profile.bundles`；
4. 输出自检结果与重启提示。

然后**重启 dsh 并刷新对话页面**，出现以下任一入口即生效：
- 选中聊天文本 → 浮动条「优化提示词」；
- 用户消息操作行 →「优化」；
- 输入框左侧 → 圆形图标按钮（悬停提示「优化提示词」）。

---

## 3. 手动替换（可选）

如果不想运行脚本，按下列命令逐步执行：

```bash
# 1) 备份
cp ~/.dsh/profiles/desktop/package.json ~/.dsh/profiles/desktop/package.json.bak
cp ~/.dsh/profiles/desktop/cordis.patch.yml ~/.dsh/profiles/desktop/cordis.patch.yml.bak

# 2) 移除旧插件
dsh plugin --profile desktop remove dsh-prompt-optimizer

# 3) 安装本包（路径换成你的实际解压位置）
dsh plugin --profile desktop add "E:/path/to/dsh-prompt-optimizer"

# 4) 自检
npm run check && npm test && npm run verify
```

---

## 4. 效果与性能调优

本包默认与当前助手的处理方式对齐：

- **推理强度不降级**（`reasoningEffort: auto`），保证优化质量；若嫌慢，可在 `cordis.patch.yml` 改为 `low` 或 `lowest`。
- **模型跟随当前会话**（`routePriority: session`），需要固定模型时设 `routePriority: config` 并成对填写 `provider` / `model`。
- **上下文仅取最近 12 条真实用户/助手文本**，不写入会话日志；可通过 `maxContextMessages` 等参数调整。
- **优化标准**写在 `lib/optimizer.js` 的 `SYSTEM_PROMPT` 与用户侧改写模板（提示词工程范式，对齐 WorkBuddy enhance-prompt），也可在 `cordis.patch.yml` 的 `systemPrompt` 中整体覆盖。

修改 `cordis.patch.yml` 后需重启 dsh 生效（不需要重新安装）。

---

## 5. 回滚

```powershell
powershell -ExecutionPolicy Bypass -File ./scripts/uninstall.ps1 -RestoreBackup
```

或手动把第 2 步备份的 `package.json` / `pnpm-lock.yaml` / `cordis.patch.yml` 复制回 `~/.dsh/profiles/<profile>/`，再执行：

```bash
dsh plugin --profile desktop remove dsh-prompt-optimizer
```

卸载/回滚只影响插件本身，不改动任何会话记录或草稿。
