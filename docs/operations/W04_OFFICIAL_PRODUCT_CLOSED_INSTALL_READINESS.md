# W04 — 最小闭合安装准备与五类真实上传验收（仅离线）

## 2026-12-22 W04-Bound-Proof / Listing Lifecycle（独立离线候选；尚未合并、非执行许可）

[#23 领取](https://github.com/jill0010/ton-marketplace/issues/23#issuecomment-7920733007)。#88 exact HEAD `55606e55c8f831f2d6ef5505596dbbcc8a54e4f4` 经 owner 批准与 [PR CI 50851108691](https://github.com/jill0010/ton-marketplace/actions/runs/50851108691) 19/19 后合并至 `b9bda629443051bea73ebd549c9bd1c0639acbf9`，[push CI 50852705319](https://github.com/jill0010/ton-marketplace/actions/runs/50852705319) 19/19；main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5` 不变。上一轮独立 Cloudflare Pages Direct Upload 项目 `w04-staging-proof-capture` 已经初始化（Free、US$0，无 Git/custom domain/绑定/部署；不需要占位上传），供应商分配精确 origin `https://w04-staging-proof-capture.pages.dev`；尚非可访问证明页。原商城自动 Git preview 不是本证明页，也不是生产发布；不改原商城配置。实时后续以 Issue 为准。

### A — 精确 origin 隔离构建及签名执行器准备

- 只复用已锁 SDK、原 build / capture contract / 私有 native Auth 和 TON Proof verifier，唯一 injected bridge `tonkeeper`。当前 unsigned HOLD 许可的目标摘要来自原私有绑定；真实专用 Ed25519 签发公钥尚待确认，不能拿旧消费许可证、任意公钥或普通钱包 key 代替。**隔离构建仅用未导出、未签名的合成临时 key 的公钥；不是 release 制品、不得部署。** 本机清单 7 文件 172944 bytes SHA256 `ea0a087e042f2053034f3a9414e8112106a3b8a9d6d1e0d6e73434cfe0dd8cc8`（仅 fixture manifest，不是签发材料/上传包 hash）；白名单、精确 manifest origin/icon、no-store、CSP self、no-frame、无 map/秘密文件检查 PASS；真实配置/公钥和最终制品 hash 均 HOLD。私有原始配置、制品、nonce、私钥、Auth token 不入仓库。
- `scripts/w04-activation/capture-intent.mjs` 只实现**审查**边界：合成签名 envelope 的固定域/target/候选/源清单/制品/前像/审查摘要、permit/actor/session/wallet/窗口绑定；30 分钟最大、单个挑战 300 秒最大；导出精确八字段 preimage，校验同固定 Ed25519 公钥的 detached signature，拒绝漂移、过期、错误签名。此 review-only envelope **不是实际许可、不要求 owner 多签一种许可**；未来集成原 owner-local issuer/permit guard，不再造第二信任根。无真实签发、登录、数据库连接、交易、部署、自动重试。原实际执行 wrapper（正式许可签名、单次持久 lease、实际当前 preimage/managed event、参数化事务和独立后验）未闭合，仍 HOLD；这不是可运行实际激活器。
- 限域测试：`node --test tests/w04/capture-intent-review.test.mjs tests/w04/official-listing-lifecycle.test.mjs` 10/10 PASS（3+7），复用验签源生成后 `node scripts/prepare-w04-closed-install.mjs --activation-proof-module > scripts/w04-activation/proof.generated.ts && node --test scripts/w04-activation/capture-intent-evidence.test.mjs` 2/2 PASS；实际依赖锁定，合成 V4R2 TON 签名 + 模拟 native AAL2/TOTP → 原 verifier；错误 nonce/session HOLD。未重作 #87 browser 或 P3/P4、R1/R2 历史真实验收，也不代表真实 Tonkeeper/HTTPS/Auth/钱包控制通过。
- 钱包控制证明是**当前已审根激活安全契约的必要条件**（专属非资金授权钱包 + 原生 AAL2/TOTP + 单次 nonce/target/session）；不是 TON/Supabase 所有 root 的通用硬性条件，也非 W04 业务离线开发门禁。无证明不能按现行已审契约激活；不通过伪造 proof、service-role、旧 root、设定元数据绕过。
- 最短下一步：确认本次原机制可信公开 PEM/pin（仅公钥）、在已审精确源/锁/真实 target 下重构发布制品及落实原单次执行 wrapper，独立审查/固定最终 manifest/包 SHA；另批独立 Pages 直传并实际 HTTPS/headers/逐字节后验；另批原真实激活许可（含当前前像、备份有效、无其他写入、30 分钟窗口、实际 managed DDL 增量）；owner 在私下完成 native MFA + Tonkeeper 仅控制签名（绝不交易），核验后才允许一次 root+3 NOLOGIN SET-only 并独立后验。未签发、未消费、未启动窗口；不建立 R3。

### B — 商品改价、续期、下架（独立，不等待 A）

- 已读原四份已验收 W04 SQL 和现 handler。现有 `official_catalog` 按 asset PK，`protect_published_hold` 禁变更已发布 hold；现 `approve_admission` 拒已有 evidence 且 `proof_scope_for_upload` 拒已挂牌/占用资产。旧 SQL 必须保持字节一致，不能把取消、重新上传、释放库存或更新旧版本当作生命周期。当前 handler 仅上传/读取/识别/检查，无三个生命周期 endpoint。
- 新隔离 `supabase/functions/_shared/w04-official-listing-lifecycle.mjs` 提供纯命令规划和未接线的原子事务 port；严格 action、asset/version、价格十进制（nano GRAM / micro USDT、无 float），根授权前后门禁、排序锁契约、批次 CAS ACK、失败闭合/无自动重试。稳定 productId / assetKey 和原版本、到账/付款快照、reservation；五类，不增加 Bot；checkout 永远 false，不改支付币种、钱包、手续费、汇率或资金。
- **待 owner 确认的保守离线设计**：改价须有效原授权/确权、追加版本；续期不是根手工延长销售权，需全新独立 reviewer grant + 最新 observer proof 且有效期实际延续，保留原 grant 与原历史记录，不自设固定天数，读取可用性仍受 proof freshness 与销售权期限共同约束；明确撤销、售出、blocked 或已手工下架不由 renew 恢复。下架可在过期/撤销时关闭挂牌，保留占用、版本和已付款交付快照，不自动回流普通卖家，重新挂牌另审。以上是保守候选而非已确认的新增经营规则，不提供实际公开购买功能。
- 7/7 新测试 PASS（包括原始版本不变、十进制、错误身份/授权/证明/库存/版本、过期/撤销、原子模拟 rollback 和 ACK）。**未实现真正 Postgres 迁移/锁/ACL/HTTP 路由/UI/线上行为**：后续另建最小前向 append-only revision 与 reviewer/observer 续期授权历史、不可变订单引用、现有占用 fence、本机 disposable 事务测试；锁定 native root/actor/session + 库存/所有权/销售权 revocation 与旧新版本，精确 CAS、统一读取有效状态，交易/付款快照保护保持关闭。实际 DB/部署/商品发布及资金均另批。#24 角色 C 仅协调 API 候选，不把尚未存在的 endpoint 接入 UI。
- 只提交本次代码/测试与永久台账，原四 SQL、CI、锁文件、main、生产资金、P3/P4/R1/R2 不改。合并前新的精确 PR HEAD/19 项 CI/无冲突/审查与 owner 精确审批；CI 和实际状态独立读回，不自审代替独立审核。

## 2026-12-22 W04-Proof-Capture-Hosting-Plan（拟定，未创建或部署）

[实时 #23 领取与方案](https://github.com/jill0010/ton-marketplace/issues/23#issuecomment-7919694941)。

**Owner 决策：** 单独 Cloudflare Pages Direct Upload 静态项目，不连接现有商城 Git 项目、不绑定正式域名；现有电脑 Tonkeeper 浏览器扩展。只准备方案。#87 exact HEAD `159a5bd33036cb4614b76719e639ee0af181e8f5` 经 19/19（[50848627062](https://github.com/jill0010/ton-marketplace/actions/runs/50848627062)）、无遮挡的 scoped review/无冲突及 owner 精确授权已 MERGED，候选 `a54fdc7d299b83d4b1580c8a593ecbfff1071df5`，新 [push CI 50849637582](https://github.com/jill0010/ton-marketplace/actions/runs/50849637582) 已独立读回 completed success，19/19（其后状态以实时读回为准）；main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5` 不变。原 #87 PR 触发既有商城 Git 集成自动 preview（并非本证明入口）；绝不能拿该项目或任何预览/分支子域作证明页，不改其设置。签名执行器、实际许可及激活仍 HOLD。

### 严格分阶段门禁（不是执行许可）

1. **仅方案（当前）**。复用 #87 静态入口、原私密 verifier / native Auth 路径、现有 SDK 5.1.2，不做第二实现、不开新付费资源、不新建项目、不部署、不实际签名。官方 [Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) 支持预构建静态目录；控制台实际可用功能、费用和资源归属仍须在批准前确认，不承诺价格。只选独立 Direct Upload，不选 Git integration / Workers / Functions /自定义域、KV/R2/D1、绑定变量/Secrets、analytics。项目名可拟 `w04-staging-proof-capture`（仅建议、未占用/未确认可用）。
2. **项目/精确 origin 审批（待批）**。审批只允许在同一 owner 确认的 Cloudflare 账户创建一个隔离直传项目，且若供应商必须初始上传才分配域名，仅可上传惰性静态 HOLD 占位页（无表单、JS、钱包连接、任何凭据/接口/证明、禁止索引）；此也属于部署，必须被明确批准。先取得供应商分配的实际 canonical `https://<new-project>.pages.dev`，验证项目归属/新项目与原项目独立、无需付费/额外资源/自定义域/现有项目改动；未知/冲突则 HOLD。不使用预览 hash 或分支 URL，不使用 freegment.com、www.freegment.com、ton-marketplace-cvj.pages.dev 及其任何子域/别名。现代码拒绝已知精确生产 host，运营层额外拒绝所有既有项目别名；不得用外观相似域名。无需实际云数据库或任何真实登录。禁止擅自创建、删除、回滚其他资源。
3. **wallet + public-only config / artifact 审批（待批）**。官方 [TON Connect v2 registry](https://github.com/ton-connect/wallets-list/blob/main/wallets-v2.json) 对 app_name tonkeeper（当前显示 Keeper）列出 JS bridge key tonkeeper 和 Chrome/Firefox；[官方入口](https://tonkeeper.com/) 与 [bridge spec](https://github.com/ton-blockchain/ton-connect/blob/main/spec/bridge.md)。选择仅 `walletSource: {jsBridgeKey:"tonkeeper"}`，不启用 QR、SSE/universal link、发现、第三方 bridge。owner 设备上核对官方扩展来源/发布者、实际版本与支持的 injected provider，禁止从聊天收集任何钱包地址/余额/助记词/私钥/密码/OTP；仍未验证真实设备或 ton_proof 兼容性。无兼容性则 HOLD 且另审，不扩大 CSP。精确候选源码 SHA、锁及 config 固定：仅四字段 origin（精确新 HTTPS origin 无尾斜杠）、targetSha256（实际唯一 Staging ref 的 SHA256）、publicKey（已审同许可可信 Ed25519 signer 的 canonical base64 原始32字节公钥，绝非新任意生成信任根）、walletSource。无默认/真实身份/地址/session/签名 key，仅 owner-local public config；公钥/目标哈希和实际 origin 绑定须独立审核。
4. **隔离 build/制品审批（待批）**。经确认源 SHA 与上述 config 后全新隔离工作树，`npm ci --ignore-scripts --no-audit --no-fund`（锁定依赖，非历史验收重做），`W04_CAPTURE_CONFIG_FILE=<owner-approved-public-config> node scripts/w04-proof-capture/build.mjs`（POSIX 语法，owner Windows 可用 WSL），仅新空 `scripts/w04-proof-capture/dist`，绝不发布普通商城 dist。白名单 index.html、assets/ 哈希静态 code/css 与 SDK chunks、tonconnect-manifest.json、wallet-proof.png、_headers（平台控制文件非网页资源）。禁止 .env、map、private key、proof/challenge/receipt、native claims/actor/JWT、functions/worker、真实业务数据/生产文件。生成逐文件相对路径/字节长度/SHA256（排序）及总 manifest digest/实际上传包 SHA256，外置私有保留原审查制品；任何 source/config/hash/内容变化重审。禁止从远端动态下载未知代码；不上传任何包含私有 evidence 的目录。只误发无凭据惰性占位页可视为第一阶段，实际证明制品须另批。
5. **实际直传/独立 HTTPS 后验审批（待批）**。只有 owner 精确批准独立项目标识、canonical origin、source/build/config/artifact digest 和静态范围，才直传唯一制品。独立取回 HTTPS root/JS/CSS/manifest/icon 的实际响应、对照原清单逐字节 SHA256/类型/安全 headers，无第三方注入、内容转换、额外资源/Functions 或请求；只允许新项目 canonical 根路径，无 query/fragment/iframe、跨 origin redirect；平台 HTTP→HTTPS redirect 不是放宽应用 gate。manifest/icon 必须公开可取、HTTPS 200、无登录/redirect、manifest 的 name/url/iconUrl 与精确 origin 一致，icon image/png。未知路径绝不激活（即便 host SPA fallback）；_headers 不得被公开作为内容，且必须真实强制。核对 [Pages headers](https://developers.cloudflare.com/pages/configuration/headers/) 静态响应适用，不能用 Functions 绕过。检查下列全部 headers：Cache-Control: no-store, max-age=0；Referrer-Policy: no-referrer；X-Content-Type-Options: nosniff；X-Frame-Options: DENY；X-Robots-Tag: noindex,nofollow,noarchive；Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()；CSP default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'; worker-src 'none'。不把 noindex 或签名 gate 误称为访问控制；静态页/manifest/icon 本身公开（owner 已知），不是后台入口；无有效签名 challenge 无 capture。Cloudflare preview 访问控制不等于主 pages.dev 保护 ([preview 官方说明](https://developers.cloudflare.com/pages/configuration/preview-deployments/))；若未来要求私有访问需另审且保持 manifest/icon 兼容。仅无真实签名的空页 / 合成无效挑战拒绝检查；不得以真实凭据登录/发真实挑战或以 UI 自称 proof crypto PASS。不授权原商城 preview/生产环境部署。若实际 hash/headers/域/扩展/费用不符，立即 HOLD、禁止使用该 origin，单独请求仅对该隔离项目撤回到已审惰性页或关闭的许可；绝不自动删除资源/改生产或回滚数据库。
6. **真实权限激活（独立于 hosting，原限定授权仍待条件全备）**。独立 host 实际验收通过也不是权限激活。签发未来私有 owner-local 执行器前核实 #86 原 SQL + signer/实际 target/preimage/managed ALTER SEQUENCE event 规则、exclusive attempt marker、当前 R1/R2/加密差量和独立口令可用、安静维护窗口条件仍新鲜；签发并核验一次性许可，原生 Auth/MFA 仅在私有 executor 完成（网页不收 Auth），只从同一私有真实 intent 产生精确 8 字段、最长 300 秒的签名 projection；使用新 origin 精确挑战，Tonkeeper 仅 ton_addr+ton_proof，用户看到交易/付款/资金请求拒绝。网页检查签名/目标/nonce/time/domain/地址/网络/shape 后只导出一次私有本地 verifier format，真实密码学、native AAL2/TOTP 绑定、nonce 防重放和单次授权全由原 reviewed 私有 adapter/verifier + signed executor 验证；原始 proof/签名 challenge 不得上传 Chat/Git/host。窗口最多30分钟，实际 root + 三最小 NOLOGIN backend SET-only 路径一次事务及独立只读验收，保持其他原状态；无 backend LOGIN/TLS/Edge/应用部署、商品发布、资金操作。FAIL/未知立即 HOLD，无自动重试/重新签发/延长窗口；不建R3、不重复历史验收。实际 permit 仍 UNSIGNED_HOLD 未消费，窗口未启动。

**验收与交接：** 此计划的完成仅表示部署步骤、隔离边界及待批 gate 已书面固定；当前不存在实际独立域、项目、制品 digest、真实扩展/host 验收或签发。合并后 CI 已核对 19/19；经独立文档 PR 记录 readiness + HANDOFF（只文档、未授权合并任何后续 PR）；资源创建、惰性占位页、实际构建、上传/部署各在适当阶段取得明确 owner 批准。原商城自动 Git preview 不是证明页，绝不将之用作真实验证。

## 2026-12-22 最新候选：W04-Proof-Capture-Entry（独立静态入口，非部署）

Owner 已明确批准限定一次实际 root + 三 NOLOGIN backend 激活及独立后验（原 R1/R2/加密差量/口令可用、无其他主动变更、最长30分钟；专属身份原生登录/MFA/非资金钱包控制证明），后又确认没有或不确定存在真实独立 HTTPS proof 网页，批准先准备最小隔离入口、部署另批。[授权与领取 #23](https://github.com/jill0010/ton-marketplace/issues/23#issuecomment-7918947850)。#86 已合并候选 `57f0e118949bd2788d88a695401c144f370b7e04`，旧 push CI 50841877816 19/19；原私有未签发草案不变，未开始真实维护窗口、未消费实际激活。Staging 只读管理部署元数据当前仅原 Telegram login；不能据此认定网页不存在，也未证明真实 HTTPS capture。 

新增 [独立 capture 代码/契约](../../scripts/w04-proof-capture/README.md)，不进入既有 app/Mini App 构建、不改 package/lock、原 P3/W04 SQL 或 proof verifier。原生 Auth/MFA 永远在未来私有 owner-local 执行器内部；静态页仅接受固定 origin/target SHA256/已固定同许可 Ed25519 公钥、与实际私有 intent 同 nonce/permit/wallet/time、最长5分钟的签名 projection（无 actor/session/JWT/密码）。签名/无配置/跨目标/生产域/超期/错误 wallet/network/domain/StateInit/nonce 拒绝，精确 SDK 5.1.2 只请求 ton_addr + ton_proof，内存 protocol storage/analytics off/关闭原 SDK 原始 console sink，一次本地导出原 verifier 格式，界面不宣称密码学验证或任何权限激活；真正防重放/验证/事务仍由签名执行器、nonce/native session 与独立后验闭合。精确独立 HTTPS manifest/安全 headers（CSP self+经批准 bridge、no-store/no-frame/no-referrer）、新空目录构建；仅审核一钱包 injected 或同设备官方 universal link，未接桌面 QR/其它 transport；远程桥和真实钱包尚未试。不能将钱包挑战/凭据上传 Git、host 或 chat。

隔离证据：锁定根 package/lock blob 不变，npm ci --ignore-scripts --no-audit --no-fund PASS；node --test tests/w04/proof-capture.test.mjs 6/6 PASS（签名/shape/拒绝/单次/构建）。独立 Python Playwright Chromium 141 fixture smoke（tests/w04/proof-capture-browser-smoke.py）PASS，实际锁定 SDK + 合成 injected bridge，签名挑战→一次私有 download、wrong URL HOLD、无外网请求/敏感 console/restore/transaction RPC；首次系统 Chromium 缺失，备用隔离工具成功，首次备用测试 CSP 禁 eval 的 harness 检查已改 locator 断言，不降低 CSP。仅本地合成、不是实际钱包密码学验收；真实浏览器/钱包/HTTPS origin/bridge、实际签发器/manifest、当前权限前像与 event 精确副作用、真实许可签名及激活独立后验均 HOLD。新测试进入既有 tests/w04/*.test.mjs，19项 CI 不变。PR/CI 实际最新状态以 #23 为准、合并单独审批。

**PR #87 首次 CI 修正（2026-12-22）**：精确 HEAD `bcb83e8ff31464c0f9320271165fa7787d21b347` run [50847860308](https://github.com/jill0010/ton-marketplace/actions/runs/50847860308) 的 dependency-and-release 在 pre-install W04 Node glob 因新加入的实际 Vite build test 找不到 Vite 而失败，后四项 skipped，保留失败、不重跑。拆分后原 W04 glob 仅六项无依赖签名/shape/拒绝/单次/headers contract；在新空目录只含源码且无 node_modules 验证 6/6。独立真实锁定 Vite 测试移至 scripts/w04-proof-capture/build.test.mjs，npm ci 后单独手工 1/1 PASS；真实 SDK + 合成 injected browser smoke 再次 PASS。既有19项CI、root package/lock、源 verifier、SQL不变。未修改门禁或历史验收，不引入 Vite 安装到原 release gate；新的精确 HEAD 正常 PR CI，实时 #23/#87。

下一步：精确 PR/19项 CI/Owner 合并批准之后，先选择已批准独立 Staging HTTPS host/origin/真实钱包 transport 并准备只含证明页的精确构建 hash、实际部署计划独立审批，不部署后台或 Edge；同时闭合原签名许可的真实执行器，受限私有投影签名、目标当前前像及新窗口，真实 native AAL2/TOTP 和 TON Proof 核验后才可能执行一次实际事务，独立只读回验收。未知 HOLD；不建R3、不重做任何历史恢复/安装验收，不改main/生产资金/历史账本，实际后端 LOGIN、业务发布、资金分别另批。

## 最新断点：W04-Official-Upload-Activation-Pack（2026-12-21；离线、未签发）

[#85](https://github.com/jill0010/ton-marketplace/pull/85) 已合并至 `740335ebba316afc3f7e88067a96a2c0bb05d639`，[合并候选 CI 50833305648](https://github.com/jill0010/ton-marketplace/actions/runs/50833305648) 19/19。复用 [#23 实际权限预审](https://github.com/jill0010/ton-marketplace/issues/23#issuecomment-7917285755)：3 caller/10 direct+effective grant/6 event exact，0 backend、0 root config/member/invite，P3 已目标绑定敏感谓词和 native helper 闭合（不需要给 authenticated/anon/service_role 开启 root EXECUTE）。**本工作仅候选代码，不含真实执行许可证或私有身份、钱包、口令、令牌；未连接 Staging，不重装/重验 P3/P4/W04、不重建 R3。**

### D. 单次最小授权候选

1. 私有可信证据：保留原 `v4-ops-wallet-verify/index.ts` 不改，固定原源码 SHA-256 `714d760133565dd35c6ab4d69941807d5f5ac784d2406ffe85de67f2cb4e3819`，复用原有 generator 显式 `--activation-proof-module` 只提取钱包版本公钥解析、TON Proof 输入/密码学验证，不提取旧 HTTP/生产 origin/service_role RPC。独立 `scripts/w04-activation` 锁定现有 Auth/TON core/crypto 版本及必需的 wallet constructor 包；原前端/Edge 根锁不变。仅加载原钱包构造器的子模块和相同 core 导出，不加载无关 API client；私有 Zod 间接依赖原审计有高危，单独固定修复版 4.6.7，真实签名重新验证，候选私有 lock audit 0（不是生产整体审计）。
2. 证据 adapter `target-auth.mjs` 固定已批准目标 ref / Supabase HTTPS URL / origin / 公开 key，复用 #85 target guard，真实未来调用必须先通过既有 owner-local 签名许可机制认证**唯一** intent（目标、已验专属 actor/session、非资金授权钱包、许可 ID、私有随机 nonce、最长 5 分钟），不将 intent 当作浏览器请求参数或 client 权限声明。使用实际原生 bearer 的 Auth getUser/getClaims、同 actor/session、非匿名、aal2、5 分钟原生 TOTP、未过期 token，再用已审 TON Proof 真签名/StateInit/代码版本/域名/nonce/时间/主网 -239 验证确切钱包；输出仅私有内存供本机参数化事务使用，不记录/上传原始证明。owner 在批准后用既有 TonConnect 请求参数与已批准 Staging HTTPS 域取得此次 nonce 的 proof（不发送链上交易、不提供私钥）；实际 proof/原生登录/MFA 尚未运行，若真实 Staging 没有可用的该域 TonConnect 捕获入口，只另批最小闭合接入，不改旧 RPC 或绕开签名。此候选**无自行签发、无真实数据库连接、无 CLI 登录/公开绑定入口**。
3. `supabase/operations/w04-official-upload-activation-review.sql` 明确 PG17 及本机 disposable DB/127.0.0.1 review guard，始终 ROLLBACK（禁止手工替换 COMMIT）。未来独立签发器须绑定已审代码/依赖哈希、原私有目标身份绑定/当次 permit、适用最小恢复前像/精确增量，外层固定目标项目/installer、租约/窗口/单次执行、参数化 claims/evidence（不接受任意手工 SQL/GUC 输入）；只有验证成功才启动一笔受控事务。内部复用原 P3 锁 481027、formal_session/recent_native_totp/proved_wallet、唯一 root 绑定与 W04 authorize；锁 native live session/root config/member；目标状态必须新鲜全空、拒绝已有 fast/session/proof 或其他根。仅用真实验签后证明建立事务内既有 wallet_proofs 行并消费，无持久 proof/伪造 Auth/fast session；新根 config 1、root member 1（已绑定 actor、空 scopes、revision1、无 expiry）、原 audit append 1，不安装历史 invite/redeem RPC、不给 authenticated/anon/service_role 额外执行权。为避免失败留下 audit identity sequence gap，锁既有审计表，严格检查 owner/increment1/cache1/no cycle，事务性 ALTER SEQUENCE RESTART 与一次显式 identity append；本机实测末段失败连序列也回滚。实际 managed event 对这项精确 DDL 的副作用尚须在新许可中按原 6 event 精确门禁验证。
4. 同事务创建仅三 backend NOLOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS NOREPLICATION，固定对应 caller→backend PG17 ADMIN FALSE/INHERIT FALSE/SET TRUE、grantor=原 installer；只接受 3 自动 owner ADMIN-only 边，禁止额外角色路径/直接表 DML/私有读/其他 SECDEF，原 4+3+3 execute 闭合及有效不变。review/fixture 无真实密码/LOGIN。后续真实许可中明确固定这 3 独立 backend 专用角色和新高熵私有凭据，仅在精确 root+role 增量门禁通过后独立批准 LOGIN（无 grant option；仅私下输入并安全存储，不能进 SQL日志/仓库/前端，reviewer 不加载到 Edge）；真实 TLS 新连接对每个 session_user/SET/负权限验收，独立 reviewer 控制。原闭合后验不为新增登录重跑，复用既有验收和本次预审，只验证本次增量。不得通过 service_role 或广域 PAT 代替。
5. 回滚：COMMIT 前任何异常完整 ROLLBACK；未知 ACK 不重试、独立只读判断精确 config/member/audit/sequence/role+edge 增量。已提交后必须先关闭 W04 两 flag/实际部署入口和三个独立池，确认无在途事务/新连接；单独批准精确反向操作：三个 backend NOLOGIN、REVOKE 对应 caller→backend 由同一 grantor；仅当绑定 member/钱包/revision 与本次成功记录一致时将其 active=false、revision+1，并追加明确撤权 audit。保留 root_config activated 防止重新 bootstrap、原 member/审计历史与安装，绝不删原账号/商品/历史、DROP 或旧 R2 云端恢复；未知路径/依赖时保持关闭并 HOLD。该逆操作是撤销授权能力而非抹除审计历史；本机合成测试验证三路径拒绝/root 失效、历史保持。真实回退需要单独审批，尚未运行。
6. 验收：独立私有 `npm ci --prefix scripts/w04-activation --ignore-scripts` 后 `npm test --prefix scripts/w04-activation` 4/4（实际合成 V4R2 钱包 Ed25519 TON Connect 签名和原验签正负例、AAL1/过期/错误 actor/session/TOTP/nonce/域/网络/StateInit/钱包、目标错配与 secret key 拒绝；Auth 网络用替身，未联系 Staging），`npm audit --prefix scripts/w04-activation --omit=dev --audit-level=high` 0 vulnerabilities（锁修复后）。现有 PG17.12 测试入口聚焦 `PGHOST=127.0.0.1 PGDATABASE=w04_draft_test PGUSER=postgres python tests/w04/postgres-repository.test.py --activation-review` 8/8（真实 non-super CREATEROLE managed analogue；精确回滚含 sequence、负权限、late failure、仅隔离模拟提交+新只读连接、禁止重复初始化、三个 synthetic session_user/SET LOCAL ROLE/错角色拒绝且 LOGIN 仅回滚测试、撤权逆操作保留历史）。原两安装 review 生成哈希 **逐字节不变** (f2597601… / b248db97…)；不重复旧数据库验收，不新增 CI workflow。新测试仅聚焦手工入口，既有19项强制 CI仍完整运行。严格区分离线 PASS 与真实受限角色、真实 native Auth/Wallet/Edge/TLS/真实 upload NOT RUN。
7. 下一步：本 PR 精确 CI 19/19 + owner 合并后，确认适用的最小私有权限前像/原材料可用/安静窗口，单独审批原生登录/MFA、钱包 proof 与一次实际根/后端角色授权许可（真实 target-bound package 必须由既有签发工具生成、独立回读，不能手改 review）。再批准 backend LOGIN 及 TLS 隔离验证、关闭态部署/配置、五类原子上传负/正例，Bot/公开目录/checkout/资金仍 HOLD；不新增全备份 R3 或付费资源。

## 最新断点：W04-Official-Upload-Activation-Readiness（2026-12-21）

**真实安装已完成，不重装。** [#23 独立验收](https://github.com/jill0010/ton-marketplace/issues/23#issuecomment-7916295428)：北京时间 22:54:17，#84 精确候选 `3573b6f61b09c5f38f2ab16e459e914e47aa0c7f`，[push 50809510796](https://github.com/jill0010/ton-marketplace/actions/runs/50809510796) 19/19；13表、26索引、5 guards、3 NOLOGIN caller、28函数、2 epoch，单次提交 ACK + 独立新连接后验 PASS，旧目录/业务/账本保护、R2+原加密差量保持；安装许可已经消费，恢复接受仅本次安装，不是此次激活许可。以下仍是**离线候选准备**，无真实配置、连接、角色创建、授权、部署、商品或资金操作。

### A. 实际接入缺口及最小修正

- 现有 `AdminLoginPage`、`legacyAdminAllowed` 校验历史源码固定 root UID，`/admin/products` 在旧 `AdminRoute` 内，真实 Staging 新专属身份不会获准。禁止替换全局 UID、提升旧普通测试身份、公开目标 UID 或启用旧后台。
- 仅当既有 `VITE_W04_OFFICIAL_UPLOAD_ENABLED=true` 时，同一路径 `/admin/products` 由独立 W04 入口承接，且必须显式提供 `VITE_W04_TARGET_PROJECT_REF` 匹配 `VITE_SUPABASE_URL`、`VITE_W04_ADMIN_ORIGIN` 匹配当前 HTTPS origin、合法公开 Auth key；拒绝已知生产 origin、缺配/错配、secret/service_role。关闭时旧路由/旧登录/旧产品页原样；开启但错配或无权限不回退旧页面。既有 MFA 组件复用独立非持久、无自动刷新调度、随机 storageKey 的原生 Auth client，专属普通身份登录/TOTP 后才申请服务端授权；不修改共享旧 admin/customer storage/UID，不向前端配置 UID。
- 新 W04 adapter `check_access` 请求只接受空 items，复用已安装 `authorize()` 的事务/最终 gate，不读任何资产、不会发起 proof/review、无商品写入、无数据库函数或 ACL 改动；HTTP token 先经真实 getUser/getClaims，W04 仅接收 aal2，DB 原 P3 target-bound root/live session/member 锁仍是权威；只有成功后挂载同一上传面板。所有后续调用用捕获的同一 actor/session AAL2 bearer，失效/切换即闭合；服务端每次重新鉴权。无需额外后台路由或登录系统，不新增依赖、图片、草稿、手工预约库存、二次发布。MFA 绑定/验证是未来 owner 明确批准后才操作自身专属身份；首次 enrollment 成功可能注销该身份其他 session，不对普通测试身份做登录或 factor 修改。独立 client 页关闭丢弃本地会话、不自动注销其他账户；未知上传 ACK 仍按原精确键读回而非重提。
- 定向本机新门禁：`node --test --test-name-pattern='W04 activation readiness' tests/w04/official-product-handler.test.mjs tests/w04/official-activation-readiness.test.mjs` **3/3 PASS**（项目/origin/key错误拒绝、data-free 仅两次原 authorize/ACK、AAL1/普通无权/错误 principal/不合法请求拒绝，无 proof/写入）；聚焦前端 strict TS 通过，Node syntax 通过；无真实 Auth/Edge、无旧 74组/P3/P4 重验，完整候选 CI 仍走强制 19 项。实际本机浏览器/真实 MFA 闭环尚未运行。

### B. 下一步单次最小授权计划（仅审查，未签发）

| 主体 | 唯一允许路径 | 拒绝 |
|---|---|---|
| 已验收专属 Staging 普通身份 | 私下验证目标绑定 UID；原生邮箱密码 + 自身 TOTP AAL2、新鲜 session、真实目标根 member | 不使用旧测试账号、历史 UID、钱包-only 快速路径、用户 metadata、浏览器自称 root |
| w04_official_draft_backend | LOGIN → SET LOCAL ROLE w04_official_draft_caller；4 个现有函数 authorize / read_publication_batch / upload_and_publish_batch / resolve_upload_identifiers | 直接表、旧分步函数、review/proof、其他业务/P3/P4 授权 |
| w04_official_proof_backend | LOGIN → SET LOCAL ROLE w04_official_proof_caller；3 个现有 proof_scope / proof_scope_for_upload / record_ownership | upload/review、直接表、浏览器调用、任意 provider URL |
| w04_official_review_backend | LOGIN → SET LOCAL ROLE w04_official_review_caller；3 个现有 approve_admission / read_review_status / revoke_admission；独立人员私有本机 reviewer | 上传/确权凭据、公开HTTP、直接表、把审核密码配置给 Edge |

1. **前置/恢复：** 复用签发包的保护目录摘要与已验收独立后验；未来新授权先只核对现时 W04 对象、目标安装者、6事件触发器、全局/scoped default ACL 与现有角色路径、三个 backend 名不存在；目标 root_config/member/会话/相关 RPC 仅最小布尔和计数（身份/钱包私下绑定），历史 ledger/旧 products/订单不变。已有 R2+差量和闭合成功证据不重做；本次仅准备可逆的角色/成员关系和私有配置变更的精确前像、增量及逆操作，将来由 owner 单独接受适用恢复边界与30min安静窗。不得覆盖原备份、直接云端恢复、不建全量 R3。若无法证明可逆、出现其他主动变更或现有未知身份/权限立即 HOLD。
2. **根权限单独批准：** P3 `v4_ops_legacy_root_access(true)` 已私下 target-bound，但需要 active root member + 原生 AAL2/live session。原 `v4_ops_root_invite()` 源码还绑定历史 UID，不能直接运行/替换旧源，也不能伪造 TON Proof。owner 需私下确认仅 Staging 使用、非资金收款/签名钱包的专属授权钱包并证明控制；核对 root_config 未被其他主体激活、无已有根冲突，当前框架如果缺目标绑定 bootstrap，另批仅此最小目标专属根激活（复用现有 invite/redeem/原生 TON Proof 的验证与审计语义、锁 481027；若需精确 root_config/成员变动也单独冻结批准，不复制源码原钱包/UID、不直接插入伪造 proof/session、不开放旧 RPC/钱包-only/员工）。先确定真实目录与证据再生成一次实际许可；不以完整 root 角色为由开放其他 W03/P4/资金功能。实际根身份登录和 TOTP 仅 owner 操作自己的专属身份，经明确批准，不读取凭据/验证码。
3. **三个 backend 最小配置：** 只在确认名字全缺/原 caller NOLOGIN 不变后，候选先在单一事务创建三个同名 backend 为 NOLOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS NOREPLICATION；每对只允许对应 caller → backend 的直接成员关系，PG17 `ADMIN FALSE, INHERIT FALSE, SET TRUE`（按现有受限 installer 的可管理 grantor 精确绑定，不给其他角色/路径，不给额外 schema/table/function/default privileges）。检验 managed creator 自动 ADMIN-only edge、排除未知成员/继承/SET/ADMIN 及其他有效 DML/EXECUTE（尤其 P3/P4、业务/资金、旧管理员），不为了 PG 托管兼容改已有 ACL。密码各自高熵私下生成保存，严禁串用。待前置+精确增量检查和 owner 真正批准 LOGIN 后才赋密码/LOGIN；登录握手各自使用现有 TLS session/direct 5432、`verify-full`/原根证书，独立连接读回 session_user/限制/SET 路径与 negative ACL，只核对目录不执行业务写；reviewer 由实际独立责任人控制，不加载到 upload Edge。旧闭合 postcheck 对 backend absent 有意拒绝激活后重跑；只比对本轮 3新角色/3精确成员边及预先允许的自动管理边、其余目录与原权限白名单不变，权限不明回滚。
4. **关闭态部署单独批准：** 仅精确已合并候选 `w04-official-product-admin` / 前端官方商品入口。服务端 `W04_OFFICIAL_UPLOAD_ENABLED` 初始 false（不读取密码、建池或访问 provider）；`verify_jwt=true` 保留。私下设置 `W04_TARGET_PROJECT_REF` 匹配 SUPABASE_URL、`W04_AUTH_PUBLISHABLE_KEY`、`W04_DB_HOST/PORT/CA_PEM` 固定现有 session/direct:5432、`W04_UPLOAD_DB_PASSWORD` 与 `W04_PROOF_DB_PASSWORD` 分离、`W04_ADMIN_ALLOWED_ORIGINS` 仅同一已批准 Staging HTTPS origin。不得把 reviewer password 配进 Edge/前端；用户端仅公开 key 和 ref/origin，无私钥。前端 flag 初始 false，实际部署保持公开 catalogue/checkout 禁止；真实 project、direct/session pooler TLS、Auth gateway、existing origin 需现时确认；无服务器或新收费资源需先 HOLD。关闭态检验 503/无数据库或 provider 访问，真实配置不能以合成通过替代。
5. **五类准入与验证（单独批准）：** 三类 NFT collection 表为空，不能从旧 migration seed 批量放行；经独立可信链上/官方来源核查，仅批准五个约定真实可售资产对应的最小 collection rows（不同礼物系列可能更多，按实际唯一 collection，不按固定3行假设），owner-only + RLS 不变；验证 asset_type/主网 -239/规范 raw address/enabled/verified_at/官方来源，禁止来源不明。使用现有 `composeOfficialReviewer` 私有 repository，仅记录实际独立核查过的 ownership/sale rights、两个独立 reference、expiry、exact asset key，无HTTP审核按钮；独立审核人须真实独立，不用共享账号冒充。真实 provider 仍用现有固定 TON Center read-only get-method/礼物元数据并二次读取、已授权 observer Bot 必须在两指定公开 channel/supergroup 为管理员且 seller 实为 creator；不转移 NFT/钱包签名交易、不新建 Bot、不申请付费 key，不打印原数据。用户自行私下准备合法资产各一，不能拿虚构资产或仅用户名声称所有权。若某类暂缺合格资产/独立权利证据，标记该类 HOLD，其他合法类可验收但不宣称五类全过。
6. **开放式验收最后单批批准：** 配置/三个 LOGIN/根身份均独立验收后才打开仅 W04 的服务/前端 flag。先 data-free check_access 验证普通/AAL1 拒绝、专属 root AAL2 确认；执行本文件 §3 五类真实用例（单 Username、四件混批负例 → 合法四件混批、重复拒绝、listed/version=3/唯一占用/checkoutEnabled=false、GRAM/USDT 两输入，旧业务/已付快照不变）。负例不得伪造证明/人为破坏库存。独立后验仅计数/布尔。礼物继续读取官方 NFT 动画，不开公开目录和支付。测试资产保留隔离，清理另批。

### C. 回退与明确拒绝条件

提交前任一未批准增量、错误 role/SET/ACL、额外 root、未知配置、provider/独立 reviewer 证据不足即 HOLD/ROLLBACK；COMMIT 不明只新连接精准读回，不重复。提交后先关闭 W04 两 flag 和必要的专用 LOGIN（待批准、确认路径/在途事务，不能通过关闭前端保留可触发 legacy fallback 的 Staging 部署）；撤销仅此次对应成员边/恢复经记录的目标 root 状态和新增配置，私下验证独立拒绝，不 DROP/CASCADE、不恢复过期 R2、不删原账号/测试商品/日志，不影响 P3/P4 或旧商业和已付订单。已上传资产及审计/独立 review 保留并按实际 key 隔离，另批精确撤回。无权限或无实际独立 proof/reviewer 时不启动；Bot、员工开放、公开交易、支付/资金、生产继续 HOLD。

## 0. 最新断点：W04-Minimal-Dependency-Closure（2026-12-21）

[#83](https://github.com/jill0010/ton-marketplace/pull/83) 已合并至候选 `5a843c79716b1ac9b236c93ed2a94f95b95f00b8`；[候选 CI 50802899207](https://github.com/jill0010/ton-marketplace/actions/runs/50802899207) attempt 1 19/19。所有者批准本轮仅补齐四个依赖表的隔离闭合安装候选和最小差量恢复**方案**，不执行实际安装、不接受新恢复基准、不重做 P3/P4，不改历史迁移账本或 main。下面第 1–4 节保留 #83 的原方案/当时证据，当前依赖闭合以本节为准。

### 0.1 复用实际只读目标差异（不是本轮重新查询）

[#23 前次只读证据](https://github.com/jill0010/ton-marketplace/issues/23#issuecomment-7912573786)：PG17；目标及安装者与 P4 匹配，安装者非超级用户，具 CREATEROLE、BYPASSRLS 与数据库 CREATE；未发现额外角色路径或全局默认 ACL；六事件触发器定义与既验 P4 一致，原三个 P3/native 依赖 PASS。既有 `public.products` 的三个必要列、完整读可见性、触发器安装及锁权限满足原检查。W04 schema、角色与 guard 尚未安装；其余四表不存在。该结果不证明未来事务内实际事件触发器副作用，原私有 namespace 是否存在也尚未知；不擅自写入试验。本轮无新目标连接。

### 0.2 最小候选与关闭边界

原四 W04 业务 SQL 及默认 #83 review 字节完全不变。新增生成器的**显式**依赖闭合模式，仍然只读本地固定源码并输出始终 ROLLBACK 的一个审查事务：

```sh
node scripts/prepare-w04-closed-install.mjs --with-closed-dependencies > W04_dependency_closed.review.sql
sha256sum W04_dependency_closed.review.sql
```

依赖闭合 review SHA-256：`b248db976e03956f20a84e5bc136cef2190305b9f0cadd7a7dba08c35115f29c`。默认旧 review hash 仍为 `f2597601a1955e9192773935afdb0614cab5f1899b16af757f4be2e81939909e`。不是实际安装包/许可证，不得手改 ROLLBACK。

| 必要依赖（四张且仅四张） | 复用固定源结构 |
|---|---|
| `public.telegram_nft_collection_allowlist` | 原 20261102084524 迁移的表、列、检查、索引与 RLS 片段；不执行迁移、不改账本、不导入 collection seed |
| `public.v4_offchain_channels` | 原 offchain-channels 表/索引/RLS，native-import 的 chat_type 与原 group-draft-only 限制、purchase-intents 的 purchase_epoch、admin-upload-unified 的 ownership_confirmed |
| `v4_channel_admin_private.asset_intake` | 原 admin-upload 私有 intake 表/约束/索引/RLS 结构 |
| `v4_channel_admin_private.asset_manual_publication` | 原 admin-upload-manual 表/外键/索引/RLS 结构 |

生成器固定七个原文件 SHA-256 与行范围，提取结构片段，不运行原文件、不引入原旧 RPC/GRANT/业务触发器/seed/交易入口。保留原更严格的群组 draft-only 约束，不执行旧 group-trade 放开动作；它是旧兼容表约束，不是官方商品上传增加草稿步骤。W04 私有正式挂牌不走该旧群组状态机。旧商家及已付款快照保持原样，旧入口如未来确须启用须另评审。空 allowlist 拒绝 NFT 销售授权，真实用户名、号码、礼物 collection 的可信准入另行批准（不从历史 seed 自动放行）。Bot 仍 HOLD。

前置：PG17、固定 search_path、installer 必要 CREATE/USAGE/P3/native/products 依赖，四表必须全部 absent，部分存在拒绝覆盖。原私有 namespace 若 absent 才建 owner-only；若存在，仅复用 installer-owned 且无 delegated CREATE 的 namespace，不修改其 ACL、历史对象/行；未来单次许可证须根据实际目录固定这一分支及 metadata 增量，不能把可选分支直接当最终执行许可。新表撤销 PUBLIC、anon、authenticated、service_role；任何剩余非 owner 表/列 ACL、额外 policy/trigger/inheritance、异常结构或非空均 HOLD。

精确后验：四新表（38 列、9 索引含 PK）、RLS 已启用且无政策、owner-only 表/列 ACL，三个来自原 W04 guard 的新表触发器；保留原 W04 的 postcheck。PG17 独立源派生目录形状 hash `fafe5507ef2f7a32bed35d60867663f50efcdefb4365d2a4f6c8c266042959fa`，不是实际 Staging 指纹。合计 13 新表、26 索引、5 固定 guard（其中 1 在既有 products）、12 空表、仅原 2 个 epoch 初始 marker；3 caller NOLOGIN、28 W04 函数和原白名单不增加，既有 P3/P4、products/账本等保持。真实目标精确增量须与前置保护目录比对，包括 namespace ACL、全部未批准事件触发器引起的增量。检查失败在 COMMIT 前完整回滚。

### 0.3 仅新增必要的离线验证

复用既有 PG17.12 disposable loopback 环境与 `tests/w04/postgres-repository.test.py`；合成非超级安装者 NOINHERIT、CREATEROLE、BYPASSRLS，并模拟 managed public 默认 DML ACL。`python tests/w04/postgres-repository.test.py --dependency-closure-review` **9/9 PASS**：整笔回滚与旧商品/付单保护；已有部分依赖 HOLD；末段意外 ACL、额外列分别回滚；已存在 namespace ACL/无关行保留、delegated CREATE HOLD；仅本地 fixture 模拟提交与独立只读后验；六客户端/caller 对四表拒绝直接读、空 allowlist 拒绝 NFT 准入；重装拒绝。Node syntax、Python compile、原 review hash 校验 PASS。默认 CI 现有入口增加前六组并继续原 74 组；不另立工具、不在本轮重复本地 74 组或历史 P3/P4。合成角色并不等于真实托管事件触发器安装通过。精确 PR HEAD、19 强制 CI、审查及合并批准以 #23/PR 最新记录为准。

### 0.4 最小差量恢复方案（尚未执行、尚未接受）

所有者确认原 R1/R2 加密备份及独立口令可用，P4 验收后无其他主动变更；原恢复有效期已届满（2026-12-21 20:30 UTC+8），且**没有覆盖 P3/P4 之后的现成已验收恢复材料**。实际安装仍 HOLD，不重新建立完整 R3，不直接在云端恢复 R2。

1. 先复用所有者已有私有 R2 archive、R1/R2 已验收证据、身份追加/P3/P4 的精确绑定源、manifest、回执，明确最小后 R2 增量（旧签发许可证均不重用）。仅补不能由既有材料重建的部分：专属已追加但未激活的普通身份及必要 auth 关联数据（仅限该主体，由可信本地工具私下绑定，不新建/登录/导出 token）；P3 12 固定 target-bound 函数、P4 闭合的 2 角色/2 schema/6 受限函数/3 索引/32 RLS/109 列授权等精确已验收增量优先用原私有源重放；保护现有 products 涉及的结构与约束、既有私有 namespace metadata/ACL（如存在）。保证身份/权限/业务/历史账本符合已验收边界，不从现有 R2 随意替换真实环境。
2. **待独立授权**后，才可使用原本机只读捕获、加密与隔离恢复能力，取得上述必要而缺失的差量；不重新捕获全量。仍使用已有私有口令/本地加密保存；不得向 GitHub/聊天发送 UID、备份、密钥、原始 auth 数据或日志。当前目标仅核对差量/保护对象、关联关系及已有许可范围内的必要数据一致性；已批准的两组 Auth updated_at 单调漂移规则仍严格限于 #71 原边界；未知差异、不能精确证明恢复范围、无法安全取得必须数据，一律 HOLD，报告最小缺失项，不扩范围或反复捕获。
3. 在本机一次性隔离离线重放：对已验收 R2 恢复副本，按已经固定的增量清单重放及验证必要身份和权限关联、P3/P4 精确对象/所有权/ACL、受影响旧对象及账本一致性。仅证明此次 W04 安装所需恢复范围，不重新验收 86/86、42/42 或 P3/P4 全量。只上传脱敏最小回执。无云端恢复、无新完整 R3；如不能安全取得或复现必要增量，现有证据不替代恢复门禁。
4. 所有者独立接受该限域差量恢复证据、确认适用期/安静窗口，PR 与合并候选 CI 通过，才可申请具体一次 W04 闭合实际安装许可，冻结精确候选、target、namespace 分支、角色、结构/ACL 增量、保护范围、固定 SQL/hash、时限及单次尝试。前置→事务精确增量→ACK→独立新连接只读验收；禁止权限激活、公开发布、资金操作。异常/未知 ACK HOLD，无自动重新安装或 DROP。已提交而需撤回时另行批准、按依赖逆序精确 RESTRICT，且确认无业务数据/激活、保留旧 namespace 与 P3/P4/已付款快照；绝不把过期 R2 覆盖现有目标。

**下一步最短路径：** 精确 PR CI 与合并批准 → 一次独立最小差量捕获/离线恢复及接受（如缺失材料先 HOLD）→ 独立 W04 实际闭合安装批准与后验 → 按第 3 节另行批准最小五类真实接入/上传权限与验收；Bot、公开交易、资金继续 HOLD。无需新审计专项、完整 R3、重装 P3/P4 或运行历史迁移。

---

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
