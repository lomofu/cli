[English](README.md) · **简体中文**

# Lomo Fu

用一条 `lomo` 命令初始化新 Mac，或在多台 Mac 之间同步开发配置。

[安装](#安装) · [Agent 插件](#agent-插件) · [初始化](#初始化) · [同步](#同步) · [隐私](#隐私) · [版本发布](https://github.com/lomofu/cli/releases)

![JARVIS 的 Setup 和 Sync 菜单](docs/dashboard.png)

## 安装

先查看[安装脚本](install.sh)和[安装选项、升级与签名](docs/install.md)。安装器核对压缩包和可执行文件的 SHA-256，将单个二进制文件放入用户目录，保留原有 Shell 配置。支持 Apple 芯片和 Intel Mac，运行时无需 Bun、Node.js 或管理员权限。

```sh
curl -fsSL https://raw.githubusercontent.com/lomofu/cli/main/install.sh | sh
```

运行 `lomo`，如果尚未加入 PATH，可运行 `~/.local/bin/lomo`。输入私有仓库名，例如 `octocat/settings`。选择保存在 `~/.lomo/config.json`。

运行 `lomo upgrade` 将当前安装升级到最新稳定版，再用 `lomo --version` 查看版本。v1.0.1 用户先重新运行一次安装脚本，即可使用升级命令。

## Agent 插件

装好 Lomo 后，按使用的 Agent 选择下面一组命令，安装 [Lomo CLI 技能](plugins/lomo/skills/lomo-cli/SKILL.md)。从本地源码安装时，在仓库根目录将 `lomofu/cli` 换成 `"$PWD"`。

```sh
# Codex
codex plugin marketplace add lomofu/cli
codex plugin add lomo@lomofu

# Claude Code
claude plugin marketplace add lomofu/cli
claude plugin install lomo@lomofu
```

新开会话，试试「用 Lomo 在本地预览 Zed 配置」或「用 Lomo 只补齐缺失的 Zsh 文件」。Agent 可以直接检查工具、预览配置。初始化和同步需要交互式终端，技能会在安装工具、上传或写入配置前请你确认。

## 初始化

在新 Mac 中选 **Setup**，按 JARVIS 的提示完成三步。

1. 查看开发工具安装计划。已装 GitHub CLI 时，可选 **Settings only** 跳过工具安装。
2. 复用 GitHub 登录状态或通过 GitHub CLI 登录，确认目标仓库为私有且可访问。
3. 检查默认分支提供的七组标准配置，确认后只补齐缺失文件，保留已有文件。

工具模式优先复用 Homebrew。Apple 芯片可以按提示安装 Homebrew，可能需要管理员批准；Intel Mac 需预装。缺失的 Git、GitHub CLI、vfox、uv、eza 和 zoxide 由 Homebrew 安装。Oh My Zsh 可配合 Powerlevel10k、自动建议、语法高亮和补全使用。

Java、Go 和 Python 会保留已有 vfox 默认版本，否则复用已有版本或安装 JDK 25、Go 和 Python 3.14。安装 Node.js 会选择最新 LTS、设为 vfox 默认版本并安装 pnpm。取消恢复配置不会卸载已安装的工具。若中断，修复报错后重新进入 Setup。恢复 Zsh 后请打开新终端，必要时按 [vfox 指南](https://vfox.dev/)启用 Shell 集成。

## 同步

首次上传前通过 GitHub CLI 登录，创建带 README 的私有 GitHub 仓库。快照通过 `gh api` 读写，无需配置 Git 或 SSH。各台 Mac 使用同一个 `owner/name`。用 `lomo repo` 更换仓库，或用 `--repo owner/name` 仅对本次生效。

- **To GitHub** 上传选中的配置。有变化才创建 UTC 标签和 Release。
- **To Local** 下载配置，先备份即将被替换的文件。

默认组包括 Zed、Zsh、全局 Agent 配置、Skills、Codex、Claude Code 和 Ghostty。只显示来源端存在的组。按 `m` 可查看 Git、VS Code、vfox 版本、Gemini 和 OpenCode。

首页和 Sync 菜单用方向键移动，Enter 打开，Esc 返回。看到「Space pet JARVIS」时，按空格可以摸摸它。

在配置列表中，空格切换选项，`*` 全选或取消，Enter 进入预览。预览时输入 `d` 查看路径、`s` 选择技能或 `y` 确认，输入后按 Enter。直接按 Enter 取消。详情页用 ↑↓ 滚动，空格翻页，Esc 返回预览。

进度条按已完成的步骤或已校验的文件数推进。亮光往返移动时，表示总量未知。用 `NO_MOTION=1 lomo` 可以关闭动画。

[同步范围](docs/configuration.md#what-moves) · [恢复备份](docs/configuration.md#recover-a-file)

## 隐私

配置放在独立私有仓库。工具检查仓库身份和可见性，替换用户目录并遮盖已知凭据。**上传前仍需检查脱敏内容**，脚本、内网地址或特殊格式的凭据可能漏检。应用请单独登录，密钥交给凭据管理器。备份可能含原始凭据，务必妥善保管。Shell 配置和技能可以执行代码，仅从可信来源恢复。

## 开发和发布

在安装 Bun 1.3.1 的交互式终端中运行 `make dev` 或 `make`，按锁文件补齐依赖并从源码打开菜单。用 `make setup` 安装依赖，`make check` 检查类型并运行测试，`make build` 将 React 和 Ink 应用编译为 `dist/lomo`。测试只使用临时目录和模拟配置。

[发布流程](.github/workflows/release.yml)在 main 推送时检查代码，构建两个架构的签名包并发布版本。版本从 v1.0.0 起递增补丁号。若无较新提交，流程会将版本和安装器校验值快进到 main，发布后运行 `git pull --ff-only`。失败时在 Actions 中重新运行原任务。

[配置参考](docs/configuration.md) · [问题反馈](https://github.com/lomofu/cli/issues) · [MIT 许可](LICENSE)
