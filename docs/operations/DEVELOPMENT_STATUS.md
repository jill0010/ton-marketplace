# Freegment / TON Marketplace — 第一期协作开发台账

初始化：2026-12-19，本文件的初始冻结及初始状态保留。唯一 V4 整合候选：`feature/v4-consolidated`，不是正式发行分支。 原始业务起点 `4d9f496f15821e6bc50c2400d597eaa4d43db569`，原 17 条分支全部保留；`main` 不变。实际分支头须每次领取任务时读回。

本文件是稳定协作索引、初始任务状态和工作协议，GitHub Issue 是**实时任务状态与交接记录的唯一权威**，绝不以此文件的初始行替代 Issue 最新评论。产品规则以用户明确确认的版本为准。既有永久路线 [#7](https://github.com/jill0010/ton-marketplace/issues/7) S01–S10、原 R/P 系列编号、已有验收和开放阻断不变。W 编号仅为一期执行包，不重置旧编号。

**永久接管入口：[DEVELOPMENT_HANDOFF.md](DEVELOPMENT_HANDOFF.md)** — 当前断点、已确认决策/授权边界、环境策略、验收证据、下一步及七项交接格式。W01/W02 的历史初始化行不是当前状态；其后续结项由 #18/#20 及相应 PR 记录。每次新会话从本文件、根 `AGENTS.md`、接管入口及对应 Issue 最新状态恢复，再认领任务。

**2026-12-20 23:43 UTC+8 补充断点：** W03-B3 限定 Staging 探针实际清理与角色 A 独立后验 PASS，清理许可已消费，测试身份保留；[实时证据 #19](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7889631508) · [验收记录](W03_B3_STAGING_API_AUTH_PROBE_CLEANUP_READINESS.md)。W03 整体仍 OPEN；启动 P3/P4 源/依赖审查和隔离 DEV 候选开发，任何实际部署、根/员工授权、资金和 R/S 门禁保持 HOLD。初始表格保留，实时状态以 Issue 为准。

## 当前协作组织（业主 2026-12-22 确认）

仅开发角色 A 启用，B/C 预留；不增加 ChatGPT/GitHub 账号。普通隔离候选 PR：明确标记开发者技术自审、exact HEAD、19/19 强制CI、无重大缺陷/冲突/未解决讨论、最新基线、owner最终批准，逐次合并后 candidate CI。真实独立安全审查、签名与实际环境/资金授权保留，不伪造独立 GitHub review、不绕过 Ruleset #29991571 或执行门禁。[业主决策](https://github.com/jill0010/ton-marketplace/issues/7#issuecomment-7936926273)。#90/#91 业务候选已顺序合并，#89 真实安全审查 HOLD、未合入。历史三角色规划如下，非当前三账号在岗状态。

**W04 2026-12-22 后续状态：** [#92](https://github.com/jill0010/ton-marketplace/pull/92) 已合并、候选 `b9f003c38cc185e7fa1b9040f8244a66b38c0266` [push CI 51017155038](https://github.com/jill0010/ton-marketplace/actions/runs/51017155038) 19/19；列表/草稿/挂牌/改价/下架 API 与现后台候选已具备。续期、重新挂牌独立前向持久化切片在 [#23](https://github.com/jill0010/ton-marketplace/issues/23) 继续。续期及复牌独立新销售授权/最新确权、库存与 CAS；原商品、历史价格、库存占用和已付款订单保持。新 SQL 待 PR 实际强制 CI；其可信 proof provider/HTTP 与 UI 接入未完成。实际 Staging 增量安装、激活、LOGIN、HTTPS/后端部署、业务开放和资金仍需独立批准；#89 及 Bot HOLD。当前规则以业主 12 月 22 日恢复草稿、独立挂牌及生命周期操作决策为准，下文历史经营记录保留。

**W04 续期/复牌下一断点：** [#93](https://github.com/jill0010/ton-marketplace/pull/93) 已合并，候选 `e006c100136802c8a3fa5f901be3f76741c103d4` [push CI 51020256666](https://github.com/jill0010/ton-marketplace/actions/runs/51020256666) 19/19。角色 A 新 API/UI 切片在 [#23](https://github.com/jill0010/ton-marketplace/issues/23) 复用独立 reviewer/proof/root、现后台生命周期操作，新增 proof-only route；实际 PG/全 CI 以新 PR 为准。最小 staging deployment/非资金验收见 [现 readiness](W04_PUBLISHED_REVISION_READINESS.md)，仅方案。保留原 exact 10 ACL activation 门禁，四前向增量需审批；身份/LOGIN/HTTPS/部署和实际五类管理验收另批，#89、Bot、可信 signer pin、公开交易、资金 HOLD。


**2026-12-22 W04 后续断点：** [#95](https://github.com/jill0010/ton-marketplace/pull/95) 已按业主 exact HEAD 合并，actual `b8d8e5ba5fcedb2b6ff19d6ab3b9fb0737083067` [push CI 51034550760](https://github.com/jill0010/ton-marketplace/actions/runs/51034550760) 19/19，PG17 增量四项专属 PASS；#89 仍独立 HOLD。业主确认正常客户与官方商品共用商城分类、搜索、排序、列表、详情、付款确认，不差异布局；官方后台权限/上传、独立钱包GRAM直收（固定 GRAM/实时USDT锚定）、费率、交付分离，普通客户原路径及旧单保护。角色 A 领取 [#23](https://github.com/jill0010/ton-marketplace/issues/23#issuecomment-7947651294) 最小 Staging 专用 /admin/products 构建（临时验收入口，最终接回现后台）：复用原 W04 UI/显式 native Auth/MFA/API，OFF仅HOLD，排除普通商城/Mini App/旧共享 auth/生产配置；本机合成构建四组及TS PASS，浏览器CI以新PR实际日志为准（本机实际二进制缺失）。[接入与统一集成验收合同](W04_PUBLISHED_REVISION_READINESS.md) · [业主拟任 signer 保管/独立核验方案](W04_TRUSTED_SIGNER_MINIMUM_PLAN.md)。无真实签发/迁移/权限/部署/交易，旧SQL/账本/资金/main不改；真实签发者/实际独立职责、正式Staging origin及真实操作均另批；本轮不阻塞普通业务、不重复历史实际验收。

## 三角色历史分工

三个 ChatGPT 会话均连接同一 GitHub 用户 `jill0010`；A/B/C 为用户指定的逻辑角色，不是 GitHub 独立身份。系统无法用 GitHub assignee 区分三会话，不能以同一个用户的 review 代替独立审核，也不能独立审查本人变更。若增加账号，明确新增角色/目录/权限；资金操作与独立签名、审核需实际独立责任主体和单独授权。

| 角色 | 主责 | 不得擅自修改 |
|---|---|---|
| A 总控/后端 | 整合与审查、数据/迁移、API、共享身份、资金路由、合约、发布门禁、台账 | 未授权真实部署/交易；未经协调改 B/C 专属界面 |
| B 用户端 | 商城、详情与付款确认 UI、个人中心、Mini App、前端回归 | 数据库、API 契约、合约、后台 UI、Bot |
| C 运营后台/Bot | AdminCenter/商品及交付界面、双 Bot、任务提醒、运营界面 | 数据库迁移、认证/付款/退款核心、合约、B 专属用户端 |
| A + B/C | 共享组件、翻译字典、路由、package/lock、配置、测试脚本、CI、API 契约 | 发现交叉文件先在 Issue 协调，由 A 明确本次唯一写者；不同时编辑 |

归属是协作边界，不是安全授权；一个工作包一个主责角色，W11 A 后端主责、C 界面协作，W13/W14 A 总控，B/C 交叉测试。B/C 初期只读审查，暂不编码。

## 一期任务索引（14 个）

| W01 | [统一开发基线与旧分支整合 (#18)](https://github.com/jill0010/ton-marketplace/issues/18) | A | 进行中（候选分支已建立） | 无 |
| W02 | [候选分支 CI、环境清单与部署基线 (#20)](https://github.com/jill0010/ton-marketplace/issues/20) | A | 等待 W01 整合方案 | W01 |
| W03 | [统一身份、根管理员与授权员工权限 (#19)](https://github.com/jill0010/ton-marketplace/issues/19) | A | 闭合安装已验收；激活 HOLD | W01/W02 |
| W04 | [六类官方商品统一数据、上传与挂牌 (#23)](https://github.com/jill0010/ton-marketplace/issues/23) | A | 开发中（#85 合并候选 CI 19/19、真实目标3 caller/10 grants/6 event预审通过；根/三个backend待激活，最小未签发激活候选与隔离证据见 #23；实际部署/五类上传/Bot/资金 HOLD） | W01/W03 |
| W05 | [官方收款钱包及独立售价内扣手续费 (#21)](https://github.com/jill0010/ton-marketplace/issues/21) | A | 待开发 | W03/W04 |
| W06 | [固定 GRAM 与实时 USDT 锚定价格 (#22)](https://github.com/jill0010/ton-marketplace/issues/22) | A | 待开发 | W04/W05 |
| W07 | [官方收款订单及实际到账核验 (#26)](https://github.com/jill0010/ton-marketplace/issues/26) | A | 待开发 | W03–W06 |
| W08 | [六类商品统一详情与购买页面 (#25)](https://github.com/jill0010/ton-marketplace/issues/25) | B | 可开始只读审查；编码等待 W01/W02 与 API 契约 | W01/W02，W04/W06/W07 接口 |
| W09 | [官方商品后台管理与实际交付中心 (#24)](https://github.com/jill0010/ton-marketplace/issues/24) | C | 可开始只读审查；编码等待 W01/W02 与 API 契约 | W01/W02，W03/W04/W07 接口 |
| W10 | [双 Bot 通知、人工交付提醒与升级 (#29)](https://github.com/jill0010/ton-marketplace/issues/29) | C | 待开发 | W07/W09 |
| W11 | [官方全额退款、账务与异常处理 (#27)](https://github.com/jill0010/ton-marketplace/issues/27) | A（后端主责）/ C（后台界面） | 待开发 | W07/W09/W10 |
| W12 | [网页与移动端全流程回归 (#28)](https://github.com/jill0010/ton-marketplace/issues/28) | B | 待开发 | W08/W09/W10/W11 |
| W13 | [隔离环境、独立安全与资金路径验收 (#30)](https://github.com/jill0010/ton-marketplace/issues/30) | A 主责，B/C 交叉测试 | 验收门禁 | W01–W12 |
| W14 | [受控真实订单试运营与正式经营验收 (#31)](https://github.com/jill0010/ton-marketplace/issues/31) | A 主责，B/C 配合 | 阻塞：等待 W13 和正式授权 | W13 |

初始化三个入口（历史，当前领取按接管入口与最新 Issue）：**A [W01 #18](https://github.com/jill0010/ton-marketplace/issues/18)**；**B [W08 #25](https://github.com/jill0010/ton-marketplace/issues/25)** 只读差异清单；**C [W09 #24](https://github.com/jill0010/ton-marketplace/issues/24)** 只读复用/缺口清单。其他任务按依赖解锁。十四个任务完成不等于自动上市；上线须验收与明确批准。

## 每次启动会话（必须先读最新 Issue）

1. 告知本次逻辑角色 A/B/C（不能从同一 GitHub 登录名推断）。读取本文件、对应 Issue 全部最新评论、相关文件与依赖状态；确认是同一仓库。
2. 领取前由 A 对重叠任务协调。在 Issue 评论：`[领取][角色 A/B/C][Wxx]`、会话/可识别短代号、UTC 时间、当前候选 SHA、预计文件/目录和依赖。刷新 Issue，若已有未释放领取或改动范围重叠，停下协商；评论是人工协调机制，不是原子锁。
3. 从最新已通过门禁的候选提交建立短期任务分支，如 `work/p1-w08-b-product-detail`； W01 未结项时，仅 A 在单独工作分支开展整合方案，B/C 仅只读审查。不得直接推 main、强制推送、删除历史分支或更改别人的工作分支。
4. 先冻结接口和文件范围。一个任务一个主责，必要时分小 PR；PR base 统一 `feature/v4-consolidated`，描述关联 Issue、基线 SHA、范围、验收证据、部署影响、回退方法、已知缺口。PR 评审前重新以最新候选为基线检查冲突。A 统一审核合并；同账号交叉检查不代表 GitHub 强制独立 review。
5. 更新 Issue：`[交接][角色][Wxx]`、状态（待领取/进行中/等待依赖/待审核/验收通过/阻塞）、当前 SHA、PR、实际测试命令和结果、证据、遗留问题、下一步。仅验收通过后关闭；合并、CI 成功、部署、真实订单、公开放行是不同状态。禁止在评论、文档和日志公开密钥、个人信息、未脱敏财务或签名凭据。
6. 共享台账/任务索引仅 A 经 PR 更新（减少冲突）；实时进度通过 Issue 评论/关闭状态查看。新增账号读本文件并由 A 指明独占范围，禁止另建永久并行主线。

## 统一工作基线：初始冻结输入（2026-12-19）

| `architecture/unified-trading-v1` | `18d5ab2e72ce6f8c79b1f4f944155934b9bf09e4` | 保留历史，W01 核查归属与差异 |
| `feature/marketplace-v2-purchase-settlement` | `dc6a9b884308e4cebd724a98053fca438b0acdca` | 保留历史，W01 核查归属与差异 |
| `feature/reserve-refund-v3-audit` | `827817e4a4aafd5320423c2e351edd1eceb9dc64` | 保留历史，W01 核查归属与差异 |
| `feature/v4-listing-lifecycle` | `9aaf50b78cb0443d82b6b6382d35522ebe467239` | 独立合约候选（#15） |
| `feature/v4-nft-auction` | `2609d3c54b70a924883ec57c6209ac698c2f25f2` | 保留历史，W01 核查归属与差异 |
| `feature/v4-smart-bot` | `43b67bce37bf676b3b0d25f9d0c92d0aad2bb9a5` | 保留历史，W01 核查归属与差异 |
| `feature/v4-unified` | `4d9f496f15821e6bc50c2400d597eaa4d43db569` | 候选初始基准 |
| `fix/channel-testnet-historical-locator` | `e003f685a5658e197249ea6c7cfd33357c9dc90a` | 保留历史，W01 核查归属与差异 |
| `fix/s07-proof-evidence-20261115` | `59bd9f30830f80e7394bb15907ee7f5250114818` | 保留历史，W01 核查归属与差异 |
| `main` | `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5` | 运营基准，保留独有变更 |
| `master` | `34e0325fcb5d05ad614ffe9356e03723a316dae5` | 保留历史，W01 核查归属与差异 |
| `r5-w5-identity-only` | `0907a22c6ded1e7518b0bc235b141709c84b117e` | 安全成果整合源 |
| `release/v3-format-readiness` | `4d97607a6bd22494e105852a3c375fc905a9d219` | 保留历史，W01 核查归属与差异 |
| `release/v3-integration` | `926a7eb0876502f0697ea102ca2af6b8ec20ee29` | 保留历史，W01 核查归属与差异 |
| `s07-09-workflow-only` | `b5c7c35b132e5c345f6284537b5541ed013d7234` | 保留历史，W01 核查归属与差异 |
| `s09-relist-svip662` | `bdf659dc5c97ea019adb845b80d6a7fbbeecf727` | 保留历史，W01 核查归属与差异 |
| `validation/nfte-v2-escrow-ci-20261103` | `b232908d284794b3dcb7fc04f0d76c18a8e7c0a6` | 保留历史，W01 核查归属与差异 |

W01 先从候选起点开展三方差异及迁移审查；保留 main 独有运行变化，吸收 R6 已验证成果，独立评估 #15，核查 #4/#6 和 #3/#8/#9/#12/#13。禁止按 ahead/behind 数量判定可删或可无条件合并。实际合并、冲突解决、测试与版本映射另行由 W01/W02 记录。

## 第一期经营边界

- 六类官方商品同普通客户商品页面及购买体验，单独收款钱包（六类共用）、实际仅 GRAM、固定 GRAM 或实时 USDT 锚定、官方独立费率 0%–5% 默认0% 且售价内扣；不使用客户合约收款、不自动内部划款；旧单保持原配置。
- 所有者明确纠偏（2026-12-21，#23/#80）：官方商品上传即原子挂牌，单/批任何核验失败整批回滚。无人工图片、多图、独立草稿、手动库存预约或二次挂牌；用户名/+888 仅文本，群组/频道/Bot 不展示头像，礼物使用对应链上 NFT 官方动画。保留可信服务端确权、销售授权、库存与版本门禁，Bot 确权单独 HOLD。详情与普通商品一致；资金及真实激活另行审批。
- 根管理员授权指定员工真实交付后点击交付；从到账确认起预计1–100分钟，60分钟提醒、100分钟升级，不自动退款或恢复上架。未真实交付可申请退款；审批、原实收 GRAM 全额原路退款、真实核验及手续费冲销。具体报价时效、证据最低要求和异常退款细则待明确，不能自行决定。
- 原 V3 已验收业务历史与在途交易保留，核验实际环境，不扩大原放行范围。新客户交易、拍卖等未获门禁的资金业务继续关闭。任何生产部署、真实订单试点、放款或钱包更换须获得明确授权并完成实际放行条件。
- W02 需适配候选分支 CI：当前关键构建/合约检查的既有 push 分支过滤器未覆盖新分支；不得通过重新运行历史一次性交易、签名或部署工作流获得“通过”。先核查 CI 触发器与环境隔离，W13/W14 另行验收。初始化时未配置强制分支保护；A 在合适权限下另行审查规则，不能因共用身份伪造独立审批。

## 历史初始化指令（当前接管使用 DEVELOPMENT_HANDOFF.md 中通用指令）

- A：你是 TON Marketplace 角色 A。读取 feature/v4-consolidated 分支 docs/operations/DEVELOPMENT_STATUS.md 及 W01 #18 的最新 Issue 评论，按协议领取任务；先完成三方差异、冲突、迁移和版本整合方案。不得直接修改 main 或改变生产资金配置。
- B：你是角色 B。读取相同台账及 W08 #25，先做六类官方与普通商品同详情、购买页面差异的只读审查，返回复用方案与验收清单到 Issue；未解锁前不编码、不触发真实支付。
- C：你是角色 C。读取相同台账及 W09 #24，先做商品后台、人工订单、Premium 交付与双 Bot 的只读复用盘点，返回缺口、接口依赖与验收清单到 Issue；未解锁前不编码、不改变生产配置。


