# MCP Grader 上线与目录提交指南

> 目标：把 MCP Grader 部署到 Cloudflare Workers，并提交到官方 MCP Registry、Glama、PulseMCP、mcp.so、Claude Connectors Directory，最后发到 r/mcp。
> 更新时间：2026-12-26

## 当前上线状态（2026-12-26）

| 项目 | 状态 |
|---|---|
| Cloudflare Workers 部署 | ✅ https://mcp-grader.yunqi-studyroom-9f3a.workers.dev （KV 已绑定） |
| MCP 端点 | ✅ https://mcp-grader.yunqi-studyroom-9f3a.workers.dev/mcp |
| 隐私政策 | ✅ https://mcp-grader.yunqi-studyroom-9f3a.workers.dev/privacy |
| GitHub 公开仓库 | ✅ https://github.com/UPkZ9bC2K8MEvghe/mcp-grader |
| 官方 MCP Registry | ✅ 已发布 `io.github.UPkZ9bC2K8MEvghe/mcp-grader@0.1.0`（active） |
| PulseMCP | ⏳ 等待自动同步（无需操作） |
| Glama | ✅ 已自动收录 connector：https://glama.ai/mcp/connectors/io.github.UPkZ9bC2K8MEvghe/mcp-grader （Claim 可选，需 GitHub 登录） |
| mcpservers.org | ✅ 已提交免费收录（页面提示 Submission Successful，2 周内审核） |
| awesome-remote-mcp-servers | ⏳ 已提 PR：https://github.com/punkpeye/awesome-remote-mcp-servers/pull/10325 （等 CI/维护者审核） |
| mcp.so | ⬜ **已改付费**：Standard $69 / Launch Boost $99（跳过） |
| MCP Market | ⬜ **已改付费**：$29 一次性（提交后跳 Stripe，跳过） |
| MCP Hunter / Smithery | ⬜ 需 GitHub/Google 登录，未做 |
| ModelScope MCP 广场 | ✅ 已创建：https://www.modelscope.cn/mcp/servers/heihei1234/mcp-grader （Local 标签；部署检测结果：不可部署（workers.dev 国内不可达，无 Hosted 标签）；待 npm 发布 stdio 版后改用 STDIO 配置由魔搭托管） |
| Claude Connectors Directory | ⬜ 需付费 Claude 计划登录 `claude.ai/directory/manage` 提交 |
| r/mcp | ⬜ 需 Reddit 账号发帖（首页 pricing/waitlist 区块已隐藏） |

> 注：`*.workers.dev` 在中国大陆网络通常被 DNS 污染无法直连；海外（Claude、Registry、Glama、Reddit 等）访问正常。如需国内访问，可在 Cloudflare 绑定自定义域名。

## 0. 前置：已经准备好的东西

| 内容 | 位置 |
|---|---|
| MCP 端点（Streamable HTTP 无状态 JSON-RPC） | `POST /mcp`（接入 `worker.mjs` 与 `server.mjs`） |
| 3 个只读工具（均带 `title` + `readOnlyHint`/`destructiveHint`） | `grade_mcp_server`、`get_grade_report`、`get_grading_rubric`（`src/mcpServer.mjs`） |
| 隐私政策页 | `public/privacy.html` → 线上 `/privacy` |
| 图标 | `public/icon.svg`（提交 Claude 前导出 512×512 PNG） |
| 官方 Registry 清单 | `server.json`（含占位符） |

验证：本地与 Workers 的 `/mcp` 均通过 `initialize` / `tools/list` / `tools/call`；用 MCP Grader 扫自己得 **96/100（A）**，0 issue，选择率 100%（3/3）。

### 上线前必须替换的占位符

1. `server.json`：`YOUR_GITHUB_USERNAME`、`YOUR_SUBDOMAIN`（两处 URL）
2. `public/privacy.html`：`hello@example.com` → 真实支持邮箱
3. `wrangler.jsonc`：`kv_namespaces[0].id` → `wrangler kv namespace create REPORTS` 生成的真实 id
4. `public/icon.svg` → 512×512 PNG（Claude 目录需要）

---

## 1. 部署 + 推 GitHub

```bash
cd mcp-grader
npx wrangler login
npx wrangler kv namespace create REPORTS   # 把输出 id 填进 wrangler.jsonc
npx wrangler deploy                        # 得到 https://mcp-grader.<子域>.workers.dev
```

部署后自检：

```bash
# 工具列表
curl -s -X POST https://mcp-grader.yunqi-studyroom-9f3a.workers.dev/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

# 自扫（应 ≥ 85 分）
npm run scan -- https://mcp-grader.yunqi-studyroom-9f3a.workers.dev/mcp --min-score=85
```

然后创建**公开的 GitHub 仓库**（加 MIT LICENSE，README 已就绪）并推送 —— Glama 靠它索引、Registry 的 `repository` 字段要填它、r/mcp 也需要它。

---

## 2. 官方 MCP Registry

流程：`validate → login → publish`，**无人工审核，即时生效**。

```bash
# 安装 mcp-publisher：
#   macOS/Linux: brew install mcp-publisher 或下载 releases 二进制
#   Windows: 在 WSL 中执行，或下载对应二进制
#   https://github.com/modelcontextprotocol/registry/releases

mcp-publisher validate server.json
mcp-publisher login github        # 设备码登录，自动获得 io.github.<用户名>/* 命名空间
mcp-publisher publish

# 验证
curl "https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.<用户名>/mcp-grader"
```

要点：

- `name` 为反向域名且恰好一个 `/`：`io.github.<用户名>/mcp-grader`
- `description` ≤ 100 字符；`version` 每次发布必须唯一（改版本号再发布）
- 仅 `remotes`（`type: "streamable-http"`）不需要 npm 包，也跳过包所有权校验
- 向后兼容更新用 semver；废弃用 `mcp-publisher status --status deprecated`
- **PulseMCP 会自动同步官方 Registry**，无需单独提交（可能延迟几天）

---

## 3. Glama

1. 用 GitHub 登录 glama.ai，搜索仓库名（Glama 自动抓取公开 GitHub 仓库）
2. 在 server 页面点 **Claim** 认领，补全描述、分类、连接方式（远程 endpoint）
3. 确保 README 含安装、连接、安全说明（Glama 会评 license / quality / maintenance）

---

## 4. mcp.so（2026-12 起收费）

1. 打开 `https://mcp.so/submit?type=remote-server`（或 `/submit?type=server` 填 GitHub 仓库）
2. 填 Repository URL（`https://github.com/UPkZ9bC2K8MEvghe/mcp-grader`），会自动读取 README
3. 选择套餐并付款：
   - Standard Listing **$69** 一次性：即时发布 + Verified 徽章 + dofollow 链接
   - Launch Boost **$99**：额外 Featured 徽章 + 首页池 + 更高排名
4. 是否值得付费需自行决定；官方 Registry + Glama + PulseMCP + Claude Directory 均为免费渠道

---

---

## 免费目录补充清单（不花钱）

| 目录 | 免费入口 | 说明 | 付费项（可跳过） |
|---|---|---|---|
| PulseMCP | 自动同步官方 Registry | 无需提交，等几天 | — |
| Glama | https://glama.ai/mcp/servers 搜 `mcp-grader` → Claim | 已被自动收录为 connector，Claim 需 GitHub 登录 | — |
| MCP Market | https://mcpmarket.com/submit | **已改为 $29 付费上架**（提交后跳 Stripe），跳过 | — |
| mcpservers.org | https://mcpservers.org/submit | ✅ 已提交免费审核（2 周内） | $39 加急可选 |
| MCP Hunter | https://mcp-hunter.com/submit | 需 GitHub/Google 登录，每周 10 个免费名额 | $19 featured 可选 |
| Smithery | https://smithery.ai | 需登录 | — |
| awesome-remote-mcp-servers | https://github.com/punkpeye/awesome-remote-mcp-servers 提 PR | ✅ 已提 PR #10325（需先有 Glama connector + 网站反链） | — |
| ModelScope MCP 广场 | https://www.modelscope.cn/mcp | ✅ 已用自定义创建提交（heihei1234/mcp-grader，StreamableHTTP 配置）；部署检测结果「不可部署」；待 npm 发布 stdio 版后改为 STDIO 配置可托管 | — |

> mcp.so 已改为付费（$69/$99），不做；Claude Directory 提交免费但需付费 Claude 计划账号。

## 5. Claude Connectors Directory

官方文档：`claude.com/docs/connectors/building/submission`

### 要求对照

| 要求 | 状态 |
|---|---|
| 远程 HTTPS MCP Server | ✅ Workers 部署后满足 |
| 认证：需操作账户用 OAuth 2.0；公开数据可无认证 | ✅ 公开数据、无认证 |
| 每个工具必须有 `title` + `readOnlyHint` 或 `destructiveHint` | ✅ 已加，Portal 会自动校验并标出缺失 |
| 先在 Claude 里当 custom connector 实测每个工具 | 提交前手动完成 |
| 材料：文档 URL、隐私政策 URL、支持邮箱、图标、名称（≤100）、一句话（≤200）、描述（≤2000）、1–5 分类、slug（**发布后不可改**） | 大部分已有，替换占位符 |
| 提交资格 | 官方文档：任意付费 Claude 计划；第三方文章提到可能需要 Team/Enterprise 组织 Owner 或 Directory 权限，以 Portal 实际为准 |

### 提交流程

1. 打开 `claude.ai/directory/manage` → **Submit new** → **MCP connector**
2. 共 10 步：Connection → Tools → Listing → Use cases → Company → Authentication → Data handling → Test & launch → Compliance（7 项确认）→ Review & submit
3. Connection：粘贴 `https://mcp-grader.yunqi-studyroom-9f3a.workers.dev/mcp`
4. Tools：从线上 server 自动同步，检查是否有缺 title/annotation 的告警
5. Listing 建议：
   - Name：`MCP Grader`
   - One-liner：`Grade any remote MCP server: scores, top fixes, selection test.`
   - Categories：Developer Tools / AI / Testing
   - Docs URL：GitHub README
   - Privacy URL：`https://mcp-grader.yunqi-studyroom-9f3a.workers.dev/privacy`
6. Authentication：无认证（No authentication）
7. Data handling：API 为你自己所有（your own API）
8. Test & launch：确认已逐个调用 `grade_mcp_server`、`get_grade_report`（传 `sample`）、`get_grading_rubric`

### 提交后

- 自动策略扫描 → 默认以 **Community connector** 批准 → 回 Portal 点 **Publish**
- 部分会进入人工复审（Reddit 案例约 20 天）；审核会真实连接、调用每个工具、检查描述是否像指令、隐私政策是否完整
- 常见拒绝：缺 annotations/title、隐私政策不完整、工具描述像指令或工具过宽、无文档、连接失败
- 催审：`mcp-review@anthropic.com`

---

## 6. 发 r/mcp

### 版规（2026-12 抓取，共 4 条）

1. **No waitlists** —— 必须完全上线后才能发，不能是 landing page / waitlist 公告
2. **No AI generated slop** —— 禁止 AI 生成腔内容，违者封禁
3. **No astroturfing** —— 必须明说是你做的，装路人会被永封
4. **Use showcase tag** —— 必须选 `Showcase` 标签表明作者身份

⚠️ 发帖前建议：首页有 “Join Pro waitlist” 区块，可能触碰规则 1 —— 先把它隐藏或只链接扫描器首页，强调“已完全上线、免费、无需注册”。

### 高赞帖共同点

第一人称 “I built…”；短段落 + 列表；说明解决什么问题、怎么用、免费；主动要反馈；不要只丢链接。

### 帖子草稿

> **Title**: I built a free MCP server that grades other MCP servers (tool descriptions, schemas, selection rate)
>
> **Flair**: Showcase
>
> I kept seeing MCP servers with tools like `search` and `get_data` and empty descriptions, so I built a small tool to grade them.
>
> How it works: paste any remote MCP URL → it fetches `tools/list` → gives a 0–100 score across 5 dimensions (clarity, schema, discovery, safety, token budget), 18 checks, a selection test, and concrete fixes. It's also an MCP server itself, so you can grade from Claude/Cursor.
>
> Examples:
> - My own /mcp endpoint: 96/100 (A)
> - A demo shop server with 4 sloppy tools: 69/100 (C), top issues: missing description, invalid `required`, generic names
>
> It's free, no signup: https://mcp-grader.yunqi-studyroom-9f3a.workers.dev  (add as custom connector: https://mcp-grader.yunqi-studyroom-9f3a.workers.dev/mcp ; source: https://github.com/UPkZ9bC2K8MEvghe/mcp-grader)
>
> I'd love feedback: what checks am I missing, and does the selection test match what you see in practice? (I built this — no affiliation with anyone else.)

发完重点盯评论区回答；可顺手同步发 **r/ClaudeAI**（[Showcase]）、**Show HN**、**Product Hunt**。

---

## 推荐顺序

1. 替换占位符 → `wrangler deploy` → 自扫 ≥85 分 → 推公开 GitHub
2. 官方 Registry 发布（即时）→ 等 PulseMCP 自动同步
3. Glama 认领
4. mcp.so 提交
5. Claude Directory 提交并 Publish
6. 完全上线后（先隐藏 waitlist 区块）发 r/mcp

## 上线前检查清单

- [ ] `server.json` 占位符全部替换
- [ ] `privacy.html` 邮箱替换、内容完整
- [ ] `wrangler.jsonc` 填真实 KV id
- [ ] `npx wrangler deploy` 成功，`/api/health`、`/mcp` 正常
- [ ] 自扫 ≥ 85 分
- [ ] GitHub 公开仓库已推送（含 LICENSE）
- [ ] icon 导出 512×512 PNG
- [ ] 在 Claude 里以 custom connector 逐个调用 3 个工具通过
- [ ] 首页 waitlist 区块已隐藏或调整

## 参考来源

- [Quickstart: Publish an MCP Server to the MCP Registry](https://modelcontextprotocol.io/registry/quickstart)
- [How to publish an MCP server to the official registry — Composio](https://composio.dev/content/how-to-publish-mcp-server)
- [Submit a connector to the directory — Claude.ai Docs](https://claude.com/docs/connectors/building/submission)
- [Publish to the directory — Claude.ai Docs](https://claude.com/docs/directory/publish)
- [Publishing an MCP server in the Claude Connectors — MCPJam](https://www.mcpjam.com/blog/publish-mcp-server-claude-connectors-directory)
- [Best MCP Directories and Registries in 2026 — Vaquill](https://www.vaquill.ai/blog/best-mcp-directories-and-registries)
- [MCP server marketplaces compared — MCP Hunter](https://mcp-hunter.com/docs/mcp-server-marketplaces)
- [r/mcp rules, stats, and what to post — Rankhog](https://rankhog.com/subreddits/mcp)
- [Anthropic approved my MCP server into the Claude directory — r/mcp](https://www.reddit.com/r/mcp/comments/1vana5k/anthropic_approved_my_mcp_server_into_the_claude/)
