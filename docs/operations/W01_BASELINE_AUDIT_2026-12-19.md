# W01 统一开发基线整合：只读审查与分批实施方案（2026-12-19）

**状态：审查阶段完成，待 PR 复核及后续实际代码整合；W01 未结项，W02/W03 未解锁，生产 NO_GO 对新资金路径维持。** 角色 A；关联 [#18](https://github.com/jill0010/ton-marketplace/issues/18)、永久 S01–S10 [#7](https://github.com/jill0010/ton-marketplace/issues/7)。本 PR 仅两份审查文档，不修改业务、CI、SQL、合约、运行配置或历史分支。完整机器可读路径/迁移/冻结 SHA 见 [W01_BASELINE_AUDIT_INDEX_2026-12-19.json](W01_BASELINE_AUDIT_INDEX_2026-12-19.json)。

## 1. 冻结输入和方法

候选：`feature/v4-consolidated @ 13cacab18aea140f672714a2dfee3b5b9a64f190`。V4 业务基准：`4d9f496f15821e6bc50c2400d597eaa4d43db569`；候选此前仅领先两份协作文档。读取 AGENTS.md、DEVELOPMENT_STATUS.md、#18、#24/#25 评论；领取时无其他任务领取，盘点结束时 18 条原有 refs 未变。以下 ahead/behind 相对于 V4 业务 SHA（非 main），只用于祖先/分叉说明，不代表语义差异或可合并性。

| 分支 | 冻结 SHA 短值 | ahead/behind | 建议 |
|---|---|---:|---|
| `architecture/unified-trading-v1` | `18d5ab2e72ce` | 0/4485 | 祖先已进入 V4，不二次合并 |
| `feature/marketplace-v2-purchase-settlement` | `dc6a9b884308` | 73/4465 | #4 旧 V2 候选，隔离核验 |
| `feature/reserve-refund-v3-audit` | `827817e4a4aa` | 0/1806 | 祖先已进入 V4，不二次合并 |
| `feature/v4-consolidated` | `13cacab18aea` | 2/0 | 唯一候选（仅协作文档） |
| `feature/v4-listing-lifecycle` | `9aaf50b78cb0` | 31/800 | 独立 #15，不纳入一期整条合并 |
| `feature/v4-nft-auction` | `2609d3c54b70` | 0/435 | 祖先已进入 V4，不二次合并 |
| `feature/v4-smart-bot` | `43b67bce37bf` | 0/128 | 祖先已进入 V4，不二次合并 |
| `feature/v4-unified` | `4d9f496f1582` | 0/0 | 业务基准 |
| `fix/channel-testnet-historical-locator` | `e003f685a565` | 0/521 | 祖先已进入 V4，不二次合并 |
| `fix/s07-proof-evidence-20261115` | `59bd9f30830f` | 7/3309 | 只审证据及 CI 语义 |
| `main` | `3bfa64f5dd8f` | 75/738 | 先逐项保留运行成果 |
| `master` | `34e0325fcb5d` | —/— | 无共同祖先，历史保留 |
| `r5-w5-identity-only` | `0907a22c6ded` | 123/50 | 按 D 已验收和 E 部分候选分段 |
| `release/v3-format-readiness` | `4d97607a6bd2` | 16/2905 | #6 格式，编译哈希独立核验 |
| `release/v3-integration` | `926a7eb08765` | 0/1348 | 祖先已进入 V4，不二次合并 |
| `s07-09-workflow-only` | `b5c7c35b132e` | 1/3232 | 唯一路径内容已相同，保留 |
| `s09-relist-svip662` | `bdf659dc5c97` | 0/826 | 祖先已进入 V4，不二次合并 |
| `validation/nfte-v2-escrow-ci-20261103` | `b232908d2847` | 0/4830 | 祖先已进入 V4，不二次合并 |

8 条老线已是 V4 祖先（含已合并 #16/#17），不重复合并或删除。旧 `master` GitHub compare 返回 no common ancestor，树为18个非目录项，仅作独立历史档案，严禁 unrelated-histories 合并。旧 #4、#6、#15 仍 open draft；#3/#7/#8/#9/#12/#13 仍 open，不能以过时 issue 文案否定 S09/S10 历史证据，也不能以该历史证明关掉其它安全门禁。

**方法：** GitHub Compare 枚举全部 18 refs，读取主要分叉各自的 merge-base 和完整 recursive trees（均 truncated=false），比较路径、对象模式与 blob SHA。R6 GitHub compare files 仅返回300，树级计算实际415。双边内容不同定义为两边均较共同祖先变化、最终对象也不同。冻结源的49个三方同路径文本，146个唯一文件 blob 经 GitHub API 下载并用 `git hash-object` 逐项核对；运行 `git merge-file --diff3 -p -L V4 -L ancestor -L source <V4> <ancestor> <source>` 在隔离临时目录中模拟，不保存或执行合并输出；15个同名新增不同内容已由树级确定。直接 git ls-remote HTTPS 证书验证失败，未禁用验证，也未进行完整 checkout/merge-tree；这不是全仓库 rename-aware merge、构建、业务测试或生产环境检查。文本可合并不是语义通过。

## 2. 主分叉差异与冲突

| 来源 | 源侧变更路径 | 仅源侧变更 | 双边结果相同 | 双边不同 | 文本冲突 | add/add | 文本无冲突 |
|---|---:|---:|---:|---:|---:|---:|---:|
| `main` | 63 | 3 | 30 | 30 | 11 | 15 | 4 |
| `r5-w5-identity-only` | 415 | 409 | 0 | 6 | 2 | 0 | 4 |
| `feature/v4-listing-lifecycle` | 56 | 28 | 0 | 28 | 24 | 0 | 4 |

主线有75独有提交但63变更路径，30个最终 blob 与 V4 一致；内容只有源侧变化的3个为 Gram 付款 CI 工作流、Ads 生产证据文档、站点宣传图片，逐项判断应否引入，尤其 CI 不可带入历史交易执行触发。30份双边不同按下面的文件表处理。不要用 main 整体覆盖 V4 或用 ours/theirs 一键忽略差异。

R6 基准共415变更路径（其中218测试/档案、69 src、42 docs、31 operations SQL、27 Edge、12 scripts、9 contracts、4 CI、3根依赖/锁文件）。**D 验收及 E 未完成必须拆开：** D 冻结 `b3f3b79e95c71eb9536882e77be652be6225c90f` 相对 V4 112/50，378源侧路径（373单边、5双边）；D→最新 R6 11提交、46路径，含 E 相关授权、固定买家/上架与拍卖等，以及 D 结项文档。保留已验收档案与所有历史测试；E 只是部分候选，不能把当前 CI 绿灯写成 E 结项。不得割裂依赖/锁和组装 SQL 授权测试，先以 D 接入作为独立审查单元，再将 E 放入受控下一步补齐，W03 接续其缺口。

#15 相对 V4 31/800，56路径，28双边不同（24文本冲突）；其生命周期、候选链上协议、钱包报价、独立迁移和结算 Worker 不混入一期官方直收。保留旧 V3 地址、ABI、真实已售与在途交易不修改；#15 需独立代码哈希、合约审核、模拟器、测试网、迁移兼容和发布批准。其旧/新合约不可替换或部署于现有地址。

### 合并顺序产生的二次冲突

- main × r5-w5-identity-only：9 项：`src/components/AdsAdminMfa.tsx`、`src/components/ConnectTelegramButton.tsx`、`src/hooks/useVerifiedTonWallet.ts`、`src/lib/supabase.ts`、`src/lib/telegram-login.ts`、`src/pages/OffchainAssetsPage.tsx`、`src/pages/OffchainOrdersPage.tsx`、`src/pages/OffchainRecipientPage.tsx`、`src/pages/TelegramLoginPage.tsx`
- main × feature/v4-listing-lifecycle：0 项。
- r5-w5-identity-only × feature/v4-listing-lifecycle：4 项：`src/hooks/useNftListing.ts`、`src/pages/AssetsPage.tsx`、`src/pages/ProductPage.tsx`、`supabase/functions/marketplace-v2-state/index.ts`

因此独立于原 V4 的检查不等于主线合并后的冲突结果。先完成 main 差异的语义裁定，再对刚通过回归的候选重算 R6 D/E，再审 #15（后续独立）。A 统一拥有共享身份、API、SQL、CI 和锁文件；B/C 只读标注需要保持的商城、Mini App、后台/Bot 体验，未解锁前不得并行修改共享文件。特别关注 V4 最新官方上传、同详情与充值/会员 TON-only 路由不被旧内容覆盖。

### 其他未合并旧线

- #4：24路径，2相同、7仅源侧、15双边不同；包括旧市场买/退款测试及两份旧迁移。核验旧语义是否已被现行安全路径替代，禁止直接合并历史付款/回退实现；只在明确当前适用范围后决定是否迁入缺失测试，不关闭 #3 或 #4。
- #6：16路径，7仅源侧、9双边不同；格式候选须对照官方编译 lineage 与已部署 V3 字节码，禁止因格式差异替换合约。
- 旧 proof fix：5路径，3相同、2双边不同（Contracts CI、审计交接），优先保留历史证据，核对当前安全要求，不能触发旧部署。旧 workflow-only 的唯一变更与 V4 blob 完全相同，无复做必要。
- 所有其他祖先分支均保留原 refs。当前只将 #18 审查报告提交候选，未合并任何代码。

## 3. 迁移与数据库兼容

| 冻结版本 | R5 manifest 45 项同 SHA | 缺失/新增 | 裁定 |
|---|---:|---|---|
| main | 45/45 | 无 | 保留原迁移 |
| feature/v4-unified | 45/45 | 无 | 候选历史基线 |
| R6 最新 | 45/45 | 无 | 31 operations SQL 不当作历史 migration |
| #15 | 41/45 | 缺4个 12-08 Premium；新增 20261207130000 | 保留四个现有 Premium，独立审查新增 |

四个分支数字时间戳去重检查无跨分支不同内容的同 ID，无证据说明生产应用记录相同。四份 12-08 Premium 迁移 main/V4/R6 完全相同，不能重装或改写；旧 #4 两个 11-03 特有迁移（`20261103160500_add_marketplace_seller_return_status.sql`、`20261103162000_add_chain_listing_metadata_to_products.sql`）不通过历史回填方式盲加。#15 只保留候选，`20261207130000_v4_purchase_wallet_request_claim.sql` 需另行兼容，不倒序插入生产。生产迁移 ID 与仓库路径不是同一事实：例如 V4 归档中上链外管理员登记 20261218091030、TON-only Premium 20261218072111 属独立 operations SQL 部署记录，不能假定45份历史文件覆盖实际 DB。

R6 已读迁移 manifest 和三份组装 manifest：workspace 85个不同路径引用/19个 blob 与 V4 不同；channel 45/8；P2/P3 68/10；在 R6 冻结 HEAD 均存在。具体清单见 JSON。测试 runner 明确使用一次性本地 DB 及 synthetic prerequisite；**禁止把 tests/review SQL 或 operations 目录按文件名批量推生产**。

建议数据库整合次序：
1. 锁定45个已存在 migration blob 和 GitHub 中已记录的生产增量；W02 获合法授权后只读核对实际 migration history、schema、Edge、RLS/RPC/grant、CI与版本映射，无权访问则标未核实。不修改旧迁移，不重复执行旧交易/签名流程。
2. 在 disposable DB 使用历史基线+合并后的业务和三份组装 manifest（按原有实际安装顺序，不按目录顺序），重跑完整 R6 SQL 组装、ACL、正/负授权、争用、清理及完整 V4 回归；对最新版新增 V4 管理员登记/人工发布/统一目录/详情补齐测试顺序，不让旧 operation definitions 覆盖最新同名 RPC。
3. 通过 W03 按生产审查后的真实 schema 设计增量、前向/恢复与安全所有者/权限边界；E SQL 原子接口及跨连接争用明确未完成。任何真实 apply、授权或配置切换需单独明确批准、备份、对照和独立审核。旧单和已付款行为不追溯变更。

## 4. 已验收成果保留清单（不是当前运行验证）

| 范围 | 仓库记录 | 仍待/门禁 |
|---|---|---|
| V3 固定价真实订单 | [S09_MAINNET_LIVE_TRADE_ACCEPTANCE_2026-12-07.md](https://github.com/jill0010/ton-marketplace/blob/3bfa64f5dd8f4ffce400fe6188e905b19e67fee5/docs/operations/S09_MAINNET_LIVE_TRADE_ACCEPTANCE_2026-12-07.md) 受控主网实单；[S10_MAINNET_PUBLIC_RELEASE_ACCEPTANCE_2026-12-07.md](https://github.com/jill0010/ton-marketplace/blob/3bfa64f5dd8f4ffce400fe6188e905b19e67fee5/docs/operations/S10_MAINNET_PUBLIC_RELEASE_ACCEPTANCE_2026-12-07.md) 公开 checkout gate 通过 | 生产当前版本、持续多单与失败通路；#8/#9/#12/#13 仍未正式关闭；只保留已有合法范围 |
| 官方未上链登记/统一展示 | [V4_ADMIN_OFFCHAIN_UPLOAD_2026-12-18.md](https://github.com/jill0010/ton-marketplace/blob/4d9f496f15821e6bc50c2400d597eaa4d43db569/docs/operations/V4_ADMIN_OFFCHAIN_UPLOAD_2026-12-18.md) 六项本人实机登记范围结项；[V4_ADMIN_MANUAL_PUBLICATION_2026-12-18.md](https://github.com/jill0010/ton-marketplace/blob/4d9f496f15821e6bc50c2400d597eaa4d43db569/docs/operations/V4_ADMIN_MANUAL_PUBLICATION_2026-12-18.md) 人工发布候选；[V4_ADMIN_UNIFIED_STOREFRONT_2026-12-18.md](https://github.com/jill0010/ton-marketplace/blob/4d9f496f15821e6bc50c2400d597eaa4d43db569/docs/operations/V4_ADMIN_UNIFIED_STOREFRONT_2026-12-18.md) 统一目录及 [V4_OFFCHAIN_SHARED_DETAIL_2026-12-18.md](https://github.com/jill0010/ton-marketplace/blob/4d9f496f15821e6bc50c2400d597eaa4d43db569/docs/operations/V4_OFFCHAIN_SHARED_DETAIL_2026-12-18.md) 共享同详情 | 真实付款/交付标志仍关闭；独立地址、锚定价、售价内扣、人工交付和退款一整套 W04–W11；同详情复用 W08 |
| Premium | [V4_PREMIUM_CONTROLLED_PAYMENT_ACCEPTANCE.md](https://github.com/jill0010/ton-marketplace/blob/4d9f496f15821e6bc50c2400d597eaa4d43db569/docs/operations/V4_PREMIUM_CONTROLLED_PAYMENT_ACCEPTANCE.md) USDT-TON 受控真实收款与人工赠送；[V4_SMART_BOT_HYBRID_2026-12-17.md](https://github.com/jill0010/ton-marketplace/blob/4d9f496f15821e6bc50c2400d597eaa4d43db569/docs/operations/V4_SMART_BOT_HYBRID_2026-12-17.md) 官网仅 GRAM/USDT-TON 新业务 | 不回退 TON-only；新单门禁、报价、异常退款、完整设备验证；历史非 TON 只保存 |
| Ads | [V4_ADS_PRODUCTION_ACCEPTANCE_2026-12-15.md](https://github.com/jill0010/ton-marketplace/blob/4d9f496f15821e6bc50c2400d597eaa4d43db569/docs/operations/V4_ADS_PRODUCTION_ACCEPTANCE_2026-12-15.md) 部分 PC/手机 CPC 与展示、八语种、轮播和曝光验收 | 防刷、并发、即时撤回、验证码及全量本地化不等于已完成 |
| 拍卖 | [#17](https://github.com/jill0010/ton-marketplace/pull/17) 私有测试网闭环已合入 unified；现有候选归档 | 主网新路径 NO_GO；不重放测试网或真钱验证、不重做既验收范围 |
| Mini App/Bot | Smart Bot 文档 root 模式五页及受控功能记录 | 正数真实合格挂牌、精准商品链接、普通用户与实机尚待；保持 TON-only、Premium 不进小程序 |
| 未上链客户交易 | [V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json](https://github.com/jill0010/ton-marketplace/blob/4d9f496f15821e6bc50c2400d597eaa4d43db569/docs/operations/V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json) 八项 not_verified，真实付款/交易关闭 | 不开放，原 P2/P3/R4/R5 与独立证明、实际设备门禁保留 |
| R5/R6 | [R5_OFFLINE_SCOPE_FREEZE_R6_HANDOFF_2026-12-18.md](https://github.com/jill0010/ton-marketplace/blob/0907a22c6ded1e7518b0bc235b141709c84b117e/docs/operations/R5_OFFLINE_SCOPE_FREEZE_R6_HANDOFF_2026-12-18.md) 离线冻结；[R6_1_CLOSEOUT_R6_2_HANDOFF.md](https://github.com/jill0010/ton-marketplace/blob/0907a22c6ded1e7518b0bc235b141709c84b117e/docs/operations/R6_1_CLOSEOUT_R6_2_HANDOFF.md) inventory 冻结；[R6_2_A_ACCEPTED_CLOSEOUT.md](https://github.com/jill0010/ton-marketplace/blob/0907a22c6ded1e7518b0bc235b141709c84b117e/docs/operations/R6_2_A_ACCEPTED_CLOSEOUT.md) / [R6_2_B_ACCEPTED_CLOSEOUT.md](https://github.com/jill0010/ton-marketplace/blob/0907a22c6ded1e7518b0bc235b141709c84b117e/docs/operations/R6_2_B_ACCEPTED_CLOSEOUT.md) / [R6_2_C_ACCEPTED_CLOSEOUT.md](https://github.com/jill0010/ton-marketplace/blob/0907a22c6ded1e7518b0bc235b141709c84b117e/docs/operations/R6_2_C_ACCEPTED_CLOSEOUT.md) / [R6_2_D_ACCEPTED_CLOSEOUT.md](https://github.com/jill0010/ton-marketplace/blob/0907a22c6ded1e7518b0bc235b141709c84b117e/docs/operations/R6_2_D_ACCEPTED_CLOSEOUT.md) 固定离线范围通过 | [R6_2_E_LATE_INTENT_RESPONSE_CANDIDATE.md](https://github.com/jill0010/ton-marketplace/blob/0907a22c6ded1e7518b0bc235b141709c84b117e/docs/operations/R6_2_E_LATE_INTENT_RESPONSE_CANDIDATE.md) partial，SQL 原子与跨连接争用未完；12 physical not_run，八阻断和 R6.3/R7–R9 未完成，仍 NO_GO |
| 独立 #15 | [V4_LISTING_LIFECYCLE_CANDIDATE.md](https://github.com/jill0010/ton-marketplace/blob/9aaf50b78cb0443d82b6b6382d35522ebe467239/docs/operations/V4_LISTING_LIFECYCLE_CANDIDATE.md) 未部署，独立候选编译/回归 | 不允许直接合并、部署或迁移现有合约 |

HEAD push workflow 实际查询：main [Frontend 48930075186](https://github.com/jill0010/ton-marketplace/actions/runs/48930075186) success；V4 [50319063061](https://github.com/jill0010/ton-marketplace/actions/runs/50319063061) Frontend、[50319062983](https://github.com/jill0010/ton-marketplace/actions/runs/50319062983) NFT auction success；R6 [50484208720](https://github.com/jill0010/ton-marketplace/actions/runs/50484208720) full offline、[50484208637](https://github.com/jill0010/ton-marketplace/actions/runs/50484208637) identity offline success；#15 [47770253176](https://github.com/jill0010/ton-marketplace/actions/runs/47770253176) Contracts success；candidate HEAD 无 push runs。各为历史分支确切 SHA 的证据，不转移给新候选。新候选尚未构建/运行任何业务测试，没有独立生产访问。

## 5. 技术实施顺序与解锁条件

| 执行包 | 主责与交付 | 合并前验收 |
|---|---|---|
| W01-a（本 PR） | A：冻结、全路径差异、冲突、迁移核对、保留证据 | 审查文档与 JSON 内容；不改变业务/配置；待复核 |
| W01-b | A：保持 unified 行为，逐项识别并移植 main 独有运行修正，3单边、30相同、30双边分类；由 B/C 只读反馈体验账本 | 每个差异归属、必要性及替代依据；冲突人工裁定；新分支安全 CI / W02 支持先按下项配置，绝不为获得绿灯重放旧工作流 |
| W02（配合 W01-b/c） | A：先在候选范围建立离线/无签名的 PR CI 及版本映射；核查实际已部署 SHA、环境与回滚; 不触发一键部署 | Frontend、Contracts、R5 full/identity、Deno lock、安全与迁移保护按适用范围运行，复用原测试，环境隔离；不能把出现在旧 SHA 的绿灯当新候选 PASS |
| W01-c | A：基于 W01-b 新 SHA 重算 R6 D 的冲突，保留 D 冻结成果和 test harness；E 部分成果及 D 结项文档单独记录导入，W03 补齐 | 重新跑真实代码的集成离线 CI、原V4业务回归、45历史 migration hash、RLS/ACL 及安全负测；不开放任何未放行路径 |
| W01-d | A：完整集成读回与冲突证据复核。旧 #4/#6/#15 保持独立，不进入第一期候选 | W01 清晰标记所有旧分支归宿、证据及待续事项；W02 通过适用检查，接口契约经 A 确认才解锁 B/C 相关开发；W03 接续 R6-E/6.3 等 |
| 后续 W03–W14 | 按已有14任务依赖执行，独立资金、交付与退款路径 | 独立真实安全及运营验收，后续试点另行由用户明确授权 |

W01-b/c 必须各自从最新候选 SHA 开短期任务分支，用候选 PR 提交，不能自动 merge 旧 PR。每个实际集成 PR 需复核冲突策略、运行测试及保存证据；审查报告 PR 本身不为后续代码背书。B 与 C 继续只读 W08/W09 审查，并反馈文件复用清单给 A。W02 可先准备无资金/无签名 CI 方案，实际修改之前明确本次唯一写者；W01 技术结项不是上线。

## 6. 冲突路径明细（逐个检查，不自动选择一方）

### main

| 路径 | 文本检查 |
|---|---|
| `.github/workflows/channel-escrow-testnet-fixture.yml` | 同名新增不同内容，需人工选择/整合 |
| `index.html` | 冲突（2处） |
| `src/App.tsx` | 冲突（3处） |
| `src/components/AdminRoute.tsx` | 冲突（1处） |
| `src/components/AdsAdminMfa.tsx` | 同名新增不同内容，需人工选择/整合 |
| `src/components/AdsDisplay.tsx` | 同名新增不同内容，需人工选择/整合 |
| `src/components/ConnectTelegramButton.tsx` | 同名新增不同内容，需人工选择/整合 |
| `src/components/ConnectTonButton.tsx` | 冲突（5处） |
| `src/components/Layout.tsx` | 冲突（5处） |
| `src/hooks/useVerifiedTonWallet.ts` | 冲突（8处） |
| `src/index.css` | 冲突（1处） |
| `src/lib/ads.ts` | 同名新增不同内容，需人工选择/整合 |
| `src/lib/offchain-market.ts` | 同名新增不同内容，需人工选择/整合 |
| `src/lib/supabase.ts` | 文本可合并，需语义与集成验证 |
| `src/lib/telegram-login.ts` | 同名新增不同内容，需人工选择/整合 |
| `src/main.tsx` | 冲突（2处） |
| `src/pages/AdsAdminPage.tsx` | 同名新增不同内容，需人工选择/整合 |
| `src/pages/AdsPage.tsx` | 同名新增不同内容，需人工选择/整合 |
| `src/pages/HomePage.tsx` | 冲突（6处） |
| `src/pages/OffchainAssetsPage.tsx` | 同名新增不同内容，需人工选择/整合 |
| `src/pages/OffchainMarketPage.tsx` | 同名新增不同内容，需人工选择/整合 |
| `src/pages/OffchainOrdersPage.tsx` | 同名新增不同内容，需人工选择/整合 |
| `src/pages/OffchainRecipientPage.tsx` | 同名新增不同内容，需人工选择/整合 |
| `src/pages/PremiumOrdersAdminPage.tsx` | 冲突（16处） |
| `src/pages/PremiumPage.tsx` | 冲突（4处） |
| `src/pages/TelegramLoginPage.tsx` | 同名新增不同内容，需人工选择/整合 |
| `supabase/functions/create-gram-premium-order/index.ts` | 文本可合并，需语义与集成验证 |
| `supabase/functions/ton-proof-status/index.ts` | 文本可合并，需语义与集成验证 |
| `supabase/functions/v4-premium-customer-orders/index.ts` | 同名新增不同内容，需人工选择/整合 |
| `supabase/functions/verify-gram-premium-payment/index.ts` | 文本可合并，需语义与集成验证 |

### r5-w5-identity-only

| 路径 | 文本检查 |
|---|---|
| `scripts/offchain-p37-release-block.test.mjs` | 冲突（1处） |
| `src/components/AdminShell.tsx` | 文本可合并，需语义与集成验证 |
| `src/mini-app/account-view.tsx` | 文本可合并，需语义与集成验证 |
| `src/mini-app/wallet-view.tsx` | 冲突（10处） |
| `src/pages/AdminCenterPage.tsx` | 文本可合并，需语义与集成验证 |
| `src/pages/AssetsPage.tsx` | 文本可合并，需语义与集成验证 |

### feature/v4-listing-lifecycle

| 路径 | 文本检查 |
|---|---|
| `.github/workflows/contracts.yml` | 冲突（2处） |
| `.github/workflows/frontend-build.yml` | 冲突（3处） |
| `.github/workflows/wallet-identity-audit.yml` | 文本可合并，需语义与集成验证 |
| `contracts/marketplace/scripts/v3-mainnet-buyer-payment-finalize.mjs` | 文本可合并，需语义与集成验证 |
| `contracts/marketplace/scripts/v3-mainnet-completed-order-finality.mjs` | 冲突（4处） |
| `contracts/marketplace/scripts/v3-mainnet-order-reconciliation-worker.mjs` | 冲突（3处） |
| `contracts/marketplace/scripts/v3-mainnet-order-reconciliation-worker.test.mjs` | 冲突（1处） |
| `contracts/marketplace/scripts/v3-mainnet-payment-finality-runner.mjs` | 冲突（8处） |
| `contracts/marketplace/scripts/v3-mainnet-payment-finality-runner.test.mjs` | 冲突（1处） |
| `contracts/marketplace/scripts/v3-mainnet-payment-proof-acquire.mjs` | 文本可合并，需语义与集成验证 |
| `contracts/marketplace/scripts/v3-mainnet-settlement-task-generator.mjs` | 冲突（1处） |
| `contracts/marketplace/scripts/v3-mainnet-settlement-worker.mjs` | 冲突（5处） |
| `contracts/marketplace/scripts/v3-mainnet-signer-worker.mjs` | 冲突（1处） |
| `contracts/marketplace/scripts/v3-mainnet-supabase-settlement-transport.mjs` | 冲突（3处） |
| `contracts/marketplace/scripts/v3-mainnet-supabase-settlement-transport.test.mjs` | 冲突（1处） |
| `docs/architecture/TON_MARKETPLACE_OPCODE_REGISTRY_2026-11-03.md` | 冲突（1处） |
| `src/components/ProductCard.tsx` | 文本可合并，需语义与集成验证 |
| `src/hooks/useNftListing.ts` | 冲突（6处） |
| `src/pages/AdminWalletSettingsPage.tsx` | 冲突（1处） |
| `src/pages/AssetsPage.tsx` | 冲突（13处） |
| `src/pages/ProductPage.tsx` | 冲突（1处） |
| `src/services/products.ts` | 冲突（1处） |
| `supabase/functions/admin-index-v3-mainnet-orders/index.ts` | 冲突（11处） |
| `supabase/functions/admin-reconcile-v3-mainnet-orders/index.ts` | 冲突（2处） |
| `supabase/functions/marketplace-v2-state/index.ts` | 冲突（4处） |
| `supabase/functions/publish-nft-product/index.ts` | 冲突（5处） |
| `supabase/functions/v3-mainnet-payment-finality/index.ts` | 冲突（10处） |
| `supabase/functions/v3-mainnet-settlement-sign/index.ts` | 冲突（17处） |

## 7. 验收及回退

- 已完成本次冻结审查、全树路径对照、blob hash/文件级三方文本检查、45历史 migration manifest 比较、旧 PR/Issue 与证据查阅；所有源 refs 保留。
- 未执行仓库代码、完整 Git merge、npm build、Deno、合约模拟器、SQL/数据库、新候选 CI 或真实环境/钱包/资金验收；无实际代码功能整合。不得将报告合并作为 W01 结项。
- 本 PR 回退仅移除两份报告文件（保留 Issue 和审查历史）；候选与 main 无变更。后续实际整合 PR 应分批可逆且不得回退或覆盖已确认历史/在途资金事务。
- 用户已定的六类共用独立 GRAM 收款、USDT 实时锚定、0–5%默认0售价内扣、授权交付、60/100 分钟、未交付原实收全额退款仍是 W04–W11 接入规则，不在本报告改业务或启用。
