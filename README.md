# Agent 额度小组件

把 **Claude**、**Gemini（Antigravity）** 和 **ChatGPT（Codex）** 的剩余额度，做成苹果电量小组件那样的圆环，贴在 Mac 桌面上。

![效果图](docs/screenshot.png)

- 在 Claude 桌面版、Claude Code、Antigravity 里聊天，圆环会自动更新，不用开着终端
- 每个圆环下面显示多久后重置
- 剩余不到 20% 时圆环变红
- 开机自动启动；拖动可以移动位置，右键可以“立即刷新”或“退出”

## 能显示什么

| 圆环 | 含义 |
| --- | --- |
| Mac | 电脑电量（充电时显示闪电） |
| Claude 5h | Claude 5 小时窗口的剩余额度 |
| Claude 7天 | Claude 每周额度的剩余 |
| Gemini 5h | Antigravity 里 Gemini 的 5 小时额度 |
| Gemini 周 | Antigravity 里 Gemini 的每周额度 |
| Codex 5h | Codex 的 5 小时额度（登录过 Codex 才显示） |
| Codex 周 | Codex 的每周额度（登录过 Codex 才显示；免费账号可能只有其中一个） |

## 使用前提（请先看这里）

- **macOS 14 或更高版本**
- **Claude 圆环**：需要 Claude **Pro / Max 订阅**，并且在 **Claude Code** 里登录过（终端里输入 `claude` 登录一次即可）。
  Claude 桌面版和 Claude Code 用的是同一份额度，所以桌面版里聊天也会算进去。
- **Gemini 圆环**：需要安装并登录 **Antigravity 应用**，用的时候应用要开着。
- **Codex 圆环**：用 ChatGPT 账号登录过 **Codex**（命令行 `codex` 或 Codex 应用都可以）。没登录就不显示这两个圆环。
  🧪 **实验功能**：作者还没用真实账号测过 Codex 额度接口。如果圆环一直不出现或数字不对，请运行下面「想看详细日志」里的命令，把输出贴到 GitHub Issues（输出里只有额度数字，没有登录令牌）。
- ⚠️ **用中转站、第三方 API key 的用户，额度圆环会一直显示“—”**。这个工具只支持官方订阅账号。
- 只用其中一家也可以，没用到的那一家会显示“—”。

## 安装（三步）

**第 1 步：装苹果命令行工具**（只需一次，已经装过的会提示 already installed）

打开“终端”应用，粘贴这行，回车，按弹窗提示安装：

```bash
xcode-select --install
```

**第 2 步：下载本项目**

点本页上方绿色的 **Code** 按钮 → **Download ZIP**，下载后双击解压，得到 `agent-widget-main` 文件夹。

> GitHub 打不开或下载慢，可以让朋友把压缩包发给你，效果一样。

**第 3 步：安装**

打开“终端”，粘贴下面这行回车（默认 ZIP 解压在“下载”文件夹里）：

```bash
cd ~/Downloads/agent-widget-main && bash install.sh
```

也可以直接双击文件夹里的 **`安装.command`**。如果提示“无法验证开发者”，点“完成”，然后打开 **系统设置 → 隐私与安全性**，往下滑找到它，点 **仍要打开**。

安装过程中会弹出：“security 想要访问钥匙串中的 Claude Code-credentials”，请点 **始终允许**（原因见下面「隐私」一节）。

装好后，桌面右上角会出现小组件。

## 常见问题

**圆环一直显示“—”**
- Claude：确认是官方 Pro/Max 订阅，并且在终端里运行过 `claude` 并登录。
- Gemini：确认 Antigravity 应用是开着的，并且已经登录。
- Codex 圆环不出现：确认用 ChatGPT 账号登录了 Codex（不是 API key 登录）。
- 右键小组件 →「立即刷新」，等几秒再看。

**Claude 圆环很久不动了**
Claude Code 的登录令牌隔一段时间会过期。在终端里打开一次 `claude`，令牌会自动续上，圆环一两分钟内就会恢复。

**多久更新一次？**
Claude 最多每 2 分钟查一次（太频繁会被限流），Gemini 大约每分钟一次。电脑睡眠时不会查。

**想看详细日志排查问题**

```bash
AGENT_WIDGET_DEBUG=1 python3 ~/.agent-widget/fetcher.py --force
```

**小组件挡住了别的东西**
用鼠标按住小组件拖到别的位置，位置会被记住。

## 隐私和原理

这个工具**不收集任何数据，也没有服务器**，所有东西都在你自己的电脑上。

- **Claude**：读取 Claude Code 存在钥匙串里的登录令牌，用它向 Anthropic 官方地址 `api.anthropic.com` 查询用量。令牌只在内存里用一次，不保存、不打印、不发给其他地方。
- **Codex**：读取 Codex 的登录信息（`~/.codex/auth.json`，或钥匙串里的 “Codex Auth”），向 OpenAI 官方地址 `chatgpt.com` 查询用量。只读，不刷新、不改写你的登录信息。令牌过期时打开一次 Codex 就会续上。
- **Gemini**：Antigravity 应用运行时会在本机开一个本地服务，小组件只连 `127.0.0.1`（你自己的电脑）去问额度，不对外发请求，也不读取你的 Google 账号令牌。
- **备用来源**：安装时会把 Claude Code 和 Antigravity 命令行版（`agy`）的状态栏接到本工具的采集脚本上。如果你原来设置过状态栏，原来的显示会保留；两个配置文件都会先备份，卸载时自动还原。

⚠️ 上面三个查询接口都是**非官方的**（没有公开文档），官方更新后可能失效。失效时小组件不会崩，会继续显示状态栏采集到的数据，等本项目更新即可。

全部代码都在本仓库里，可以自己检查：
- `Sources/main.swift` 小组件界面
- `scripts/fetcher.py` 主动查询额度
- `scripts/collector.py` 状态栏采集

## 卸载

```bash
cd ~/Downloads/agent-widget-main && bash uninstall.sh
```

或者双击 **`卸载.command`**。会删掉小组件和 `~/.agent-widget` 数据文件夹，并还原状态栏配置。

## 许可

MIT，随便用，保留署名即可。
