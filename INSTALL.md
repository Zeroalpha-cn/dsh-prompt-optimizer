# 安装、替换与卸载

## 推荐：一键安装 / 替换（先改环境参数）

1. 按 [`ENV-CHECKLIST.md`](./ENV-CHECKLIST.md) 修改 `scripts/install.ps1`（或 `install.sh`）顶部的 `$DSH_CLI`、`$PROFILE_NAME`、`$PLUGIN_DIR` 等变量。
2. 在 `dsh-prompt-optimizer/` 目录执行：

```powershell
# Windows PowerShell
powershell -ExecutionPolicy Bypass -File ./scripts/install.ps1
```

```bash
# Git Bash / macOS / Linux
bash ./scripts/install.sh
```

脚本会自动备份 profile 配置、移除旧插件、安装本包并做基础校验；随后**重启 dsh 并刷新对话页面**。详细替换流程见 [`REPLACE-GUIDE.md`](./REPLACE-GUIDE.md)。

## 手动安装

把本目录放到一个长期稳定的位置（不要放在临时下载目录），然后：

```bash
dsh plugin --profile desktop add "<本目录的绝对路径>"
dsh --profile desktop --dump-config | grep prompt-optimizer
```

Host 侧条目 `dsh-prompt-optimizer` 与 Client 侧 `dsh.client.platform: web` 应同时存在。出现以下任一入口即生效：

- 选中聊天文本后浮动条中的「优化提示词」；
- 用户消息操作行中的「优化」；
- 输入框左侧的圆形图标按钮（悬停提示「优化提示词」）。

## 自检

```bash
npm run check && npm test && npm run verify
```

## 卸载 / 回滚

```powershell
powershell -ExecutionPolicy Bypass -File ./scripts/uninstall.ps1 -RestoreBackup
```

或手动：

```bash
dsh plugin --profile desktop remove dsh-prompt-optimizer
```

卸载只移除插件本身，不改动任何会话记录或草稿。
