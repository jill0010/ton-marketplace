# TON Marketplace — 永久跨对话开发接管

**唯一 GitHub 仓库：** `jill0010/ton-marketplace` · **唯一候选线：** `feature/v4-consolidated`。本文件是跨对话滚动断点与操作入口，不是第二套总计划、实时数据库或执行许可证。适用于任何 ChatGPT 对话、模型、账号及人工贡献者，不依赖对话历史。最后快照：2026-12-21（UTC+8）；实时事实需重读 GitHub。

## 1. 统一事实来源（复用既有资料）

| 必读内容 | 权威位置 | 如何维护 |
| --- | --- | --- |
| 总开发计划 | [永久 S01–S10 路线](TON_MARKETPLACE_PERMANENT_ROADMAP.md) / [#7](https://github.com/jill0010/ton-marketplace/issues/7)；[一期 W01–W14 模块、角色和依赖](DEVELOPMENT_STATUS.md) | 保留 S/R/P/W 编号，重大范围或计划变化通过 PR 更新原文并登记相应 Issue |
| 实时进度和领取 | [W 任务索引](DEVELOPMENT_STATUS.md#一期任务索引14-个) 对应 Issue 最新评论、PR 和 Actions | 按事件实时登记；不把初始化表格当当前进度 |
| 最新接管断点 | 本文件第 2 节的最近核验快照 + [#7](https://github.com/jill0010/ton-marketplace/issues/7) 与当前任务 Issue 的最后交接 | 快照必须有日期、基线，A 在相关 PR 更新，Issue 即时补齐后续事件 |
| 技术/架构决策 | [统一交易架构](../architecture/UNIFIED_TRADING_ARCHITECTURE.md)、[共享安全架构](FREEGMENT_SHARED_SECURITY_ARCHITECTURE.md)、[身份权限契约](W03_A_IDENTITY_PERMISSION_CONTRACT.md)、[一期经营边界](DEVELOPMENT_STATUS.md#第一期经营边界) 与各 W Issue | 只更新真正变化的原规范，记录明确用户决策与影响；不覆盖旧验收 |
| 用户授权及安全红线 | 根 [AGENTS.md](../../AGENTS.md)、本文件第 4 节、任务 Issue/PR 的脱敏授权与消费记录 | 每次授予、撤回、失效、消耗或阻塞登记；历史记录不自动授权下一操作 |
| 环境配置规范 | [W02 基线](W02_CI_ENVIRONMENT_DEPLOYMENT_BASELINE.md)、[历史清单 JSON](W02_ENVIRONMENT_BASELINE.json)、[#20 最新环境决策](https://github.com/jill0010/ton-marketplace/issues/20#issuecomment-7886230463)、本文件第 3 节 | 历史采样保留，当前实测必须注明时间、环境与部署 SHA/未知项 |
| 测试与验收 | `docs/architecture/`、`docs/operations/`、`docs/evidence/`、`docs/security/`、相关 PR/CI 与 Issue 证据 | 每项只在对应实际范围记录 PASS/HOLD/FAIL/NOT RUN；私密证据不得上传仓库 |
| 下一阶段计划 | 本文件快照和当前 W Issue 的验收要求与最新交接 | 完成或新阻塞时同步任务 Issue；若计划实质变更，在对应 PR 更新规范 |

优先级：Git ref、PR merge 状态、Actions 检查和规则的实际读回决定代码/CI 状态；实际环境独立验收决定已部署/验收范围；任务 Issue 最后可核验交接决定实时任务状态；明确用户确认决定授权与产品范围。旧计划、历史快照、先前会话不能覆盖新证据或更严格门禁。状态冲突、缺少访问或证据时，记录 HOLD 并协调，不能猜测或擅自执行。

## 2. 最近核验断点（快照，后续以实际读回为准）

**2026-12-21 W04 实际最小闭合 PASS / 上传激活准备（最新）。** #84 merged `3573b6f61b09c5f38f2ab16e459e914e47aa0c7f`，[push 50809510796](https://github.com/jill0010/ton-marketplace/actions/runs/50809510796) 19/19，main 不变。owner 本机 22:54:17 UTC+8 单次真实 Staging 安装与独立只读后验 PASS，13表/26索引/5 guards/3 NOLOGIN/28函数/2 epoch，旧目录/业务/账本/原加密档保护、ACK，许可证已消费，证据 [#23](https://github.com/jill0010/ton-marketplace/issues/23#issuecomment-7916295428)。不重复恢复或历史验收。owner 批准 W04-Official-Upload-Activation-Readiness，发现历史固定 UID 后台阻塞目标新身份；仅 W04 flag true 的同一路径复用 panel/MFA、独立原生 session + 目标/origin/safe key 门禁，data-free check_access 复用原 P3 root 谓词，AAL2 独立服务端验证；旧 UID/旧业务不改、原安装 SQL 不改。新3组聚焦门禁及 TS PASS，实际新 PR/CI/合并以 #23 实时记录为准。最小激活/真实接入、三个专用 LOGIN、根成员/私有钱包控制证明、独立 reviewer、collection、provider、配置/部署及五类上传方案见 [原 W04 readiness](W04_OFFICIAL_PRODUCT_CLOSED_INSTALL_READINESS.md#最新断点w04-official-upload-activation-readiness2026-12-21)，实际权限/部署/数据/资金均另批；Bot/公开交易/checkout HOLD。未连接 Staging，不修改 main、生产资金、历史迁移账本。

**2026-12-21 W04 四依赖最小闭合（最新，下面为历史断点）。** #83 合并 `5a843c79716b1ac9b236c93ed2a94f95b95f00b8`，[候选 CI 50802899207](https://github.com/jill0010/ton-marketplace/actions/runs/50802899207) 19/19 attempt 1。前次只读目标证据：PG17、与 P4 同一绑定安装者/事件触发器、既有 products/P3/native 依赖满足，另四依赖表全部缺失；私有 namespace 状态未冻结。所有者批准 `W04-Minimal-Dependency-Closure` 离线，角色 A 在 [#23](https://github.com/jill0010/ton-marketplace/issues/23) 领取 `work/w04-minimal-dependency-closure`。复用七个固定源结构片段及原四 W04 SQL，生成显式依赖闭合 review（始终 ROLLBACK，SHA-256 `b248db976e03956f20a84e5bc136cef2190305b9f0cadd7a7dba08c35115f29c`），四新依赖 RLS/owner-only/全空，旧默认包不变。复用 PG17.12 fixture 合成 managed 权限隔离 9/9，默认 CI 加六组，不重做历史本机回归/P3/P4。不启用旧交易接口、collection seed、Bot/上传权限。R1/R2 和口令可用、无其他主动变更，但原恢复期限届满、没有现成 post-P4 恢复材料；下一步仅准备已验收 R2+必要 post-R2 增量的本机加密补充与隔离复现，真实捕获/恢复证据接受/安装/激活需独立批准，不建完整 R3。详见 [最小闭合与差量方案](W04_OFFICIAL_PRODUCT_CLOSED_INSTALL_READINESS.md#0-最新断点w04-minimal-dependency-closure2026-12-21)。精确新 PR CI/合并待 #23 最新记录；无 Staging 新连接、实际安装或资金操作，main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5`、历史迁移账本不变。

**2026-12-21 W04 最小闭合安装准备（最新）。** [#82](https://github.com/jill0010/ton-marketplace/pull/82) 所有者批准精确 HEAD `7685a492592b0ebcab0730f12c3dc70b5d8adaad`，[PR CI 50798079289](https://github.com/jill0010/ton-marketplace/actions/runs/50798079289) 19/19、clean，实际合并 `c543e4bb6b10c91e1a94bedfc2aad0460b00ac3b`；[push 50799632044](https://github.com/jill0010/ton-marketplace/actions/runs/50799632044) attempt1 17/19（既有 Auth SDK logout-race 意外 controller refresh 及汇总失败），所有者单独批准失败项一次重跑，attempt2 19/19，许可已消费。角色 A 在 [#23](https://github.com/jill0010/ton-marketplace/issues/23) 领取 `work/w04-minimal-closed-install-readiness`，复用 4 个 W04 已审 SQL、原闭合事务和 PostgreSQL 隔离 fixture，生成固定 hash、始终 ROLLBACK 的审查包＋最小前置/后验；新增聚焦 PG17.12 4/4（整体回滚、额外 ACL 失败回滚、合成提交独立后验、重装拒绝），现实 managed target 尚未查。五类真实单件/批次上传方案已准备，Bot HOLD；无新草稿、图片、预约、二次挂牌。真实安装有 4 个旧库存表触发器及 epoch 写入副作用，后续仅依独立目标差异/恢复/许可检验，不重做 P3/P4。原恢复期限 20:30 UTC+8 已到，不延长；无实际云端连接、权限激活、商品/资金写入、main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5` 或历史迁移变更。详见 [最小安装与五类验收](W04_OFFICIAL_PRODUCT_CLOSED_INSTALL_READINESS.md)；新 PR 精确 HEAD、CI、审批、真实操作单独许可见 #23，未审未合并。

**2026-12-21 W04 便捷录入与实际接入准备（最新，覆盖下方历史快照）。** [#81](https://github.com/jill0010/ton-marketplace/pull/81) 精确 HEAD `3c5204c2a4ac7c76981686f176e7332c749098d9` 经所有者批准，[PR CI 50793481624](https://github.com/jill0010/ton-marketplace/actions/runs/50793481624) 19/19，clean、规则 active strict，实际合并 `b5f99ba346c9dbe0b78508b36178fa450b786f03`，[push CI 50794841774](https://github.com/jill0010/ton-marketplace/actions/runs/50794841774) attempt1 19/19；main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5` 不变。A 领取 `work/w04-official-product-convenient-input`，与 C #24 协调；复用原单次上传，自动 root 门禁后精确只读 alias→canonical key（用户名/+888/公开频道群组来自已有审查；礼物来自确切已观察标识，缺失仅固定公开页明确 NFT 地址定位），最终 SQL 锁内比对 alias 与现时确权，混批失败整批回滚；无图、草稿、预约、二次发布，Bot HOLD。PG17.12 72 PASS 组，Node 61/61 (完整 W04 测试，包括 41 项运行/录入子集)，真实本机 TLS pg 双受限角色+合成 Auth/Telegram native alias lookup→mismatch zero→valid atomic batch PASS，聚焦 frontend TS、Deno route typecheck PASS；不等于真实环境验收。无新依赖、历史迁移或真实写入/设置/权限/生产资金；下一步精确 PR CI + owner 合并批准，然后仅在新的独立目标许可下做固定 W04 安装和闭合五类实际上传验收；不重做 P3/P4。详见 [集成方案](W04_OFFICIAL_PRODUCT_ADMIN_INTEGRATION_CANDIDATE.md)，[实时 #23](https://github.com/jill0010/ton-marketplace/issues/23)。

**2026-12-21 W04 后台单次上传运行接入（最新）。** 所有者批准 #80 HEAD `9b34cc9ac240a6e40c979dc81ef80213ed8e8781`，PR CI [50788029086](https://github.com/jill0010/ton-marketplace/actions/runs/50788029086) 19/19，合并 `a1d09dad16e5bc2b8bc6cfc05fdc9d65631b3b4a`，候选 [50789360919](https://github.com/jill0010/ton-marketplace/actions/runs/50789360919) 19/19 首次。A 领取 W04-Official-Product-Upload-Runtime，分支 work/w04-official-product-upload-runtime，#23/#24 协调唯一写者。补齐默认关闭的真实 Edge source + pin pg 8.23.1 TLS native pool、分离 upload/proof 登录、先鉴权再自动新鲜确权（现有私有授权、仅未挂牌 scope）后单业务原子事务；后台单按钮组件可用候选前端 build switch（默认原页；新模式无 legacy fallback），仅 canonical NFT/peer ID、定价与描述，五类候选、Bot HOLD。Node 33/33，隔离 PG17 67 组，真实 pg+loopback TLS+合成 Auth/provider 双件成败/重复/读回 PASS；本机聚焦 TS 和 Deno 类型检查 PASS，完整冻结 CI 待新精确 HEAD。实际 Staging 部署、私有凭据/角色及 reviewer grant、真实 provider、公开目录/checkout、支付/权限及资金仍 HOLD，P3/P4 不重验。无云端/生产/main/历史账本写入。方案 [W04](W04_OFFICIAL_PRODUCT_ADMIN_INTEGRATION_CANDIDATE.md)，#23/#24 最新交接为准。

**2026-12-21 W04 上传即原子挂牌纠偏（最新）。** 所有者明确批准仅修正现有 [#80](https://github.com/jill0010/ton-marketplace/pull/80)，不合并/不操作真实环境。#79 已合并 `adcd24dacb4213ae2abf6c5100b135ea900ee03d`，[候选 CI 50781379068](https://github.com/jill0010/ton-marketplace/actions/runs/50781379068) 19/19，main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5` 不变。角色 A 继续原分支 `work/w04-official-product-admin-integration`，取消未合并的人工图片/多图/媒体审核、独立申请、保存草稿、手动预约库存和二次挂牌；一个持久化事务复用 #77–79 可信确权/授权/库存/CAS，任何失败整批回滚；旧分步 SQL 调用权撤销，内部既有存储保留。用户名/+888 文本，群/频道/Bot 无头像，礼物仅核验对应 NFT 官方动画链接。后台契约固定为 upload_products/read_listings；五类合成候选，Bot 独立 HOLD（含 Bot 混合批整体失败）。本地 PG17.12 65 组、Node 27/27 PASS，复用 CI。不实际接通 native TLS pool/route、review/proof provider 或公开目录、资金/员工权限；C 在 #24 按纠偏契约接入，不改 C UI。详见 [集成方案](W04_OFFICIAL_PRODUCT_ADMIN_INTEGRATION_CANDIDATE.md)，精确 PR HEAD、CI、合并等待见 #23 最新交接。P3/P4 不重验，无生产、main、历史迁移或新增资源写入。

**2026-12-21 W04 正式挂牌及后台集成候选（最新）。** [#78](https://github.com/jill0010/ton-marketplace/pull/78) 精确 HEAD `e360f26b091eca686eb3f1c923c69a9ba65af6ad`，[PR CI 50776145826](https://github.com/jill0010/ton-marketplace/actions/runs/50776145826) 19/19、无冲突、scoped review 无重大问题，所有者批准后合并 `84515f10238338bf524dcb077af3386de377ee89`，[候选 CI 50777426089](https://github.com/jill0010/ton-marketplace/actions/runs/50777426089) 19/19，无重跑，main 仍 `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5`。角色 A [#23](https://github.com/jill0010/ton-marketplace/issues/23) 领取 `work/w04-official-product-publication`；保留待批准真实权限，复用 P3/原生 PG CAS/库存保护，加入独立销售授权、短时单次确权尝试、NFT 直接 getter 与 Telegram creator 观察、媒体准入、批量挂牌闭合目录、已挂牌防释放及后台 success 契约。隔离 PG17.12 48 组（新18）、Node 23 项（新8）PASS。五类候选合成验证；Bot 确权 HOLD（Bot Token / getMe 不足）；真实目标原生 driver、reviewer 准入、媒体、公开目录及 W05–W07 资金门禁均未放行。**无真实环境访问、安装、业务授权、真实商品发布、支付、main 或历史迁移改动；不重做 P3/P4。** [候选方案](W04_OFFICIAL_PRODUCT_PUBLICATION_CANDIDATE.md)，新 PR 精确 HEAD/CI/审批状态实时查 #23；不可预称合并。

**2026-12-21 W04 可信后端／商业保存／挂牌库存候选（最新）。** [#77](https://github.com/jill0010/ton-marketplace/pull/77) 所有者审批精确 HEAD `d0306932c24ae5cfd6aa889ce47ded301bde90e4`，[PR CI 50772643179](https://github.com/jill0010/ton-marketplace/actions/runs/50772643179) 19/19、无冲突、scoped review 无重大问题；已合并并读回 `cfca212c67a9ea7e4a73c3abf9f64c1e5c892b76`，[候选 CI 50773574010](https://github.com/jill0010/ton-marketplace/actions/runs/50773574010) 19/19，main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5` 不变。角色 A 在 [#23](https://github.com/jill0010/ton-marketplace/issues/23) 领取 `work/w04-official-product-admission`；复用 #77 原生 PG 事务及 P3 授权，新增可信 server-only HTTP handler（单/批商业保存、按键查询、私有库存预约/取消；不接受 client actor/证据/权限）、精确固定 GRAM/USDT 锚定单位、版本 CAS；新闭合 SQL 三表＋四 legacy AFTER guards＋epoch UPDATE 防 stale snapshot，测试普通冲突拒绝、无冲突通过、旧付单不变。隔离 PG17.12 新17组/合计30组 PASS，真实双连接/错误类型；Node 新8/8、仓储回归7/7 PASS。现有 CI 测试入口复用，无 CI 或历史迁移变更。**仅代码及合成数据库，不是实际目标原生 driver/Auth E2E，未注册公开路由、不签发真实证据、不实际发布或激活权限。** 既有目标写者/触发器副作用/角色依赖及必要性能核验、native driver/可信证据和媒体接入、最终持有转公开挂牌原子门禁/后台接入待完成。[方案](W04_OFFICIAL_PRODUCT_ADMISSION_CANDIDATE.md)；新 PR 精确 HEAD/CI/审批实时查 #23，不预称合并。P3/P4 已验收禁止重装，W03 业务权限仍 HOLD；无实际云端／账户／权限／main／历史账本／资金操作。

**2026-12-21 W04 真实仓储代码候选（最新）。** [#76](https://github.com/jill0010/ton-marketplace/pull/76) 精确 HEAD `bf7b8d4b87bf568930cd0706512d463498f52a0b`，[PR CI 50768740354](https://github.com/jill0010/ton-marketplace/actions/runs/50768740354) 19/19，所有者批准、无冲突且已合并 `f30bc5d15acd5e378ec948f7469d014457ae0d62`，[候选 push 50769762381](https://github.com/jill0010/ton-marketplace/actions/runs/50769762381) attempt 1 19/19，不重跑；main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5` 不变。P3/P4 已闭合安装并独立后验，[#19 验收](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7907337776)，不再重装/重验；W03 权限及业务激活仍 HOLD。角色 A [#23](https://github.com/jill0010/ton-marketplace/issues/23) 领取 `work/w04-official-draft-postgres`，复用 #76 不改变端口源码；新增仅闭合私有 PostgreSQL SQL、可信 Auth + 单原生事务 repo、六类单/批创建、旧草稿 CAS、证据/库存检查和唯一性，批次失败/未知 commit fail closed；真 PostgreSQL 17.12 合成 fixture 13 组 PASS（含真实并发两组），JS 新测试 7/7 PASS（替身连接）；不等于真实 Supabase Auth 或原生 driver 端到端、已部署、权益已签发或可发布。实际目标依赖、专属后端登录/角色、确权证据写入、挂牌共享库存与后台/API 接入均待独立许可/业务实现。详见[W04 仓储与最小集成方案](W04_OFFICIAL_DRAFT_POSTGRES_CANDIDATE.md)，此 PR 精确 HEAD/CI/未合并状态查 #23。无真实 Staging/生产访问、资金、main、历史迁移账本或权限变更。

**2026-12-21 P3/P4 真实闭合安装已验收（最新，覆盖下方历史快照）。** [#19 真实脱敏回执核验](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7907337776)：P3 12/12 已验收；P4 修正包 2 无登录角色、2 私有 schema、6 函数、3 索引、32 RLS 策略、109 列权限，实际前置、事务精确增量、ACK、独立新连接精确后验 PASS，未激活管理员、员工及 service_role 三业务 RPC。首次 HOLD 实际回滚无残留，旧及修正后单次许可均已消费，禁止重装。回执为所有者上传的脱敏事实，非独立签名；原包签名通过，不重复真实后验。原恢复限域截至北京时间 20:30（不得延长或声称完整恢复覆盖新身份与 DDL）。[#74](https://github.com/jill0010/ton-marketplace/pull/74) 和 [#75](https://github.com/jill0010/ton-marketplace/pull/75) 已合并，候选 `6d15c10cb9a272396aaf6eda5466bef0c907a144`，[push CI](https://github.com/jill0010/ton-marketplace/actions/runs/50763140129) 19/19 SUCCESS，main 未变。W03 仍 OPEN，任何真实权限激活、应用接入、部署与经营另行审批。W04 [#23](https://github.com/jill0010/ton-marketplace/issues/23) 按隔离代码推进官方商品事务保存端口（可信服务认证与授权、现有逐件证据/状态/库存/版本检查、全部 CAS 确认、失败回滚）；真实仓储适配、原子并发证明、HTTP 与发布/资金功能不在本 PR。以实时 Issue/PR/CI 为准。

**2026-12-21 P3 闭合已验收，P4 仅准备。** [#72](https://github.com/jill0010/ton-marketplace/pull/72) 合并至 `26d172f5d642c9e966bb025ea1ebe605fd0afe09`，[候选 CI](https://github.com/jill0010/ton-marketplace/actions/runs/50687662074) 19/19。按[现场脱敏回执与原包核验](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7895949654)，12 个授权函数闭合安装、ACK、独立新连接后验通过，两个 watcher 配置门禁通过，两个触发器函数未挂载。回执无独立签名，专属身份未激活，一次许可已消费。严禁重装。原 R2 限域恢复截止北京时间 2026-12-21 20:30，不能覆盖新身份及安装。按[原 P4 方案](W03_B3_MANAGED_COMPATIBILITY_CANDIDATE.md#p4-restricted-installation-readiness-after-p3-2026-12-21)隔离验证三个 RPC 不授予 service_role 的闭合状态。真实内部授权及安装、业务执行权限、根/员工激活各自待批。W03 仍 OPEN，[W04 隔离草稿 #73](https://github.com/jill0010/ton-marketplace/pull/73) 独立审查，未实际发布。实时进度查 #19、#23。

**2026-12-21 P3 目标专属闭合安装准备（保留历史快照）：** [#71](https://github.com/jill0010/ton-marketplace/pull/71) 合并 `f28b1bee115eef7c2a9b34204dde95171153306d`，[postpush 50684513404](https://github.com/jill0010/ton-marketplace/actions/runs/50684513404) 19/19，main 未变；[#19 R2 独立回执](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7895390082) 42/42 PASS，限定 +1普通user/+1 email identity/+0 session、前2+2后0+0时间戳、原R2与保护不变，旧/新追加许可已消费。新批准[安装准备](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7895412656)：9源文件及2原提取器 Git blob 与实际候选一致，12固定CREATE-only顺序、2native/12直接依赖、唯一未绑定占位、不可执行私有评审预览；[原方案 §10](W03_B3_STAGING_AUTHORIZATION_FORWARD_PLAN.md#10-target-bound-closed-install-readiness--unbound-review-candidate-2026-12-21-utc8)。不建立R3，不重做历史恢复/验收；原总截止北京时间20:30。真实P3仍HOLD：实际私下绑定、最小目标provenance/默认及有效ACL、6 event trigger行为/适用性、最终受限交易及新安装许可未完成；复用现有只读证据，仅补确实缺口，实际DDL/绑定/权限另行批准，独立闭合后验再P4。W04隔离可继续，真实发布HOLD；无云端访问/写入、登录、资金、历史账本或main改动。实时PR/CI以#19为准。

**2026-12-21 新身份恢复门禁准备（最新，保留历史快照）：** [#68](https://github.com/jill0010/ton-marketplace/pull/68) 合并 `79ac049eaaec20f4b976f3c5f7820e6318744393`，[postpush 50658860425](https://github.com/jill0010/ton-marketplace/actions/runs/50658860425) attempt1 19/19，main 未变；[所有者确认](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7891512158) 备份与独立口令仍可用、无其他主动变更，批准准备恢复门禁。旧capture/V3归档manifest、同密文与原离线回执匹配PASS，仍限域且早于普通身份。新最小用户/identity/session投影分类器纯离线，在已验收原恢复工具基础上准备：80合成测试PASS，本地原P3/P4测试PASS，先由受审PR及强制CI验证；不实际采集任何Auth行。只接受目标绑定的全新加密私有捕获、独立最小恢复/原结构和数据恢复、既有身份保留证据，实际捕获、账号创建和权限另批准；不是完整Auth DR。详见[原方案 §9](W03_B3_STAGING_AUTHORIZATION_FORWARD_PLAN.md#9-new-root-minimum-recovery-gate--offline-classifier-preparation-2026-12-21-utc8)，实际PR/CI以#19为准，P3/P4安装W04均HOLD。

**2026-12-21 P3 专属根身份准备（最新，保留历史快照）：** [#67](https://github.com/jill0010/ton-marketplace/pull/67) 合并 `a8600d23f2f967e05c1c9607a8276a55e72c1eb9`，[postpush 50653614769](https://github.com/jill0010/ton-marketplace/actions/runs/50653614769) 首次 19/19，main 未变。所有者新批准 [W03-P3-Target-Root-Identity-Readiness](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7891240299) 仅预审。真实只读两事务：19关系/18闭合、72有效表列拒绝/8私有schema拒绝、12 app无碰撞/2 native helper/5原生列、Auth新账号目标2表无启用非内部插入触发器；原候选语义及两组17类保护（含历史ledger）、探针缺失、1,570条七schema恢复结构按先前私有参考精确一致。47/47迁移Git blob不变，既有本地测试 PASS；6个event trigger仍启用且保护匹配，默认PUBLIC EXECUTE+3非owner项风险；实际创建/DDL/绑定/权限/业务 HOLD。原备份为限域逻辑恢复、早于普通账号、非完整Auth DR（截止 2026-12-21 20:30 UTC+8）；必须补齐本次身份范围恢复门禁。详见[原方案 §8](W03_B3_STAGING_AUTHORIZATION_FORWARD_PLAN.md#8-target-root-identity-readiness--protected-metadata-re-review-and-staged-identity-plan-2026-12-21-utc8)，专属普通Auth账号创建另批且由所有者操作，身份仅私下绑定，不提升既有测试账号、不复制源root；安装P3闭合12函数及独立验收后再分批激活/P4，W04等待真实验收。无真实写入、登录、权限、main/生产资金/历史账本修改。实时 #19 及此任务审核PR为准，不预称已合并。

**2026-12-21 最新更新（覆盖下方早期断点，保留历史）：** [#66](https://github.com/jill0010/ton-marketplace/pull/66) 已获所有者批准并合并 `78b97b6a335065da138daddcc91ffa1b01a42608`；[postpush 50651286943](https://github.com/jill0010/ton-marketplace/actions/runs/50651286943) attempt1 19/19 SUCCESS，未重跑；main 未变。新批准 Staging 最小只读预审（[授权/根方案](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7890496820)、[脱敏实际结果/领取](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7890572182)）：12 app全缺、2 native helper、19关系/18闭合、62最小列名、72约束零未验证，历史账本保护一致；P4 9/75/9/5/3 relation/column/PK/unique/FK目录条件及native lock权限匹配、六函数/两schema/两role/三index/八policy无冲突；默认函数ACL风险仍需逐函数收敛并独立复核。所有者决定未来另批创建专属Staging根管理员，真实绑定私下完成，不提升旧唯一普通测试身份、不复制源码root。当前真实P3/P4仍未安装/授权开启，目标物理/来源/ACL/恢复/根绑定和独立接受门禁未全部完成；不得把元数据或CI称为实际部署。读取[原方案 §7](W03_B3_STAGING_AUTHORIZATION_FORWARD_PLAN.md#7-target-bound-p3-review--p4-source-catalog-readiness-2026-12-21-utc8)与[managed preflight](W03_B3_MANAGED_COMPATIBILITY_CANDIDATE.md#target-catalog-only-preflight--2026-12-21)；本任务候选隔离P4检查PR实际状态以#19为准，待强制CI、所有者审批。不执行云端写入/根账号/权限/历史Ledger/资金/部署，W04等待W03真实独立验收。

**2026-12-21 更新（保留下方历史验收快照）：** [#64](https://github.com/jill0010/ton-marketplace/pull/64) 已合并 `8d705dab40d2f785722a8c69fa2e2cbe39da65d0`；[#65](https://github.com/jill0010/ton-marketplace/pull/65) 已合并 `82544c02279a0b86727f02bfea06316f98584539`，owner 特批原 PR CI 一次失败项重跑 19/19；合并后 [CI 50648782344](https://github.com/jill0010/ton-marketplace/actions/runs/50648782344) attempt1 17/19 FAIL（隔离真实浏览器 SDK logout race + 聚合），新授权一次失败项重跑 attempt2 19/19 SUCCESS，原失败保留、根因未证实且不再重跑。main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5` 未变。两次不同 run 的一次性许可均消费。P3/P4 首个员工/普通身份原生测试已合并，非真实云端验收。先前授权只读目录核验表明 12 app 函数全缺失、2 native helper/7 base/12 direct relation 存在，P4 三 RPC/两 managed helper/两受限角色缺失；真实权限、物理/来源/账本审核、目标绑定未因此完成。当前领取全缺失初始闭合候选证明（[实时 #19](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7890234645)、[原方案 §6](W03_B3_STAGING_AUTHORIZATION_FORWARD_PLAN.md#6-p3-all-absent-application-foundation--closed-initial-candidate-path)），不是四函数替换；此分支/PR 未经审核和合并批准不得视为候选已通过。W03 仍 OPEN，真实安装、根/员工绑定、权限、P4、业务、生产及资金全部 HOLD。不得重放已验收的探针、恢复或认证操作。后续实际 PR/CI/合并以 #19 实时记录为准。


| 项目 | 2026-12-20 经核验状态 |
| --- | --- |
| 候选 HEAD | `a359d98ff5d06fe57d4ad8f2ac915ffd3575f5cc`，[#63](https://github.com/jill0010/ton-marketplace/pull/63) 已按所有者批准合并；[push CI 50643517396](https://github.com/jill0010/ton-marketplace/actions/runs/50643517396) 19/19 SUCCESS（含聚合）；不是上线分支 |
| main | `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5`，读回未变，不允许直接修改 |
| W01 / W02 | [#18](https://github.com/jill0010/ton-marketplace/issues/18) 已关闭（#32/#33/#35 与原 17 分支冻结、45 migration 保留）；[#20](https://github.com/jill0010/ton-marketplace/issues/20) 已关闭（#34 候选隔离 CI/合并基线）；不意味实际发布、R6 全部范围或独立资金审核通过 |
| W03 / 角色 A | [#19 最新实际验收](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7889631508)，W03 整体仍 OPEN；#36–#63 已整合，原生 Auth/API 限域 PASS、已批准探针实际清理与独立后验 PASS。P3/P4 业务接口/权限开发下一任务，真实应用部署、根/员工激活、资金与独立门禁仍 HOLD。 |
| 当前业务任务 PR | #63 已合并且 push 19/19。本轮 `work/w03-b3-staging-api-auth-probe-cleanup-acceptance` 仅附加实际验收证据、台账断点与本交接；实际 PR/head/CI/合并状态以 [#19](https://github.com/jill0010/ton-marketplace/issues/19) 和 GitHub 为准，不预先声称合并或 CI。 |
| W03 真实环境断点 | [#62 原生 Auth/API](W03_B3_STAGING_NATIVE_AUTH_API_ISOLATION_ACCEPTANCE.md) 86/86、97 HTTP、10 native flags；[实际清理验收](W03_B3_STAGING_API_AUTH_PROBE_CLEANUP_READINESS.md#5-actual-cleanup-and-independent-acceptance--2026-12-20-2343-utc08) 所有者一次 COMMIT ACK、新连接后验，角色 A 独立原保护/历史 ledger、43/129、6 FK/12触发器、7 schema 1570 原指纹、探针/类型不存在 PASS；唯一测试账号保留、不重放。 |
| W08/B、W09/C | [#25](https://github.com/jill0010/ton-marketplace/issues/25)、[#24](https://github.com/jill0010/ton-marketplace/issues/24) OPEN，已记录 W01/W02 通过；可继续独占范围只读审查及模拟接口需求。实际编码分别等待 W04/W06/W07 与 W03/W04/W07 冻结接口，先查各 Issue 是否有新领取。 |
| 后续 W04–W14 | 未关闭，按 W 索引逐项核对依赖和对应 Issue；不是全部从零开始，复用已经验收的前端、Bot、后台、安全和运营成果。没有依据宣布未查模块全部完成；W13/W14、R6 未整合未验收路径及独立 R/S 资金安全门禁保留。 |
| 交接制度 | [PR #61](https://github.com/jill0010/ton-marketplace/pull/61) 已合并为正式制度；[ #7 原领取](https://github.com/jill0010/ton-marketplace/issues/7#issuecomment-7888104520) 保留。所有角色每轮交接按 AGENTS/本文件和实时 Issue 状态执行；不得把本轮待审核文件当已合并。 |

关键证据入口（保留原文，不复制证据）：
- [W01 冻结差异](W01_BASELINE_AUDIT_2026-12-19.md)、[main 整合](W01_B_MAIN_RECONCILIATION.md)、[R6 整合](W01_R6_INTEGRATION.md)；已结项与未验收范围见 #18。
- [W03 封闭基础安装独立验收](W03_B3_STAGING_CLOSED_FOUNDATION_INSTALL.md)、[回滚演练](W03_B3_STAGING_CLOSED_FOUNDATION_ROLLBACK_PROOF.md)、[真实恢复刷新](W03_B3_STAGING_RECOVERY_REFRESH.md) 与 [API/Auth 前置](W03_B3_STAGING_CLOSED_FOUNDATION_API_AUTH_VERIFICATION_PREFLIGHT.md)。合并 #59 的真实恢复证据有效窗口截止 2026-12-21 20:30 UTC+8；超时、范围变化或主动变更须重新审查，绝不是下一次写入许可。只有用户本机保管加密备份及独立口令，限域逻辑恢复并非完整平台灾难恢复。
- [PR #60](https://github.com/jill0010/ton-marketplace/pull/60) 独立真实探针安装验收已合并；[本轮原生 Auth/API 真实验收](W03_B3_STAGING_NATIVE_AUTH_API_ISOLATION_ACCEPTANCE.md) 与 [#19 实际验收](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7888938017) 记录 H0–H6 限域通过。失败安装 V1–V3、已消费 V4、会话 V1/V2 锁和私有证据保留，不公开。新会话没有私有证据不等于门禁通过，需在获授权安全渠道重新比对或请所有者提供脱敏回执。
- 强制规则 [29991571](https://github.com/jill0010/ton-marketplace/settings/rules/29991571) 本轮 API 核实 active、仅候选、strict、无 bypass、要求 PR 和 `V4 candidate required checks`，当前 [统一 CI](../../.github/workflows/v4-consolidated-ci.yml) 为 19 个实际检查（含聚合；以后以对应 SHA 实际结果为准）。平台未强制独立批准人数量不代表省略所有者批准或独立资金审查；不可降低门禁。

### 下一步（不是自动授权）

1. W03-B3-Staging-API-Auth-Probe-Cleanup 实际和独立后验已 PASS，限定许可已消费；当前仅验收文档 PR 待完整强制 CI 与独立所有者合并批准，不能重放清理或 Auth/API 86/86。保持唯一测试账号。
2. 下一阶段 P3/P4 按 [授权 forward plan](W03_B3_STAGING_AUTHORIZATION_FORWARD_PLAN.md) 对完整应用基础、12 app 函数及 2 native helper、4 个授权前向替换签名、P4 managed installer 和既有业务接口进行冻结源与依赖审查、隔离 DEV 合成验证和候选代码开发。只读/本地候选不能证明真实部署或身份绑定。P2 闭合表不等于应用访问开放。
3. 任何 hosted 执行、权限、根/员工绑定、会话、应用部署、迁移、资金、生产操作均需新的明确许可与实际门禁；未知前置 HOLD，保留 W03、W04–W14 依赖及独立 R/S 门禁。

## 3. 当前环境决策（2026-12-20 所有者最终确认）

- DEV：优先现有 ChatGPT 隔离执行器及 GitHub CI，一次性本地数据库/模拟器、合成账号及数据，复用既有工具；确有技术限制才请所有者操作本机。不可把本地测试称为真实云端验收。
- Staging：仅既有 `ton-marketplace-staging`，用于真实云端联调、测试身份/权限、安全验收和上线前验证；目标独立绑定、分离密钥/数据/钱包/Bot/外部服务，不复制生产敏感数据。实际部署版本、外部配置与隔离需专门证据，不能根据项目名推断。
- Production：仅正式运营，在明确生产批准、独立安全与资金门禁前不调用写操作、不修改资金配置。
- 不创建任何额外 Supabase 项目；确需独立云 DEV 才评估单独 Free 组织免费方案，先获得明确批准。付费项目、资源、升级均不得擅自创建。详见 [#20 环境决策](https://github.com/jill0010/ton-marketplace/issues/20#issuecomment-7886230463)。W02 JSON 为历史证据，不能当作现在的版本或密钥数据。

## 4. 已确认决策和授权纪律

业务基线来自现有 [一期经营边界](DEVELOPMENT_STATUS.md#第一期经营边界) 及各 W Issue，不另起规则：同类型六类官方/普通商品统一详情与付款确认，不显示直收/托管分类但保持付款实际地址、网络、币种金额准确；官方仅 GRAM 付款，共用独立官方收款钱包而非合约；固定 GRAM 或实时 USDT 锚定、官方独立费率 0–5% 默认 0%、售价内扣；根管理员授权员工实际交付后确认而非授予资金/退款批准权限；60 分钟提醒、100 分钟升级，按既有审批流程全额原路退实收 GRAM，不自动退款/复架。报价时效、异常细则等未定项只由明确决策补齐，不擅自推断。

已确认及消费授权：#61/#60/#62/#63 合并许可均已消费；V4 probe 安装许可、V2 Auth 会话许可、精确一次清理许可已消费、禁止重放。V1 Auth 会话 HOLD 零登录。清理窗口 2026-12-20 23:37:07 至 2026-12-21 00:32:07 UTC+8，回执 23:43:19；所有者确认同一已验收备份/独立口令与安静窗口，独立真实后验 PASS（[事件](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7889631508)）。探针/固有类型不存在，唯一测试身份保留，旧锁保留；没有新活跃权限、用户/会话、配置、资金或部署授权。恢复证据截至 2026-12-21 20:30 UTC+8，限域且早于新增身份，并非完整 Auth DR。P3/P4 现仅隔离 DEV/候选代码与审查，任何新的真实环境写入、资金、签名、账户/权限/配置变更、PR 合并或资源创建均须独立明确所有者批准及技术门禁；不得直接写 main、生产资金配置或历史迁移账本。

每次绑定授权，在对应 task Issue/PR 的脱敏记录内明确：所有者确认时间/可检查的授权摘要、什么任务/环境/对象/动作，允许及禁止范围、依赖门禁、有效期或一次性条件、当前状态（待批准/已授权未执行/已消费/失效/撤销）、实际证据和剩余操作。只记录确认为事实的范围；无确认默认 HOLD。用户私有回执、证书、完整数据库结构/ACL/身份参数、项目内部 ID、凭据、钱包私钥、JWT、订单或用户原始数据、备份及独立口令一律不提交。新会话若无法安全重取必要证据，报告缺口请求复核，不要求用户公开秘密。不把同一个 GitHub 账号的 A/B/C 会话称为独立安全审核/签名人。

## 5. 持续同步制度（所有任务、所有角色）

1. **启动/接管**：确认角色、候选头/main、相关 W Issue 全部最新评论、当前占用任务及文件、关联 PR 实际 head/base/merge 状态、当前 CI 及候选规则；核查依赖、相应环境/精确授权。若与本快照冲突，以经过验证的新证据与更严格边界为准；归属或授权不明时先问。按 [协作台账](DEVELOPMENT_STATUS.md) 领取，避免共享路径并发写。
2. **实施和记录**：使用一任务一个短分支/PR，PR base 统一候选。每次阶段完成、提交 PR、合并 PR、验收或重要决策、HOLD/失败/授权变化时，立即向该任务 Issue 追加有时间、角色、基线、结论、证据和后续计划的交接条目，并同步相应 PR。全局决策登记 #7，环境决策 #20，业务任务各自 W Issue。已关闭 Issue 可补记，不擅自重开；不能用旧状态覆盖历史。
3. **文档同步**：在实现或验收的同一 PR 更新实质变化的计划/架构/环境/验收文档和任务范围，A 协调共享索引与本滚动断点；B/C 只维护本任务资料及 Issue，必要时通知 A 更新共享文档。新文档仅在无适合原文件时创建。CI、PR 评审与合并发生在提交后，必须立即在 Issue/PR 登记真实状态与链接，不能预先记录“已通过/合并”；下一次正常受审文档 PR 同步最近全局快照，避免产生无限递归的“记录上个文档 PR”提交。若明确需要立即更新候选文档，另行开小文档 PR 走相同门禁，等待期间以 Issue/PR 为实时入口。禁止直接写候选或 main；不因交接跳过 CI。
4. **验收/合并**：实际分项测试和环境、证据链接、已知限制、不曾运行的验收、风险回退均列清楚。PR 文件变动检查、精确 head 的全部必需 CI、用户明确合并批准、与最新候选冲突核查才允许合并；合并后读回精确 merge commit 和 push CI，确认 main。CI、合并、安装、真实业务、安全验收、正式经营分别记录。一个已通过的小阶段不能关闭整个 W Issue。
5. **结束/阻塞**：无论成功、暂停或权限不足，都在对应 Issue 记录以下七项并向所有者报告；此为下一会话的最小输入。对现有待审核 PR 可交接而不重复开 PR。所有阶段记录必须可由接管人用真实 GitHub 状态复核。若连接不可用，说明未同步并保留待提交内容，恢复后先复核再更新，不虚构状态。

### 七项交接模板（Issue 评论、PR 关联记录和用户回复）

```text
[交接][角色 A/B/C][Wxx 或全局] YYYY-MM-DD HH:mm UTC±时区
1. 本轮完成：实际内容/文件/事件，范围与测试证据链接。
2. 当前真实状态：代码/数据库/HTTP/部署/业务开放分别标记 PASS、HOLD、FAIL、NOT RUN 或明确阶段。
3. GitHub：候选完整 SHA；任务分支及完整 HEAD；PR URL、base/head、open/merged；Actions run URL、全部必需检查/聚合结果；merge SHA 和 push CI（若已合并）；main 保护核查。
4. 遗留及阻塞：未做、失败、缺依赖、权限/证据缺口、风险与回退。
5. 下一阶段与验收：具体 W/子任务名称、触发依赖、验收标准、复用工具、拒绝条件。
6. 授权边界：本次允许/禁止对象和动作、有效/已消费/需重批、任何外部环境变化；脱敏记录，无凭据。
7. 新对话接管：仓库、角色、候选、AGENTS、状态及本文件、相关 Issue/PR 链接、最新任务和审批前置。
```

## 6. 可长期复制的接管指令

```text
你是 jill0010/ton-marketplace 项目的开发角色 A（若我指定 B/C 或其他角色，以本次指定为准）。
以 GitHub 为唯一开发事实来源，不依赖旧对话记忆。先在 feature/v4-consolidated 读取根 AGENTS.md、docs/operations/DEVELOPMENT_STATUS.md、docs/operations/DEVELOPMENT_HANDOFF.md；如果制度 PR 尚待合并，请依据 #7 最新交接查看该 PR 的已审查内容而不是假设已合并。
读取永久路线 #7、对应 W Issue 全部最新评论、相关 PR、CI/候选规则及验收文档；读回候选和 main 的实际 SHA，核实领取、依赖、已完成/未完成、授权和当前阻断。
不要重复既有已验收任务。按角色和任务范围领取，独立短任务分支 PR 到候选，保留强制 CI 和审查。发现不明状态、旧证据、缺权限或真实环境变更需求先 HOLD 并请我明确授权；不直接改 main、生产资金配置、历史迁移账本，不擅自创建云资源、身份、部署、清理或激活业务；不把旧授权当新许可。
每个节点同步对应 GitHub Issue/PR 和必要文档，任务结束执行七项交接报告及新的可复制接管指令。先汇报核实的真实状态和下一步验收标准，再按当前明确授权开展工作。
```

只要新会话能够访问该仓库，就可以从这些入口恢复开发状态。私有材料仍由授权方保管，不共享秘密；没有实际 GitHub 权限/运行环境时只能报告阻塞，不得声称已恢复。仓库规范本身不提供后台自动运行或跨账号凭据复制。


