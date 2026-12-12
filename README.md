# Wisdom Roundtable · 智慧圆桌

一个本机运行的多 Agent 讨论工作台。使用自己的账号或本地模型，不需要原 OA、账号数据库或项目会话。

## 操作 Demo

以「周末只有一天，怎样才能放松？」为例。先选三个 AI 并测首响，各席提出留在家、去郊外、约朋友三种意见。其他席位追问赶路和社交成本，一席因此把远行改成了就近散步。最后在会议记录中查看答案、分歧，下载 Markdown 纪要。图中发言是演示内容。

![三席圆桌操作 Demo](public/roundtable-example.png)

[查看完整讨论流程图](public/roundtable-flow.svg) · [查看适用场景](public/roundtable-guide.svg)

## 可以用来讨论什么

| 场景 | 可以直接输入的议题 |
| --- | --- |
| 产品决策 | 下周只能改一处小游戏的新手体验，请比较缩短教程、增加即时反馈和给出试玩目标。 |
| 内容创作 | 这个故事结尾应该揭露真相还是保留悬念？从人物动机和读者体验分别质疑。 |
| 日常取舍 | 周末只有一天，想放松也想换换心情，怎样安排最合适？ |

## 启动

使用 Node.js 24 和 npm。在仓库根目录执行以下命令。

~~~sh
npm ci
npm start
~~~

浏览器打开 http://127.0.0.1:3220 。使用 PORT 环境变量可换端口。只监听本机，只启动一个实例。首次安装需要网络。按 Ctrl+C 关闭。会议信息存入 data/roundtable.db，重启后可在历史记录手动继续。

## 配置参会者

- Codex 使用本机已授权的 app-server。需要 codex 在 PATH 中或设置 CODEX_EXECUTABLE，并准备 ~/.codex/config.toml 与可用 Python 3。无法验证只读沙箱时会拒绝调用。
- Cursor 使用已授权的 Agent SDK。Auto 由平台选模，目录可见的模型可能受地区和账户限制。
- Gemini 和 DeepSeek 直连分别使用环境变量 GEMINI_API_KEY 和 DEEPSEEK_API_KEY。密钥在启动服务的进程环境中提供，请勿写入前端或提交到仓库。
- 自定义平台可在「参会席位 → 添加 AI」注册兼容接口或选择已安装的插件。也可以复制 config/roundtable.example.json 为 config/roundtable.local.json，修改后刷新网页。每行配置的 id 就是平台下拉框中的名称。示例内容如下。

~~~json
[
  {"id":"本机模型","url":"http://127.0.0.1:11434/v1"},
  {"id":"团队网关","url":"https://ai.example.org/v1","keyEnv":"TEAM_AI_KEY","models":["team/model-a"]},
  {"id":"自有助手","plugin":"example.mjs"}
]
~~~

url 是接口根地址。兼容服务应支持 GET /models 返回 data 数组，每项有 id。不能列目录时可用 models 后备列表或手填 ID。POST /chat/completions 发送 model、messages、stream=true，可返回 SSE 或标准 JSON 回复。只允许 HTTPS 或回环地址 HTTP。不要配置不信任的地址。

原生 SDK、CLI 或其他协议可在 plugins 下实现独立 .mjs。参考 plugins/example.mjs，它对接由 AGENT_URL 指定的自有服务，示例并非在线账号。导出 models(signal) 返回模型 ID 数组，reply({model,prompt,signal,first}) 返回 {text,actual}。收到第一段可见文字时调用 first()，遵守 signal 卸载连接或子进程。禁止把用户输入拼成 shell 命令。插件与本机进程同权限，仅使用自己审查过的插件。自行限制第三方 Agent 的工具权限。专有平台没有统一的自动发现协议。

## 操作与限制

1. 选择平台和模型，点击测试。测试会消耗额度，仅发送 OK 测试请求，不会发送议题。首响计入连接和启动开销，没有增量事件时按首条完整文本计算。
2. 30 分钟内勾选 2 到 12 席，输入议题并确认。首个勾选行按列表顺序担任主持。多席可使用同一平台。讨论会发送议题、补充及前轮发言给所选平台。匿名代号不保证内容本身不泄露身份，请自行去除敏感信息。
3. 每席独立回答、交叉质疑、主持整理、回应评分、主持纪要。超时按整次回复计，超时或无有效回复会离席，主持顺延。剩余不足两席提前总结。无有效主持时按原文归档，无发言则暂停。评分不代表事实正确。
4. 通过会议记录查看各阶段、离席原因和下载纪要。讨论面板每两秒更新，显示完整发言，不逐字直播。

## 复用与验证

### 嵌入现有 React 前端

复制 React 组件和配套样式，安装 react、react-dom 与 lucide-react。把 public 的图移到宿主站点的静态目录，并将同源 /api/roundtable 路由转发到本项目的服务端。在 Next.js 中可以参考组件顶部的客户端声明。

~~~tsx
import Roundtable from './Roundtable';
import './base.css';
import './roundtable.css';

export default function RoundtablePage() {
  return <Roundtable />;
}
~~~

组件不依赖 Next.js 的路由或原 OA 的全局状态。宿主已有设计系统时，可以沿用 roundtable.css，并用自己的按钮、背景等样式替换 base.css。

### 后端与数据

server.ts 展示了 Fastify、SQLite、后台调度和前端构建的组合方式。请勿把这个单用户服务直接暴露到公网。

~~~sh
npm run typecheck
npm test
~~~

测试使用临时本机服务，覆盖两种扩展方式、模型目录、测试、选席、讨论纪要、离席、主持接替和无主持归档。真实模型需要各自的凭据和平台验证。分享前排除 data、node_modules、私有插件、环境变量文件及本机配置。仓库许可请由发布者决定。
