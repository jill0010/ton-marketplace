# W02 — 统一候选 CI、隔离环境与部署基线

关联 [#20](https://github.com/jill0010/ton-marketplace/issues/20)；前置 [#18](https://github.com/jill0010/ton-marketplace/issues/18) 的 [#32](https://github.com/jill0010/ton-marketplace/pull/32)、[#33](https://github.com/jill0010/ton-marketplace/pull/33) 已经用户授权合并。W01 原始候选 `13cacab18aea140f672714a2dfee3b5b9a64f190`；本次 W02 使用合并后候选 `c7f06804abe7a0dd21a330f972e71ab845d81a8a`。main 运营基线保持 `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5`。唯一候选仍是 `feature/v4-consolidated`；W01 的 R6 后续整合、W13/W14 独立验收未完成。

## 1. 统一验证入口

`.github/workflows/v4-consolidated-ci.yml` 在所有目标为候选的 PR 以及候选分支 push 自动执行，无文件路径过滤或手工 dispatch。每次提交有独立运行记录；没有 secrets 继承、生产环境绑定、自动部署、签名或发布操作。依赖下载需要 GitHub/包和镜像仓库网络，不是物理断网环境；业务测试使用模拟网络、emulator 和一次性本地数据库而非生产或云 staging。已检索候选原有 183 个 workflow，W02 新增后为 184 个。

| 必需检查 | 覆盖与隔离 |
|---|---|
| boundary | 静态审查整个 workflows 目录、分支触发、允许的 reusable workflow、凭据/权限、数据库端口；正负回归测试 |
| frontend | 原 Frontend Build 完整回归：TypeScript/Vite、Edge Functions、Mini App、八语种、Ads、管理员、链下订单、Premium、数据与安全策略；4 个独立 PG17 fixture 容器 |
| gram | GRAM create/verify/publish/state 类型检查及 receipt-credit 原生回归 |
| manual-payment | 旧人工订单钱包与付款 fail-closed 门禁（不真实付款） |
| payment-concurrency | 同一回执并发、重复付款、负例；临时 PG17 |
| identity | 钱包身份、TON Proof、RLS/唯一性/重复交易防护；临时 PG17 |
| reserve | reserve/refund 原型及历史发布安全离线测试，不重放链上操作 |
| auction-db | 继承旧拍卖 SQL fixture 顺序、使用临时 PG17 验证表/策略/Pilot/通知；不使用云项目 |
| contracts | Acton 编译、公共固定 fixture emulator、原安全检查、Bot 模拟调用与 NFT 拍卖模拟回归；无真实钱包、RPC 或广播参数 |
| gate | 所有上述状态必须 success；失败、跳过、取消均失败，不能代替正式发布审批 |

复用 6 份已有安全 CI，仅添加 workflow_call；保留其他历史分支原来的触发范围，候选的 GRAM、人工付款、reserve/refund 原有宽泛自动触发改由统一入口调用，历史三设备签名档案验证 workflow 排除候选 PR（其他分支行为不变）。后者含档案下载/历史证明步骤，不纳入本 CI，不触发任何旧交易工作流。原 contracts.yml 含生产/测试网 RPC 密钥与外部核验，故不整份调用；候选明确选取已存在的离线合约检查、编译、emulator 与 mock 测试，不运行历史部署、签名、真实订单或结算。其余涉及 live RPC、归档供应商及 R6 的证据必须单列，不得将精简范围称作完整历史验收。

客户端和数据库 fixture：Node 22.23.4（前端/合约；部分既有复用 CI 使用其原声明 Node22/runner），Deno 2.6.4 前端及既有 Edge 检查的 v2.x，Acton 项目 toolchain 1.2.1，setup-acton action 固定提交；原 npm lockfile 不变。PG17 镜像沿用既有已验证 manifest digest `sha256:a14efa697bb582f59212a4f2005ba9429e8d5d1211c0473420c5355b81413006`，不降级到浮动镜像。前端临时容器不映射端口且使用 `--network none`；另 3 个服务容器只映射 runner loopback 127.0.0.1，并使用仅 fixture 的数据库和口令，结束自动清理。禁止把测试账号、fixture mnemonic 或密码用于任一真实服务。

自检 `python scripts/check-w02-ci-boundary.py` 与 `python scripts/check-w02-ci-boundary.test.py` 依赖 PyYAML（CI 固定 6.0.3）。静态检查用于防止意外触发，不是对恶意 PR 代码的沙箱，也不替代独立审阅。编译及各项业务测试以相应 PR/commit 的 Actions 实际结论为准；本地静态自检通过不等于全量通过。

## 2. 环境清单（2026-12-19 元数据读回）

仅用 Supabase 管理连接查询项目及 Edge Function 版本/状态，不查询用户业务内容、密钥、日志或执行 SQL；项目 ID 和具体连接地址不写入本文。生产和 staging 项目 ID 确认为不同。数据、网络信任、钱包、Bot secret、定时任务、服务版本与部署提交对应关系需进一步隔离验收，不能仅因项目名含 staging 就断言全隔离。

| 环境 | 已核实 | 用途/限制 |
|---|---|---|
| DEV/PR CI | runner 临时 DB 与模拟器由本 PR 工作流定义，每次运行后销毁 | 任意角色同一候选；无真实账户及资金。是否成功以 Actions 结果为准 |
| Supabase staging | `ton-marketplace-staging`，ACTIVE_HEALTHY，eu-west-1，PG 17.11.0.018；仅 1 个 Edge Function：v4-telegram-login v10 ACTIVE | 独立项目存在，但尚未完成候选的功能部署、隔离凭据与端到端验收；本次没有部署或改配置 |
| Supabase production | `ton-marketplace`，ACTIVE_HEALTHY，eu-west-1，PG 17.11.0.003；53 个 Edge Functions | 只读元数据；不改生产资金、密钥、收款地址、费率、合约及开关 |
| 网站/Mini App | Freegment 正式域与原 Pages 域保留；源代码/配置及历史记录可查 | 未读回 Cloudflare 当前部署 ID、域名路由、发布提交；不宣称候选已部署 |
| VPS / 双 Bot / workers | 仓库现有 systemd 脚本与历史验收 | 未读取在运行的 VPS、timer 或 Bot token，未启动服务、未发送真实通知 |
| TON 网络/合约 | 原 V3/S09 与 V4 历史证据保留、独立安全审查和门禁未完成 | 本 CI 只做模拟器检查；主网、测试网真实资金和独立签名不运行 |

生产版本采样（ACTIVE 元数据，非 Git SHA 或资金放行证明）：ton-proof-status v98、ton-proof-verify v96、ton-proof-challenge v96、create-gram-premium-order v98、verify-gram-premium-payment v100、admin-premium-order-action v98、admin-complete-manual-product-delivery v92、v4-customer-mini-app v15、v4-telegram-login v33、v4-ads v66、v4-ads-finality v45、v4-ads-moderation-worker v40、v4-ops-wallet-login v14、v4-ops-wallet-verify v15、v4-ops-telegram-login v14、v4-offchain-delivery v24、v4-offchain-observer v22、v4-premium-stablecoin-observer v55、marketplace-v3-mainnet-readonly v94。版本随运营变化，不应用它们自动推导仓库部署 SHA；不据 gateway JWT 元数据判定应用授权安全性。

历史证据： [S09 合约部署](S09_MAINNET_DEPLOYMENT_2026-12-04.md)、[Ads 12-09](V4_ADS_PRODUCTION_EVIDENCE_2026-12-09.md)、[Ads 12-15](V4_ADS_PRODUCTION_ACCEPTANCE_2026-12-15.md)、[Premium staged](V4_PREMIUM_DEPLOYMENT_STAGED.md)、[Premium disabled](V4_PREMIUM_PRODUCTION_DISABLED_EVIDENCE.md)、[NFT 拍卖候选](V4_NFT_AUCTION_DEPLOYMENT_2026-12-12.md)。实际环境版本到 Git SHA 尚需可核验部署证明。

## 3. staging 部署基线 — 尚未部署

A 管理候选环境清单与共享契约；B 客户端/Mini App、C 后台/Bot 各用独占任务分支，但三角色连接一个 GitHub 身份，不能提供独立安全审批。本次只建立 CI 一次性环境，现有 staging 云项目的功能安装需另行明确授权，先确认隔离证明，不能拷贝生产数据或凭据。

部署操作前（任何一步不满足即停止）：

- 验证目标项目 ID 与生产不等；由管理员独立配置 staging 专用 service role、匿名/公开 key、独立 Bot、钱包及签名责任主体（CI 不需要这些值）。禁止复用生产 URL、key、RPC、定时任务和客户数据。前端环境变量仅使用目标项目的公开 URL/公开 key。
- 对每个版本记录：Git 完整 SHA、PR、workflow run ID/全部结果、前端产物哈希、lockfile/工具链、迁移 manifest/顺序/哈希、Edge Function 名称与部署版本对应关系、VPS service/timer SHA、合约源码与 bytecode hash、功能开关状态（仅脱敏）。
- 单独审查确切的 staging 安装清单；SQL 先在临时空库 fixture 验证，再按已审查的迁移顺序安装 staging。既有 migration 文件、R5 45 份 manifest 和 NO_GO 不得修改/跳过；operations SQL 不可无序批量执行。
- 仅 staging 的只读 API/模拟支付界面/人工交付 UI 用合成数据确认；生产交易与付款始终不放行。真实 testnet 签名、转账、外部 Bot 通知、观察器自动广播需要另外批准和既有门禁。
- 前端构建不代表 Secret/部署环境已配置。未获得实际初始配置证据时，不提供可误部署的通用 deploy 命令。无自动上线 workflow。
- 任何正式运营发布需 W01–W13 各项验收、真实独立责任主体的安全审核、W14 受控试运营批准及生产变更计划；只合并代码或 CI 绿灯不等于 deploy、公开放行、资金安全。

## 4. 审核与回退

每次提交必须将候选聚合检查 `V4 candidate required checks` 与源 SHA 对应并全部通过。GitHub rulesets 查询目前为空、候选 branch protection 管理接口未能读取；尚不能声称平台强制 required check 或独立审核已经配置。A 通过 Issue/PR 人工门禁，待仓库管理权限可用后单独配置候选分支保护并读回，禁止自行模拟独立审批。

CI/文档回退：拒绝 PR 或仅 revert 本 PR（候选）；无需 SQL 或资金回滚。未来 staging 部署回退必须依据已知上一 SHA 和数据库兼容计划，停止新增流量/调度、保留数据与订单，严禁盲目反向迁移或二次支付。生产回滚须独立授权，维护现有资金历史和门禁。

## 5. 未完成事项

- PR 的真实聚合 CI 结果、完整候选代码后续的 R6 D/E 和其他阻断、真实 staging 部署版本、隔离键/队列/钱包、E2E 验收、网站/VPS 路由核验、独立安全与真实订单门禁。
- 本次不修改应用源码、迁移/合约、生产运行配置或 main，未调用 Supabase SQL/部署接口，无任何真实交易操作。任何失败保留诊断并阻止本任务验收，不通过跳过测试或回退 V4 门禁获得绿灯。
