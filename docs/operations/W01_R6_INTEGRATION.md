# W01-C — R6 安全基线接入候选（角色 A）

- 候选父提交: `7da804d7252311de7e266c8104ed8164f22d91f0`（PR #34 合并后 push CI [50508129658](https://github.com/jill0010/ton-marketplace/actions/runs/50508129658) success）。
- D 冻结: `b3f3b79e95c71eb9536882e77be652be6225c90f`；原 [focused](https://github.com/jill0010/ton-marketplace/actions/runs/50466944804)/[full](https://github.com/jill0010/ton-marketplace/actions/runs/50466944767) 仅适用于历史冻结版本。
- E 最新: `0907a22c6ded1e7518b0bc235b141709c84b117e`；部分验收、非放行，不合并 E 实现。详细逐路径 [W01_R6_DISPOSITION.json](W01_R6_DISPOSITION.json)。
- 本次 PR 仍待新候选 CI、回归及审核，**未完成 W01/W02 结项，不授权任何生产迁移、服务发布、真实签名/交易或新资金路径。**

## 整合和冲突裁定

D 378 路径（284 新增、94 修改、0 删除）。367 路径直接引入冻结 blob；9 个 D 路径按候选行为/统一 CI 适配，两个旧仅生成锁的工作流精确归档为非执行文件（保留旧源分支）。E 的 46 路径只引入 12 份 D 结项和 E 部分候选记录，34 个 E 实现/测试路径暂不接入运行，W03 续做原子读取、跨连接争用与 E 实际回归。不是整条合并 latest R6。

| 双边不同路径 | 裁定 |
|---|---|
| scripts/offchain-p37-release-block.test.mjs | 按保留的 WalletProofFlow 补 R6 生命周期、网络和身份范围负测；保留全部付款禁止及八阻断。 |
| src/components/AdminShell.tsx | 三方合并：最新路由/导航布局与 R6 native session 同主体判定及失效订阅。 |
| src/mini-app/account-view.tsx | 三方合并：保留 V4 钱包回调与视图，增加快照时效、旧 context 回包隔离。 |
| src/mini-app/wallet-view.tsx | 人工结合 V4 raw SDK 回包、前后台恢复、取消/超时、transport 回调与 R6 独立内存 transport、签名 launch 生命周期、过期/切换/解绑约束。WalletProofFlow 新校验主网、状态初始化、有效期与回包地址，不回退至旧 callback 流程。 |
| src/pages/AdminCenterPage.tsx | 三方合并：保留现行控制面，将授权工作台绑定到 R6 scoped RPC/会话协调。 |

保留 V4 最新官方上传和同详情/TON-only Premium 与现有 checkout；R6 A–D 身份、授权、SQL exact parent/role/RPC、争用、native import 和 alert lease 测试及依赖锁是一起进入候选的一组，非仅复制文档。D 修改 `supabase/operations`（不是 apply 或历史 migration），45 个 migration blob 均未变；无生产配置、wallet 文件、公开资产配置变化。R6 历史未授权合约上架和新客户成交仍硬关闭；记录 `NO_GO`、八项 not_verified、12 项 physical not_run 原样保留。旧 #4/#6/#15 与已验收 V3 不做整条合并。

## CI 与隔离

W02 单入口仍为唯一候选 push/PR 工作流。两份 R6 冻结 full / identity 工作流改为 workflow_call，依赖 boundary，原有九项 gate 依赖不删除，新增两项 R6 gate 依赖；候选聚合 job 名称仍为 **V4 candidate required checks**。只读 token、checkout 凭证不落地、固定 PostgreSQL 镜像和 loopback、R6 原来的清空 env / unshare 网络隔离保留，runner 仅许可精确源 push 或候选 push/PR，禁止历史锁生成工作流自动执行。没有新环境或远程 DB/签名部署。仓库层规则集 [29991571](https://github.com/jill0010/ton-marketplace/settings/rules/29991571) 已创建并通过 API 回读确认 active：仅 `refs/heads/feature/v4-consolidated`，禁止删除/强推，必须 PR、已解决评审讨论、分支最新、GitHub Actions 汇总 `V4 candidate required checks` 成功，bypass 为空；三会话同一身份暂不强制 GitHub 审批人数（独立审计不可由共享身份代替）。

本地真实执行: Node 钱包状态机 13/13，P3.7 4/4，W02 守卫 186 个工作流 + 9/9 负测/正测、shell syntax 通过。未在本地运行全 npm build、Deno、PostgreSQL、浏览器实机、Acton；使用新 PR CI 验证，若冻结 D 组装与最新版 V4 语义不兼容，继续修复而非降低断言。全量结果以 PR 精确 SHA 为准。生产资金配置和 main 不修改，独立审计仍未完成；W03 等待实际整合验收。

回退：仅候选任务 PR，未获用户审核不合并；待审核完成后如有回归通过单独 revert PR 回退，不动已完成订单、生产合约/资金、历史迁移或历史 refs。

## 初次候选 CI 故障与补正（50509184355）

- Bot 旧本地 mock 未提供 R6 D 最后授权 lease 的全量绑定，修正 mock 和精确发送/完成断言，不放松 runtime 授权。
- 旧 frontend 一次性 PG auth.sessions 缺 `not_after` 字段，补齐与已验收 D 的原生会话结构，不改变生产 SQL。
- 最新 V4 Contracts CI 相较 D 的 workspace 顺序新增 15 项 Mini App SQL：8 install + 7 regression；原 85 个 SQL / 4 fixture 的路径和顺序逐项核实完全保留。保持原始 manifest plan 并添加单独 candidatePlan（100 SQL / 4 fixture），运行 58 install + 42 regression，其中原 64 exact RPC ACL 断言不降低。集成 channel/workspace 与候选扩展使用同一核准顺序；新 SQL 的测试在独立 disposable workspace 运行。
- 上述补正需要第二次原生全量 CI 证实，不代表生产许可。

### 第二轮 CI 补正（50509599359）

已确认原 R6 两套、集成 SQL 争用、Acton 与 Bot 检查全部 success。唯一失败为旧 frontend workflow 的 Deno 2.6.4 无法解析 D 冻结 2.9.9 的 workspace lock（缺字段错误并非 DB/Ads 业务失败）。升级执行器至冻结验收相同的精确 2.9.9；所有 Deno test/check 显式 frozen 与对应 lock，末尾验证三份锁无变动。第三轮需验证完整 V4 图，若缺缓存/锁依赖不可降低 frozen 要求或覆盖 D 的原始证据。

### 第三轮 CI 与冻结图衔接（50510344262）

十七个子检查中十六个通过；旧 V4 锚定签名测试使用精确 `npm:@ton/crypto@3.3.0`，冻结锁中只有 `npm:@ton/crypto@*` 入口但已具备同版本完整 integrity 和依赖。仅增补精确 specifier，原图所有现有字段及解析版本不变；历史 D SHA 不变，原始锁 blob 原样归档至 `docs/operations/archive/r6-d-edge-deno.lock`，候选 canonical lock 接受这一增量，所有命令仍 frozen。重新执行全部候选 CI，结果未出前保持 draft。该尝试在第四轮被 R6 原始锁字节断言拦截，见下节。

### 第四轮更正（50510993003）

R6 dependency-and-release 原字节固定断言拒绝了 canonical lock 修改，测试保持完整。恢复 `supabase/functions/deno.lock` 为 D 的原始 blob `9ded8bf812dd94934a6b81d6fec759a1a54b1b54`；V4 frontend workflow 专用 `supabase/functions/deno.v4-candidate.lock`，唯一新增 specifier 为 `npm:@ton/crypto@3.3.0`，解析到 D 已锁相同包，新增深度相等断言验证移除此 alias 后全图完全相同。仍 --frozen，并核查全部锁无变动；R6 验收不调整其任何 byte hash、断言或命令。无生产配置变化。此处原始 D 锁保存在原路径，因此恢复 367 精确 D blob。

第四轮旧 Frontend/Edge job 随后通过 crypto 锚定检查，进入 offchain 测试发现 `jsr:@std/assert@1` 同样需要候选锁的精确入口。D 原锁已具备 `@std/assert@1.0.19` 和完整 integrity；新增第二个等价 alias，仅在 V4 独立候选锁内，深度相等验证同时覆盖两项。不修改原验收文件。

### 旧 Premium QR 依赖图补齐（50511602014）

扫描旧 V4 CI 入口及 188 个本地依赖源文件，仅发现新 `npm:qrcode@1.5.4` 未在 D 图内。隔离 CI 用临时 lock 对现有 `create-v4-premium-stablecoin-order/index.ts` 做 Deno 类型检查（不执行服务、签名或付款），输出精确 additions；诊断成功且未变动任何已跟踪锁。独立候选锁新增 3 个 specifier（两个 D 同版本别名、一个 qrcode exact）及 29 个 npm 包完整版本与 integrity，**不变更任何 D 原图条目**。新增 W01_V4_CANDIDATE_LOCK_DELTA.json 记录生成 run/job 和精确增量；CI 深度验证删掉仅该审核清单的增量后逐字段等于 D 冻结图。已移除临时诊断步骤，全部正式 check/test 仍 frozen，待新 SHA 验收。

### 旧 Edge 固定 CDN 校验（50511953474）

旧管理员商品回归 19/19 通过，原 R6 lock 字节断言通过；随后历史 Edge typecheck 缺 `https://esm.sh/@supabase/supabase-js@2.49.1` 原固定版本内容哈希，GitHub Deno --frozen 输出确切 SHA-256。只在 V4 独立 lock 新增此 remote 项，未改变 SDK 版本、D lock 或生产逻辑；增量清单与深度等价断言同时覆盖 remote，重新验收。正式检查仍全部 frozen。
