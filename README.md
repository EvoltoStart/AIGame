# 谁是卧底 AI 版

一个 Web 端单人《谁是卧底》AI 聊天游戏。当前版本包含：

- 1 个真人玩家 + 3 个 AI 玩家
- 随机分配平民词、卧底词和身份
- 发言、讨论、投票、淘汰、胜负判断
- 游戏结束后公开身份和词牌
- 支持 Mock AI 和 OpenAI-compatible 真实模型接入

## 环境要求

建议使用：

```bash
node -v
npm -v
```

推荐版本：

```text
Node.js 22+
npm 10+
```

## 本地运行

进入项目目录：

```bash
cd C:\Users\21712\Desktop\xxx\chat
```

安装依赖：

```bash
npm install
```

启动开发服务：

```bash
npm run dev
```

启动后打开：

```text
http://localhost:5173/
```

后端默认地址：

```text
http://localhost:8787
```

## 接入真实 AI

默认使用 `MockAIProvider`，不需要 API Key。要启用真实模型，可以在项目根目录新建 `.env.local`：

```text
AI_PROVIDER=openai
OPENAI_API_KEY=你的 API Key
OPENAI_BASE_URL=https://api.liandanxia.io
OPENAI_MODEL=Qwen3.5 35B A3B
AI_TIMEOUT_MS=20000
```

也可以在启动前用 PowerShell 配置环境变量：

```powershell
$env:AI_PROVIDER="openai"
$env:OPENAI_API_KEY="你的 API Key"
$env:OPENAI_BASE_URL="https://api.liandanxia.io"
$env:OPENAI_MODEL="Qwen3.5 35B A3B"
npm run dev
```

支持按阶段指定不同模型：

```powershell
$env:AI_PROVIDER="openai"
$env:OPENAI_API_KEY="你的 API Key"
$env:OPENAI_BASE_URL="https://api.liandanxia.io"
$env:OPENAI_SPEECH_MODEL="Qwen3.5 35B A3B"
$env:OPENAI_DISCUSSION_MODEL="Qwen3.5 35B A3B"
$env:OPENAI_VOTE_MODEL="Qwen3.5 35B A3B"
$env:AI_TIMEOUT_MS="20000"
npm run dev
```

如果使用 OpenAI-compatible 服务或代理，可以配置：

```powershell
$env:OPENAI_BASE_URL="https://api.liandanxia.io"
```

核心接入文件：

```text
server/ai/ai-provider.ts
server/ai/openai-ai-provider.ts
server/ai/ai-prompts.ts
server/ai/ai-orchestrator.service.ts
server/ai/ai-config.ts
server/index.ts
```

## AI 安全边界

真实 AI 输出不会被直接信任：

- 发言和讨论会被清洗、限制 80 字以内
- 禁止直接出现平民词或卧底词
- 第一轮禁止颜色、用途、类别、具体场景、人群、味道、材质或功能等过强提示
- 投票只接受候选玩家 ID，非法返回会降级为可用候选人
- AI 请求失败、超时或输出不合规时，游戏会使用兜底文案继续推进

## 构建和检查

类型检查：

```bash
npm run check
```

AI 边界测试：

```bash
npm test
```

生产构建：

```bash
npm run build
```
