# TON Marketplace — 永久跨对话开发接管

**唯一 GitHub 仓库：** `jill0010/ton-marketplace` · **唯一候选线：** `feature/v4-consolidated`。本文件是跨对话滚动断点与操作入口，不是第二套总计划、实时数据库或执行许可证。适用于任何 ChatGPT 对话、模型、账号及人工贡献者，不依赖对话历史。最后快照：2026-12-20 22:05（UTC+8）；实时事实需重读 GitHub。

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

| 项目 | 2026-12-20 经核验状态 |
| --- | --- |
| 候选 HEAD | `7e535ff55fa1b111fb289a3b77bc8203d81143ca`，已合并 PR #59；不是上线分支 |
| main | `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5`，读回未变，不允许直接修改 |
| W01 / W02 | [#18](https://github.com/jill0010/ton-marketplace/issues/18) 已关闭（#32/#33/#35 与原 17 分支冻结、45 migration 保留）；[#20](https://github.com/jill0010/ton-marketplace/issues/20) 已关闭（#34 候选隔离 CI/合并基线）；不意味实际发布、R6 全部范围或独立资金审核通过 |
| W03 / 角色 A | [#19 最新记录](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7888009934)，W03 整体仍 OPEN。#36–#59 的阶段已按各自范围整合；封闭基础正式安装、回滚证明和限域恢复已验收。 |
| 当前业务任务 PR | [#60](https://github.com/jill0010/ton-marketplace/pull/60) OPEN / 未合并，分支 `work/w03-b3-staging-api-auth-probe-install-acceptance`，head `5b504eb458db283966138d51e068ab9295b981fb`；[CI 50634403110](https://github.com/jill0010/ton-marketplace/actions/runs/50634403110) 19/19 SUCCESS（含候选聚合）。只增加探针验收文档；等待本 PR 用户合并批准。 |
| W03 真实环境断点 | 已授权一次性 Staging V4 空表探针安装及实际独立只读后置验收 PASS；43 个原封闭空表、129 拒绝、1,570 原逻辑记录保留，只有指定探针三个新增逻辑记录；历史账本及业务保护保持。见 #60 文档（合并前读 PR 文件，不在候选中假定存在）。尚无真实测试账号、真实 Auth/HTTP 运行验收，不允许重复安装或清理。 |
| W08/B、W09/C | [#25](https://github.com/jill0010/ton-marketplace/issues/25)、[#24](https://github.com/jill0010/ton-marketplace/issues/24) OPEN，已记录 W01/W02 通过；可继续独占范围只读审查及模拟接口需求。实际编码分别等待 W04/W06/W07 与 W03/W04/W07 冻结接口，先查各 Issue 是否有新领取。 |
| 后续 W04–W14 | 未关闭，按 W 索引逐项核对依赖和对应 Issue；不是全部从零开始，复用已经验收的前端、Bot、后台、安全和运营成果。没有依据宣布未查模块全部完成；W13/W14、R6 未整合未验收路径及独立 R/S 资金安全门禁保留。 |
| 交接制度 | 本文经独立文档 PR 提交，任务登记 [#7 领取](https://github.com/jill0010/ton-marketplace/issues/7#issuecomment-7888104520)；查该 Issue 后续评论及 PR 实际状态。制度 PR 合并前仅是评审候选，合并后以候选文件为入口。 |

关键证据入口（保留原文，不复制证据）：
- [W01 冻结差异](W01_BASELINE_AUDIT_2026-12-19.md)、[main 整合](W01_B_MAIN_RECONCILIATION.md)、[R6 整合](W01_R6_INTEGRATION.md)；已结项与未验收范围见 #18。
- [W03 封闭基础安装独立验收](W03_B3_STAGING_CLOSED_FOUNDATION_INSTALL.md)、[回滚演练](W03_B3_STAGING_CLOSED_FOUNDATION_ROLLBACK_PROOF.md)、[真实恢复刷新](W03_B3_STAGING_RECOVERY_REFRESH.md) 与 [API/Auth 前置](W03_B3_STAGING_CLOSED_FOUNDATION_API_AUTH_VERIFICATION_PREFLIGHT.md)。合并 #59 的真实恢复证据有效窗口截止 2026-12-21 20:30 UTC+8；超时、范围变化或主动变更须重新审查，绝不是下一次写入许可。只有用户本机保管加密备份及独立口令，限域逻辑恢复并非完整平台灾难恢复。
- [PR #60](https://github.com/jill0010/ton-marketplace/pull/60) 独立真实探针安装验收；失败 V1–V3 的保留锁和 V4 已消耗的执行身份、私有指纹不公开。新会话没有私有证据不等于门禁通过，需在获授权安全渠道重新比对或请所有者提供脱敏回执。
- 强制规则 [29991571](https://github.com/jill0010/ton-marketplace/settings/rules/29991571) 本轮 API 核实 active、仅候选、strict、无 bypass、要求 PR 和 `V4 candidate required checks`，当前 [统一 CI](../../.github/workflows/v4-consolidated-ci.yml) 为 19 个实际检查（含聚合；以后以对应 SHA 实际结果为准）。平台未强制独立批准人数量不代表省略所有者批准或独立资金审查；不可降低门禁。

### 下一步（不是自动授权）

1. 复核 #60 最新 head、base、聚合 CI、变更范围；仅用户另行明确批准后合并到候选，再读回合并 SHA、候选 push CI、main 未变，更新 #19。
2. 进入 W03-B3 Staging native API/Auth 验收准备，复用 #58 已验收的三个合成原生栈、既有持有验证器与 probe pack，不重复建设。先确认真实目标、现有探针身份、暴露 profile、Auth/Data API 有效配置和 publishable-key 边界，并核查是否具备正向控制。持续缺证或漂移立即 HOLD，禁止扩大授权/手工刷新 cache。
3. 按 [已审查验收方案](W03_B3_STAGING_CLOSED_FOUNDATION_API_AUTH_READINESS.md) 另行获得所有者对专用普通 Staging 测试身份及会话生命周期的明确授权；由所有者建立独立邮箱无钱包无管理员身份，凭据本机保存。验收真实 anon/已登录正向空表 HEAD/SELECT、86 条经过固定范围的负向 HTTP 检查、登录/刷新/会话/logout/撤销后的 refresh、独立新连接保护核验。异常状态、意外访问、缓存不明确均 HOLD。真实验收不由 synthetic CI 替代。
4. 探针已存在，任何清理需独立明确批准、精确对象绑定、当前恢复门禁/安静窗口、RESTRICT 和新连接原始保护及缺失校验；不自动删除探针或账号。P3/P4、W03 业务能力、W04–W14 的未解锁依赖、独立 R/S 门禁继续关闭。推进正式业务模块必须基于已冻结接口而不是绕过当前验收。

## 3. 当前环境决策（2026-12-20 所有者最终确认）

- DEV：优先现有 ChatGPT 隔离执行器及 GitHub CI，一次性本地数据库/模拟器、合成账号及数据，复用既有工具；确有技术限制才请所有者操作本机。不可把本地测试称为真实云端验收。
- Staging：仅既有 `ton-marketplace-staging`，用于真实云端联调、测试身份/权限、安全验收和上线前验证；目标独立绑定、分离密钥/数据/钱包/Bot/外部服务，不复制生产敏感数据。实际部署版本、外部配置与隔离需专门证据，不能根据项目名推断。
- Production：仅正式运营，在明确生产批准、独立安全与资金门禁前不调用写操作、不修改资金配置。
- 不创建任何额外 Supabase 项目；确需独立云 DEV 才评估单独 Free 组织免费方案，先获得明确批准。付费项目、资源、升级均不得擅自创建。详见 [#20 环境决策](https://github.com/jill0010/ton-marketplace/issues/20#issuecomment-7886230463)。W02 JSON 为历史证据，不能当作现在的版本或密钥数据。

## 4. 已确认决策和授权纪律

业务基线来自现有 [一期经营边界](DEVELOPMENT_STATUS.md#第一期经营边界) 及各 W Issue，不另起规则：同类型六类官方/普通商品统一详情与付款确认，不显示直收/托管分类但保持付款实际地址、网络、币种金额准确；官方仅 GRAM 付款，共用独立官方收款钱包而非合约；固定 GRAM 或实时 USDT 锚定、官方独立费率 0–5% 默认 0%、售价内扣；根管理员授权员工实际交付后确认而非授予资金/退款批准权限；60 分钟提醒、100 分钟升级，按既有审批流程全额原路退实收 GRAM，不自动退款/复架。报价时效、异常细则等未定项只由明确决策补齐，不擅自推断。

本轮用户明确授权：建立仓库交接机制并经独立任务 PR 更新文档，保持现有审查/CI；无云端项目、SQL、账号、会话、部署、真实支付、资金或 ledger 变更授权。之前 #60 的真实探针安装授权是已消耗的一次性操作；其实际验收通过不授权合并 #60、下一次安装、账号创建、API 登录验证、清理、缓存/权限变化或生产放行。旧生产系统目录最小范围只读批准仅限当时明确任务，不能泛化为其他读取权限。任何新的真实环境写入、资金、签名、账户/权限/配置变更、PR 合并或资源创建均须独立的明确所有者批准和技术门禁；不得直接写 main 或历史迁移账本。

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
