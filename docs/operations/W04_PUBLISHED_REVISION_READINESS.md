# W04 published product revisions — offline forward increment

## 2026-12-22 最新：可信 API/现管理后台与最小 Staging 业务验收准备（不执行）

**代码基线：** #93 exact `4cf0abcd5c091a3ada7dbe351ec981f9f64f072d` [PR CI 51018791837](https://github.com/jill0010/ton-marketplace/actions/runs/51018791837) 19/19，业主授权后 MERGED，actual candidate `e006c100136802c8a3fa5f901be3f76741c103d4` [push 51020256666](https://github.com/jill0010/ton-marketplace/actions/runs/51020256666) 19/19 first attempt；main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5` unchanged，#89 独立安全 HOLD。该文件下文是**历史**切片，不代表当前真实安装状态。

### 1. 业务合同（本切片离线实现）

- 仍为既有 `w04-official-product-admin` 原生 Auth/AAL2 + native root + dedicated draft pool。现有管理页列表、单/批草稿、编辑、挂牌、定价、下架路径不变；`change_published_listing` 新增 `renew/relist`，仅单件 `assetKey,expectedVersion,operation`，拒绝 client grant/owner/expiry/proof/actor/price。改价仍只增加规范价格；下架不要求有效销售许可/确权。预检必须先原生授权、稳定商品 ID 与 CAS；释放事务后才由原 proof pool 取 DB scope、复用 TON/Telegram observer，最后再次独立原生授权 + DB CAS/有效授权/fresh proof/stock + ACK 后才返回 commit success。所有新 UI 操作均调用真实候选 API，不增加单独网站。
- 私有 reviewer repo 新增 `approvePublishedSaleRight` / `revokePublishedSaleRight`，独立 reviewer 按当前版本记录**真实**新 owner/sale review refs、真实有效期，不设固定延长期。没有 reviewer HTTP 路径，不给 root 或员工签发权；不得把 review password 放进 Edge。未知审核 COMMIT 不再发同一次授权，由经批准的独立 operator 只读按 asset/version/refs 精确核对后决定，禁止凭猜测创建重复 grant。
- 新增一个最小 proof-only forward dispatcher `published_operation_proof_scope(text,bigint,text)`：持锁检查 exact product version/explicit state/reserved stock；renew/relist 只用 pending 新授权（relist 必须 delisted），reprice 仅用当前 applied grant；仅从未应用新 grant 的商品允许原 `proof_scope`，新 grant 过期或撤销不回落原 grant。复用原 scope/record，不新建 proof provider、角色或表。初始 grant 的正常确权时效更新是原功能；新授权只改自身观察，不覆盖历史批准、初次商品记录、旧订单或库存。旧的 list UX 可对 unavailable 尝试重新确权改价；失败不改价；delisted 只续期/复牌，续期仍 delisted。
- UI 在当前版本下显示对应按钮并确认；成功保留 productId，版本+1（草稿首次挂牌沿用+2），续期/复牌保持价格；unknown COMMIT HOLD，本页面禁止后续写入、只读列表核对，不自动重试。列表的 listed/unavailable 反映 proof 当前新鲜度，不等于公开商城交易可用。真实 Bot 保持 HOLD。
- 本机定向 Node affected files 50/50（含新增 8 组及既有同文件兼容），client 状态与传参 2/2，聚焦 TS strict PASS；Python syntax PASS。当前本机无 PG server/client，新增 router 真实 disposable PG 检查与全强制 CI 以该 PR 日志为准，不预称已通过；上一 #93 实际 PG 7组已通过，不重做真实 P3/P4/R1/R2。

### 2. 最小实际交付顺序及审批（全部 NOT RUN/HOLD）

原 W04 闭合安装 2026-12-21 独立后验 PASS，不重装，不回放历史 migration。原签发包/根激活 SQL 明确要求 installed 3 NOLOGIN caller + **原 10 项 EXECUTE**；不能先装新业务 SQL 再运行旧 exact 激活包。首选顺序（未授权执行）：

1. **冻结候选**：本次 PR exact HEAD 19/19、owner 审批合并、候选 push 19/19；固定实际目标 Staging ref、候选 SHA、原安装及 R2/加密差量可用和独立口令；复用已有恢复证据，只审阅本轮必要前像/差量与 30 分钟安静窗口，不建 R3。预检实际当前目录/角色/授权/事件触发器/未批准变更；若有部分新 SQL 或激活已发生，停并独立核实，不盲重装。保持两 flag OFF、无新资源、无真钱。
2. **原最小身份激活（独立许可）**：当前仍缺可信正式签发器公钥及独立 pin；先解决原独立证据与 proof HTTPS 部署许可，再原生登录、MFA、非资金钱包控制证明和单次真实 root+3 NOLOGIN backend bound-role 激活/独立后验。原 exact 10 ACL 前置不变。无可信 pin、实际独立责任人、专属身份、证据、窗口则 HOLD；业务开发不停止。若业主改为先业务 SQL，必须重新审查/签发与新 ACL 匹配的最小激活材料，禁止绕过原 exact gate。
3. **最小前向增量（另批）**：激活独立后验后、3 backend 仍 NOLOGIN、flags OFF 时，由既有安装者对下列固定顺序与 hash 的源进行一次限域部署审查；不改原文件或历史 migration ledger。实际部署需另批精确 target/base/制品 hash、安静窗口，生成将各原文件最外层 BEGIN/COMMIT 去除并保持其余源行逐字节的单事务执行制品、预后目录检查/回退和离线合成验证；该执行器/最终绑定未生成签发，本文仅方案。提交前检查全部批准对象的定义、owner/RLS/ACL/索引/约束及原目录无未批准漂移，拒绝 extra role/public grant/触发器/资金对象；失败 ROLLBACK；新连接独立只读后验验收后才继续。绝不可在实际中按文件盲目重复执行。

| 顺序 | 固定 forward 源（supabase/operations） | SHA-256 |
|---|---|---|
| 1 #90 | `w04-official-management-drafts.sql` | `04078d446e58858d0ef62dbe6a1822026618a846fb9fe7f441fe9ebc0a366e4b` |
| 2 #91 | `w04-official-published-revisions.sql` | `17144d056e7e41ada7cca21c5954c8b3ddfe3fd8eff738401e6f0022b084c466` |
| 3 #93 | `w04-official-published-lifecycle.sql` | `6fc56989ee990930339709c9a60dcf5a1ba9881eb63ec8b7f885984fcff92395` |
| 4 本次 | `w04-official-published-proof-routing.sql` | `7acea5673d71ab8287dc35794869946b1c40bfe4949254646071a702ffc8ccc3` |

**限域源派生预期（不是实际目标读回）**：3 新 private RLS 表 `listing_revision,published_sale_grant,published_grant_observation`（均空、owner-only、无 direct caller ACL），15 新 private 函数 + 2 原已安装函数有限替换（`publication_ready,read_publication_batch,change_published_listing/current_listing_revision` 后两者为新增后再次替换；按实际去重比对），8 新索引（含 PK/unique/partial），不新增触发器/角色/成员边或业务记录；从原 13表/26索引/28 W04 函数/5 guards 预期成为 16表/34索引/43 W04 函数/5 guards。实际前像及定义/依赖以受审制品和目标目录读回为准，不把计数当完整安全验收。三 caller 只新增 10 项窄 EXECUTE，最终 20：

| caller | 原保留 | 新增（only） |
|---|---|---|
| draft | authorize, read_publication_batch, upload_and_publish_batch, resolve_upload_identifiers | save_admin_drafts(jsonb), read_admin_drafts(text[]), publish_admin_drafts(jsonb), list_admin_products(text,integer), change_published_listing(jsonb) |
| proof | proof_scope, proof_scope_for_upload, record_ownership | published_proof_scope(text,bigint,boolean), record_published_ownership(jsonb), published_operation_proof_scope(text,bigint,text) |
| review | approve_admission, read_review_status, revoke_admission | approve_published_sale_right(jsonb), revoke_published_sale_right(text,uuid,text) |

拒绝 PUBLIC/anon/authenticated/service_role、跨 caller 执行、grant option、直接表/列、默认权限扩张；复核每个 definer 固定 search_path、所有者、角色 SET-only 边和原 closed guard；backend NOINHERIT、仍无直接有效 EXECUTE，只有对应 SET LOCAL 路径。无新支付/订单/生产对象。

4. **backend LOGIN/TLS 和关闭态部署（另批）**：三个独立密码/现有 session/direct 5432 TLS verify-full，逐一限定角色（review 仅独立责任人私有执行）；仅部署 exact 合并候选 existing Edge function + Staging management build，原 `verify_jwt=true`，`W04_OFFICIAL_UPLOAD_ENABLED` / `VITE_W04_OFFICIAL_UPLOAD_ENABLED` 均 OFF。只私下配置既有 target-bound project, publishable Auth key, exact HTTPS origin, CA、upload/proof 两个密码及已有合法 provider；不新增资源/域名、不得使用 service_role 或 reviewer secret。关闭态 503/无 DB/provider 读取，错误 origin/target fail-closed；不把 PR preview 当 Staging deployment。
5. **限定管理验收（另批）**：只在 #1–4 独立通过且 owner 授权后限定 Staging 开两 flag；严格限制现有 root AAL2 与明确资产集合，官方公开目录/购买/checkout 持续关闭。可用同一已审核的合法五类代表资产，原生 reviewer 真实记录 owner+sale rights；不要求任何私钥、助记词或余额，不涉及转账/售出/退款。原验证身份/记录不得删。

### 3. 一次真实非资金验收矩阵（不是已运行）

| 操作 | 最小动作及验收 | 阻断/后验 |
|---|---|---|
| 身份与列表 | data-free check_access，普通账号/AAL1 拒绝，专属 root AAL2，读取初始列表/版本 | 不调用 provider，不修改；Bot HOLD |
| 五类新增/草稿 | 单 Username 保存、编辑描述/GRAM；四件（+888、Gift、Channel、Group）合法混批草稿；独立 reviewer/verified scope；读回各行 | 非法/重复/跨角色整批无 mutation，历史/库存占用不增；gift 官方 URI，不上传人工图 |
| 挂牌 | 从草稿逐件或单/批 publish（现后台逐件发布，可信后端批量 publish 支持），核对原 ID、CAS version+2、reserved、checkout=false；另可按批准范围复用 one-step | 过期/错误证明、库存问题失败不部分挂牌；拒绝重复 |
| 改价 | 同一可售测试商品固定 GRAM→anchored USDT 或反向，证明过期但授权仍有效时以现 provider 刷新 | ID不变/version+1/旧价格保留，同价/旧 version 拒绝，旧订单快照不变 |
| 销售授权续期 | 独立 reviewer 以当前 version/新 review refs/真实有效期批准，root 点击续期，真实 provider 校验 | 无新 grant/失效/错版本拒绝；price 与 ID 不变/version+1，已下架时仍下架；不等待实际授权过期或伪造数据 |
| 下架、复牌 | 显式下架 version+1/reserved；已下架商品新 review grant + 最新确权后复牌 version+1，ID/price 持续一致 | 无新 grant 不复牌，续期非复牌，硬撤销/已售/旧版本拒绝；只用既有合成 CI 验证需要伪造售出/并发/错误数据的场景，不写真实资金/库存模拟 |
| 最终只读独立后验 | 对已批准测试 asset keys 计数/版本/operation + sanitized ACK；库存不释放、历史关系、review proof/grant 引用、新表 RLS/ACL、旧订单/生产资金/legacy 数据无变更，checkout=false | 结果不明只读验证，不重发，不删资料；测试数据保留、清理独立批准，真实公开交易继续 HOLD |

### 4. 停止及回退

提交前任何额外 ACL/跨角色、未知记录、错误 target/版本、证据不完整、独立 verifier/reviewer 不可用或 staging/生产边界不符即 HOLD，单事务未 COMMIT 则回滚。COMMIT 不明，独立新连接只读核对记录/版本/部署 hash，禁止自动重试。提交后先另批关闭 W04 服务/前端暴露及专用 LOGIN（保持旧系统无 fallback；避免影响未知在途），保留全部正当 grant/revision/hold/订单，不 DROP/CASCADE 或回退旧 reader 使下架商品重新可售，使用受审 forward correction；实际恢复只能按新批准及现有受保护前像/差量，不能重放 R2 或建 R3。生产、支付、真实出售/退款、Bot 开放始终另批。

---

Owner decision 2026-12-22 (#23): stable product ID; every price change is a new version in fixed GRAM or anchored USDT; renew with new effective authorization and fresh ownership, no fixed term or root override; delist stops sales but retains reservation/history/paid orders; relist revalidates grant/proof/stock/CAS. This slice implements **reprice, delist, current management list**, not renewal/relist or HTTP integration.

## Installation/dependencies (review only)

Base: actual #88 candidate `b9bda629443051bea73ebd549c9bd1c0639acbf9`. New `supabase/operations/w04-official-published-revisions.sql` follows the four installed W04 operation files. None of those files or historical migrations changed. It does not incorporate or replace the unmerged #89 pure contract or #90 draft API; no merge bypass. It is compatible at the first-publication SQL level with the draft/hold/publication design, but **combined candidate CI/integration review remains required**. After #90 merge, update the published branch of its exact-draft read to return the current listing version or use the management-list/read-listings contract; never use the initial draft/hold version for published lifecycle CAS. No separate website, cloud project, role, LOGIN or checkout activation.

- Initial immutable `official_catalog` row holds first product ID, price/version and grant; append-only private `listing_revision` rows hold subsequent operation/price/version/actor/time. Original catalogue, draft, commercial, published hold, legal grant, legacy inventory and orders remain untouched. The table has RLS and no table access for any app caller; only narrow typed definer functions with existing root authorization.
- `change_published_listing(item jsonb)`: supplied assetKey, expectedVersion, operation `reprice` plus priceMode/priceUnits exact decimal-unit string; or `delist` with no price fields. Result assetKey/productId/version/state/priceMode/priceUnits. Unit scales remain the existing nine decimal GRAM and six decimal USDT; no float or FX conversion in this stage. A fresh eligible grant/ownership and current reserved stock are required for price changes; existing provider observation and stock guard reused. Explicit delist succeeds even on a revoked/expired grant because stopping sales cannot require continued eligibility, and never allows another sale. Legacy readers see unavailable on explicit delist; fresh proof alone cannot undo it. CAS locks catalogue, revision unique key and existing stock epoch protect competing writers. Sold/blocked/revoked/stale proof rejects reprice; Bot remains HOLD.
- `list_admin_products(after_key text,page_size integer)`: bounded keyset pagination 1–50; returns items and nextCursor, with assetKey/kind/productId/version/state/name/description/priceMode/priceUnits/productMetadata/checkoutEnabled=false. Explicit delisted distinguished from unavailable; drafts included and unreserved, original gift presentation only. No raw evidence/reviewer/actor data. Cursor is an asset key; refresh after changes. Unauthorized/malformed input fails; no default public access. Both functions only executable by the existing closed draft caller; no real role activation.
- `read_publication_batch` keeps prior response shape and now projects latest version and price; `publication_ready` retains previous exact eligibility predicates and adds explicit delist denial. Future checkout must use current version and refuse unavailable; checkout still disabled. No financial behaviour changed. No paid-order table changes; actual order snapshot integration in W07 still requires separate acceptance.

## Validation and rollback

Local isolated PG17.12, minimal synthetic native root: `python3 tests/w04/postgres-published-revisions.test.py` (loopback, database w04_revision_test, postgres; disposable only). Initial syntax check exposed PL/pgSQL CASE parentheses; corrected before PR. Final ten grouped checks pass (five types, both modes, stable ID and append history, CAS/concurrent writes, expired/revoked/sold stops, delist, preserved paid/hold, list/draft/gift, ACL/invalid shape). The existing mandatory DB fixture invokes the new targeted test on disjoint assets after existing synthetic regressions; no workflow/check changes. Also validated combined isolated order: exact #90 draft forward SQL and twelve synthetic groups, then this new revision SQL and ten groups in the same disposable database (first local invocation omitted the required --existing-w04-fixture argument and the guard refused; corrected invocation passed). This is relevant new-delta compatibility, not historical real acceptance. Full PR CI and actual review pending on submission. No real historical P3/P4/R1/R2 replay.

Before live installation: review exact forward SQL and combined PR results; owner approves actual isolated Staging change with precise scope, target and evidence; reuse current backup/evidence and review only relevant delta, not historical re-acceptance. Keep rollback as transaction rollback before commit. After successful installation with real lifecycle records, **do not drop revision history or roll back readers to original price**, which could reopen delisted stock. If defect, disable management/checkout access and use reviewed forward correction preserving history. Hosted installation, actual root privileges, real proof and deployment not authorized here.

## Remaining shortest operational path

1. Independent review #89/#90, sequential candidate merge and mandatory CI; review this incremental PR, freeze combined DB/API contracts.
2. Implement independent new sale-right version (retain original grant/history, do not mutate FK target), latest provider proof bound to that new grant, revoke/expiry and stock checks. Renew must not revive manually delisted state; explicit relist requires effective new grant, latest proof, stock and CAS. Never use root bypass; no fixed duration. Integrate with same existing review/proof backend paths instead of new identities/tools. Genuine Bot ownership still separately HOLD.
3. Connect existing trusted handler/native repository to list and lifecycle methods; use existing authorization + parameterized SQL/transaction + strict ACK + unknown-commit reconciliation. UI in existing AdminCenter: list/new/edit/save/publish/reprice/renew/delist/relist with versions and clear states, no new admin site. Existing one-upload path preserved. Check #24 and coordinate ownership before UI changes.
4. Assemble a single forward SQL delta plan (original operations preserved), exact Staging deployment and realistic test matrix: five kinds, single/batch save/read/publish then reprice/renew/delist/relist; reject stale CAS/authorization/duplicate inventory/invalid proof, preserve paid snapshots; Bot wait for actual proof. Owner separate authorization for migrations/real backend login and HTTP deploy; real root requires existing native MFA + nonfund wallet-control proof. Issuer pin HOLD, do not invent signing root. Root/3 minimal backend authorization paths and independent acceptance only by their separate permit. Actual purchase/checkout/funds remain disabled and separately approved. 


## 2026-12-22：最小 forward delta 离线审查（仅测试，非安装或签发）

#94 精确 HEAD `67835cbc1c34bfa2993853e068810dcf961be3a9` 业主批准合并，候选 `a14b204bad810b3360c7f95865ef5e16156835aa` [push CI 51024201500](https://github.com/jill0010/ton-marketplace/actions/runs/51024201500) 19/19；#89 仍独立 HOLD。四个原 forward SQL 不修改。已准备 REVIEW-ONLY 外壳，精确 SHA256 `95ed74b1ab8cb8a988ffa057c3c5d263be1b4ca0d1b1915bb04629fa81cf9ed7`，PG17/127.0.0.1/w04_draft_test guard、一笔事务、原始10 caller EXECUTE → 20、3新私表 RLS/owner-only、ROLLBACK；本 PR 唯一新增的数据库测试在原 disposable fixture 的原始四源安装完成、业务 delta 单独执行之前调用同一字节审查包。新增检查：精确外壳成功全回滚、事务内 3表/8索引/15函数且 role/membership/guard 无增量、前/后意外 grant 拒绝，比较原 catalog/权限/合成业务 rows 等；结果以 exact PR CI 实际日志为准。任何失败不降低门禁；不启动真实安装、不重放原 W04/P3/P4，不构造实际 COMMIT 执行件，原历史迁移账本不改。

前端同一候选精确源本地封闭构建（合成 .invalid URL、公开占位 key、W04 flag=false），不作为正式部署制品、无真实 Staging HTTPS 来源或 Auth key。普通商城本身存在原生产/Mini App 配置，实际 Staging 部署前须审核生产端点隔离，禁止直接上传合成 dist 或整个现有商城。可信签发人及私钥托管尚无法确认；历史已签发许可证公钥和旧签名可离线验证，不能作为新授权或证明当前私钥可用。新可信签发人先由业主明确指定、独立核对 Ed25519 SPKI SHA256 并另批信任绑定；不得自任签发者、随意生成信任根或重用旧签名。实际部署、钱包签名、权限激活、业务和资金全部独立审批，#89 安全独立审查 HOLD。

首个 #95 HEAD `b9d5875a7d2624140112521ce31791083412cd22` 的 CI run 51030954209 database-rls success，但完整日志未出现 4 条新 review PASS；精确 diff 证实新 hook 错把换行写成字面反斜线+n、调用注释化，不能宣称新测试通过。仅修正 hook 实际换行（非工作流、安全门禁或测试合同变更）；保留原运行证据，新 HEAD 重新执行强制 CI，须出现 4 条专属 PASS 日志才验收。

第二个 #95 HEAD `321a51bd200b8961c3accaecc220bc88f9f81526` run 51032062536 的 database-rls job 157558621508 在新增 test 的 server-side loopback precheck 拒绝 runner host 到既有 PG17 service 的 Docker bridge（test line 40；实际 review body 未运行），保留失败、不重跑。原精确 review guard 不能放宽。仅在 GitHub Actions 已存在的固定 digest PG17 service 内，通过校验容器 image、唯一 127.0.0.1:5432 port mapping、synthetic fixture env、同一 PG system/database identity，再 docker exec psql 容器内 127.0.0.1 测试原字节 review；没有创建新容器、没有 workflow/保护规则/原 SQL 改动、仍 ROLLBACK。若不能确认同一容器则拒绝。新 HEAD 的四组真实专属 PASS 与强制 CI 待读回。


## 2026-12-22：最小 Staging 专用管理端构建（离线候选，非新网站）
基线 #95 merged actual candidate `b8d8e5ba5fcedb2b6ff19d6ab3b9fb0737083067` [push CI 51034550760](https://github.com/jill0010/ton-marketplace/actions/runs/51034550760) 19/19；本次业主批准隔离开发、离线验收和 PR，#89 独立安全 HOLD。临时验收入口仍为 /admin/products；最终接回现有统一管理后台，不重开发网站。正常 Vite 配置/商城/App/Mini App/旧后台路由/钱包/锁/后端及 SQL 不改。
- 单独 `vite.w04-staging.config.mjs` + 专用 HTML/entry：只构建 W04OfficialUploadEntry、OfficialProductUploadPanel、原 Auth/MFA 控制器及严格 API。NativeAdminMfa 要求显式 client；AdsAdminMfa 保留原 legacy default wrapper。独立构建以精确审阅本地源闭包过滤 chunk（含 lazy），不复制 public 目录、生产 manifest、共享 client、TonConnect 或 Mini App。OFF 默认且不嵌入继承目标/key、不加载 Auth chunk，错误路径/域名/query/hash/非安全非顶层仅 HOLD，不回退任何旧模块。现 guard 拒绝已知生产 project ref、正式域名、原 Pages preview 家族和独立 proof origin；配置 exact origin/ref/URL、公用客户端 key，实际目标/公钥真实性另批核验。
- 离线构建命令（仅 OFF，无真实配置）：`VITE_W04_OFFICIAL_UPLOAD_ENABLED=false node node_modules/vite/bin/vite.js build --config vite.w04-staging.config.mjs`，独立 `dist-w04-staging/`，非普通 dist，真实目标构建/部署另批。主动 true 仅合成测试，实际 Staging origin 未定。本 profile 禁 dev、禁 .env 自动加载。_headers + meta CSP OFF connect-src none；ON 仅 exact target HTTPS Auth/Edge；CSP/host exact headers 实际部署另批独立验证。_redirects 仅 /admin/products；错误入口在 SPA fallback 仍 HOLD。实际配置使用现 VITE_W04_ADMIN_ORIGIN、VITE_W04_TARGET_PROJECT_REF、VITE_SUPABASE_URL、VITE_SUPABASE_PUBLISHABLE_KEY 及旗标，禁止 secret/reviewer password。
- 本机锁匹配依赖 TS build PASS；4 组新定向测试 PASS（OFF继承配置、ON精确路径/CSP/实际 W04 chunk/样式、8个拒绝配置、origin alias/route guard）。本机 Chromium launcher 可见但实际二进制缺失（退出127），首次浏览器 smoke 未运行成功；新增专用 Chrome DevTools pipe harness 复用 existing CI loopback-only runner，无新工具/依赖/服务/CI job，真实浏览器合成结果及19/19以该 PR 实际日志为准。现有原 4 个 forward SQL 与旧安装原10 ACL/后续20 ACL顺序不改。回退：未合并关闭PR，已合并仅另经审批的候选 revert，真实环境尚未动。
- 业主确认 **统一商城合同**：普通客户商品与官方六类共用分类、搜索、排序、列表、详情、付款确认页面，不差异布局；后台身份/上传、收款路径、费率、交付流程按商品来源服务端识别。官方仅 GRAM 实付，固定 GRAM 或实时 USDT 锚定、独立官方钱包直收、不进托管；用户普通商品原托管/合约/旧订单不变。本切片不更改付费路径或开放购买。后续 W05/W06/W07/W08 统一集成验收：同分类/检索/排序/详情/确认一致，官方验证授权/库存/版本，Bot 未验收 HOLD；两类服务端支付分流、独立费率、交付/退款按各自门禁，旧客户订单/价格/合同与资金配置不变。实际业务验收、报价与交易/资金单独审批。
- 签发者单列[最简方案](W04_TRUSTED_SIGNER_MINIMUM_PLAN.md)：业主可拟任密钥持有人；独立签发/执行/审核责任原要求不变，不能自签自验冒充独立，#89 HOLD。仅方案，不生成真实密钥/公钥 pin/许可证，不阻塞普通业务开发。

首次 #96 exact HEAD `2b2d235d0ca0eb3e315bd2bd6dbfbbf37af6a3d2` [51039553483 / browser job 157584201609](https://github.com/jill0010/ton-marketplace/actions/runs/51039553483/job/157584201609)：新 build isolation 4/4 PASS、真实 Chromium OFF 四路 HOLD/no nonlocal request PASS；后续 ON 路由等待探针 Runtime.evaluate exception（原探针未判空 document.body），未完成 ON/登录验收，保留失败日志。仅将 fixture DOM 等待探针判空、输出合成 route 与异常类型便于定位；未改变应用、CSP、安全门禁、测试验收条件或 workflow。新 HEAD 正常19/19强制 CI 及实际 browser PASS 待读回，不重跑失败 SHA，不当作已修复实际业务。
