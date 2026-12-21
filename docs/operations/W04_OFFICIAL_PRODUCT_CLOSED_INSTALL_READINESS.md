# W04 — 最小闭合安装准备与五类真实上传验收（仅离线）

基线：#82 已批准精确 HEAD `7685a492592b0ebcab0730f12c3dc70b5d8adaad`，合并读回 `c543e4bb6b10c91e1a94bedfc2aad0460b00ac3b`。PR [50798079289](https://github.com/jill0010/ton-marketplace/actions/runs/50798079289) 19/19；[候选 50799632044](https://github.com/jill0010/ton-marketplace/actions/runs/50799632044) attempt 1 17/19（既有 browser Auth SDK logout-race 中意外 controller refresh，及汇总失败），所有者仅批准失败项重跑一次，attempt 2 19/19，许可已消费。保留失败证据、不减门禁、不反复重跑；偶发竞态风险仍记在 #23。P3/P4 [#19](https://github.com/jill0010/ton-marketplace/issues/19) 既有闭合安装证据复用，不重安装/验收或改历史账本。W04 实际安装、身份/权限激活、真实上传、资金均 HOLD。

## 1. 可复现最小审查包

复用 `prepare-v4-admin-center-install.mjs` 外层事务拼装方式及之前 P3/P4 单次闭合的前置→事务精确增量→ACK→独立后验模式。四个已评审 W04 源文件不变；生成器仅本地读取固定 SHA-256 文件、剥去各自外层 BEGIN/COMMIT，合并为一笔事务，前置和后验出错即失败，**输出始终 ROLLBACK，没有 COMMIT、连接、许可证、签名、真实执行模式或秘密**。严禁直接把原四个 SQL 分别在云端运行。

```sh
node scripts/prepare-w04-closed-install.mjs > W04_closed.review.sql
sha256sum W04_closed.review.sql
```

审查包 SHA-256：`f2597601a1955e9192773935afdb0614cab5f1899b16af757f4be2e81939909e`；由 GitHub 固定源生成，不重复提交大 SQL 副本。确切顺序及源 SHA-256 固定在生成器：draft-repository → product-admission → product-publication → product-admin-integration；不是历史 migration。

- 前置 `w04-closed-install-precheck.sql`：PG16+、不存在 W04 私有 schema / 3 caller / 3 backend / guard 触发器，所需 P3 predicate、native helpers、四既有库存表及 collection allowlist 列存在，安装者最低 DDL 权限；不读历史用户/业务行。它是最低源门禁，不替代目标专属权限、依赖兼容、恢复与许可证。
- 事务及独立后验复用 `w04-closed-install-postcheck.sql`：1 私有 schema，3 NOLOGIN、NOINHERIT、无超级/创建/绕 RLS/复制权限 caller（无 backend LOGIN；无业务成员路径，至多 owner 自动 ADMIN-only 无 SET/INHERIT 角色成员记录）；9 RLS 表，无表/列 DML 业务授权或额外策略；28 函数、固定 4+3+3 签名 EXECUTE 白名单、无 PUBLIC/anon/authenticated/service_role 或多余 grant option；17 唯一有效索引（含 PK/unique）、5 固定触发器；仅 2 个 inventory_epoch 初始 marker=false，其他 8 表全空。旧名 drafts/approved_media 是复用内部结构，不向管理员提供草稿/图片功能。
- **有真实结构副作用**：四个既有库存表新增 AFTER INSERT/UPDATE 防冲突触发器，1 个私有 hold 表 BEFORE UPDATE/DELETE 防释放，普通无冲突写入会更新新 schema 的相应 epoch；安装锁及普通写者 RLS/执行上下文、潜在事件触发器副作用必须核对。不是单纯产生孤立对象，也不允许据此改普通商户接口或旧付单。

## 2. 一次限域目标差异 + 安装（以后独立许可）

复用已有 P3/P4 目标绑定、短时许可、只读目录、精确增量/回执和独立新连接验收机制；本轮没有打开 Staging 连接。不需要重复 12/12 P3 或 P4 6 函数等旧验收。原恢复有效期 2026-12-21 20:30 UTC+8 已到，历史 R1/R2 验收仍是历史证据但不得作为新的执行许可或无条件保证覆盖后续对象。仅在所有者重新确认适用恢复边界、必要差量恢复能力和安静维护窗口后，另行批准一次固定目标前置/安装；先核对目前真实备份覆盖范围，不能直接恢复旧快照覆盖 P3/P4 已接受状态。

最小实际前置（无真实用户/业务行或私有内容输出；只用脱敏目录结果）：
1. 真实目标项目 ref/DB/TLS/安装者精确绑定，核对候选和四源哈希；已接受 P3/P4 保持不动，只核验 W04 所依赖 predicate/session、四库存表、allowlist 列型、约束及既有触发器；安装者具备 CREATEROLE/schema/trigger 所需权限，未来 definer 对库存表完整可见、具备 SHARE NOWAIT 锁及 allowlist SELECT FOR SHARE 所需权限；无意外 RLS/继承/默认 ACL 或 schema 暴露。不得授予业务访问来解决兼容性。
2. 既有事件触发器对新 schema/table/function/role/GRANT/legacy trigger 的作用、涉及角色/默认 ACL 和新增对象预期路径，复用既有 P4 管理式 grantor 修正证据。只针对 W04 差异核验；若不能证明或原目标依赖缺失，HOLD，不试写、不改触发器、不加 broad grant。
3. 单次许可证固定目标、恢复窗口、审查包/前置/后验哈希、安装者和对象增量及唯一尝试；权限激活仍排除。未来从 P3/P4 已有执行方式生成可提交版本，不从本审查 SQL 手工换 COMMIT。前置通过→单事务安装→执行精确 postcheck、对比安装前/事务内 protected 目录与账本；确认无其他变化才提交。新连接只读 postcheck 和精确固定元数据对比、无 backend login/业务行；仅输出脱敏计数/ACK/HOLD。当前无真实 target-bound permit，实际增量未核对。
4. 锁超时/异常、意外增量或 ACL/依赖不明立即完整 ROLLBACK、不自动重试；COMMIT 回执不明则 HOLD，独立只读判断是否已提交，禁止重新安装。已提交后不自动 DROP 或恢复；如果需要回退，先保持 route disabled，保全旧记录、已安装对象和未来库存/付单，另行审批准确的逆向变更/恢复方案。禁止 CASCADE。

## 3. 实际上传最小验收（另行审批；非公开销售）

安装独立后验 PASS 后，才申请最小真实接入：分别建立三专用 DB backend login（upload/proof/review），对应唯一 caller 角色路径、私有 TLS 凭据，不使用 service_role/广域 PAT 替代。reviewer 独立核查合法销售权；proof 仅服务端固定提供者观察，upload 需已验收目标专属根管理员原生 Auth 敏感 AAL2。启用根身份业务权限、login/GRANT、私有审核接入、Edge 部署、配置 **均需明确批准**；不得使用现有普通测试账号提权。先在 Staging 以原生 TLS 最小权限读回验证，默认关闭 `W04_OFFICIAL_UPLOAD_ENABLED`、`VITE_W04_OFFICIAL_UPLOAD_ENABLED`，待另行授权后限定 Staging origin、auth publishable key、服务端 reviewer/proof 的私有配置和已有 observer Bot；无秘密写入 GitHub。保留公开 catalogue、checkout、支付及交付关闭，管理员列表中的确切私有 listed 不等于公开市场可交易商品。

仅选择所有者能证明真实可售、未与旧库存冲突的五件（一个/类，无需额外购买、链转移、付费资源或在 GitHub 公布资产或真实身份）。后端已有 reviewed grant + 新鲜可信 proof 自动完成，不增加管理员保存草稿/审核申请/二次挂牌等步骤。

| 类别 | 后台便捷录入 | 真实验收（仅既有拥有/销售授权） |
|---|---|---|
| 用户名 | @username / NFT 标识 | 官方允许 collection、确切 TON NFT item/index/owner/identifier；只展示可信用户名 |
| +888 号码 | +888 号码 / NFT 标识 | 同上，匹配确切号码，只显示文本 |
| 群组 | 公开 @handle / chat id | 已有 observer 读取群、身份稳定键及真实 creator，核对 handle；无头像 |
| 频道 | 公开 @handle / chat id | 同上，频道类型/creator/handle；无头像 |
| 礼物 | Telegram NFT 链接 / NFT 标识 | 直接 NFT item/collection/index/owner、匹配官方名称及同一 NFT 官方动画路径；无手传图片或伪造媒体 |

Bot 单独 HOLD：现有 Bot Token/getMe 不证明所有权；不阻塞五类，也不允许在混合批中偷过。后台输入为商品标识、描述、固定 GRAM 或 USDT 锚定价格；身份标签、确权及授权服务端推导。上传即原子挂牌，私有目录 checkoutEnabled=false。

最少真实用例（在安装/权限/测试资产许可齐备后才执行，复用现有 `upload_products` / `read_listings` 和后验工具）：
- 先在真实 Staging 测试普通身份/未满足敏感授权不能上传、接口不能越权直接访问表/分步函数；只使用已批准保留的测试身份及专属根身份，不改变其原用途或权限。
- 一个用户名合法单件 upload → 精确键读回一个 listed/version 3/productId，可信名称及价格一致；其余四类混批先故意给一个不合法条目（无伪造证明），全部失败：四键的 backing draft/commercial/hold/catalogue 均不新增；允许失败尝试留下受限的 proof attempt/失效元数据（不是部分挂牌），无自动重试。若此负例在 HTTP/确权预检就拒绝，只记录其实际拒绝阶段；事务末段失败原子性复用本机已通过的 SQL 证据，不为制造真实竞态而主动篡改证据或库存。再经明确有效的新请求一次上传其他四类，全部 listed 且只出现一次，批次状态/库存一致。五类总计五件；固定 GRAM 与 USDT 锚定输入均覆盖，但不验收真实汇率结算。
- 重复、已失效授权/确权或库存冲突拒绝，Bot HOLD；不编辑已经挂牌商品、不调用真实支付、不转移资产。检查旧商品无冲突写者不受影响（复用既有隔离回归；若真实验证需额外业务写入，不在本轮）；已付订单快照不变。未知提交只允许按精确键读回，不盲目重提；真实测试资产保留在不可交易隔离目录，清理另行审批。
- 独立后验只记录类别、数量、listed/版本/占用、拒绝及原子性、隔离和旧数据不变之脱敏判定，不记录 UID、地址、Token、原始 provider payload。五类成功且负例通过、无资金/公开销售副作用才标记真实上传 PASS。不含 Bot、W05–W07 资金及真实交付。

## 4. 本轮证据与限制

复用 `tests/w04/postgres-repository.test.py`、真实本机 disposable PG17.12（loopback, synthetic P3 fixture；本地 psql wrapper via libpq），新增聚焦模式 `python tests/w04/postgres-repository.test.py --closed-install-review` 4/4：完整固定包回滚无残留/旧数据不变、末段额外 EXECUTE grant 强制全回滚、仅隔离 fixture 模拟 COMMIT 后独立新连接 READ ONLY 精确 postcheck、重装拒绝。复用 CI 既有 entrypoint，默认模式新增前两组后继续原回归；未重复本机历史 72 组、P3/P4 云端验收或真实 provider 读取。实际 managed target 权限/事件触发器/默认 ACL/锁能力尚未核验，合成 PostgreSQL superuser 不证明托管安装者兼容。新 PR 19 项门禁、合并授权、实际操作许可及真实验收结果以 #23 最新交接为准。main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5`、历史迁移、生产资金配置保持不动。
