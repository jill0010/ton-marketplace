# V4 第三阶段 — Smart Bot Experience 5+6+1（用户确认 2026-12-17）
唯一七阶段基准 1c5c793 不变。承接 SMART-BOT-EXPERIENCE-20261216 / SMART-ACCESS-20261216，用户明确确认 5+6+1 及并行开发。另一账号负责 P3.2 和未上链交易、资金准入、退款/交割结算。当前账号在独立 feature/v4-smart-bot 分支开发，最后集成到 feature/v4-unified；不抢占另一账号改动，不新增阶段。基线 dfa485c6fcecdbb0a6d3ba56d101d0d0123c84ea。
 
## 确认规格（本节覆盖冲突旧欢迎菜单）
- 首次 /start 优先选择 English、简体中文、繁體中文、Русский、Español、日本語、Français、العربية，按真实 Telegram 数字用户 ID 持久化；已选客户不重复选择，/language 可切换。网站语言不强行修改，正式 Mini App 仅可靠验证身份后继承。
- 欢迎主体两行：英语首行 Welcome to Freegment! 加粗且整行真实链接 https://freegment.com，禁链接预览；第二行默认 Your Assets. Your Freedom.，八语言、后台可草稿、预览、发布及回滚；不附大型品牌图、裸推广链接、钱包或私有身份/余额。
- 欢迎消息内五个场景 Mini App 快捷按钮：满行 Marketplace；My Assets / My Orders；Top Auctions / My Store。由 Telegram 原生 web_app 按钮呈现，不模拟客户端方块图标。打开同一 Mini App 的实际对应业务页；只显示已审核且独立放行的页面。禁止链接未经审查的网站交易页面、个人订单凭证或假入口。打开按钮不等于身份核验。
- 聊天输入框底部六个原生 ReplyKeyboard 按钮保持三行两列 NFT Lookup / Market Updates、My Subscriptions / Invite & Earn、Support / Language，在 Bot 内响应，不直接自动打开网页或小程序；连续查询及退回主菜单。市场摘要/本人订阅/推广资格必须基于实际授权及数据，不虚构；菜单和分页可用内联回调减少重复消息。
- 唯一常驻主页 Menu Button 为 Open Freegment（客户所选语言），仅正式 Mini App 经审核放行后配置；首次欢迎快捷入口及业务场景不属于常驻菜单。五个入口、六键和唯一常驻按钮保持不同职责。
- 查询结果、真实订单、收益等消息按状态显示实际详情/查看订单等定向小程序入口，及原生关注价格、主动分享、联系客服；没有真实资产映射、本人授权或功能放行时隐藏相应操作。公有卡片与私人数据不混淆。
- 复用现有 Admin Center Bot Center，允许八语言第二行欢迎文本、菜单名称/合理顺序、实际动作映射、模板版本及审计、安全启停；禁止配置任意外链、假状态或扩大权限。Premium 只保留网站，不出现在营销菜单、Inline、Mini App；原有必要订单通知及客服不变。
- Mini App 平台合规及独立授权依 SMART-ACCESS-20261216，不提前配置 BotFather、不接受未核验 initData、不改变现有钱包、资金开关或真实支付。P3.2 及主网放行不受本开发影响。
- 集中提交、先本地聚焦测试、复用现有 CI，不新增无目的工作流、重复构建或碎片提交；不因本分支单独测试更改统一分支放行策略。合并前复核基线差异及必要 CI；CI 成功不等于生产启用。

## 当前第一批（候选，不代表上线）
- 现有单消费者 freegment-customer-poll.mjs 增加默认关闭 V4_OPS_CUSTOMER_SMART_MENU_ENABLED。保持旧入口及身份/lookup 专用权限。新语言选择回调绑定本人私聊、准确消息 ID、短时服务端状态，消费后只写本人偏好，已选语言保存在私有数据库表。首次合法 ref_ 链接恢复为主动核验入口，绝不自动归因；原生 import_assets 延续既有授权和选择器。SQL 作为独立增量脚本安装，未实际运行。
- 两行欢迎、八语言六键及退出查询的原生响应、已放行页面的 5 个 Web App 按钮构建；默认不开放。5 个入口按页面 allowlist 独立显示，只有固定 https://freegment.com/mini-app 专用候选路径且 V4_OPS_CUSTOMER_MINI_APP_APPROVED=true 才允许构建。该路径尚未实现/部署，禁止开启。V4_OPS_CUSTOMER_MINI_APP_MENU_MANAGED 单独启用后才修改本人菜单；未批准时恢复 Telegram 默认菜单。正式启用/撤回及全量旧菜单清理须单独实测。
- 后台复用已发布 Bot 模板：新八语言 slogan 字段只初始化草稿、不自动发布，保留旧发布模板和原 RBAC/版本/审计。机器人只读取已发布第二行并使用安全纯文本；缺少翻译时用已发布英文或内置默认值。旧欢迎字段兼容，移除旧客户主菜单 Premium 跳转，不删现有真实 Premium 订单/客服。
- 现有 NFT 查询、客服、奖励接口保留原授权；市场动态提供真实官方频道入口，订阅未开放时如实提示，邀请提供经核验网页入口。当前尚未实现市场真实摘要、统一订阅 CRUD、原生 Inline 分享及完整场景快捷按钮、全部旧查询/客服/奖励/私聊通知八语言迁移、管理员可视化动作/顺序配置、Mini App 界面及身份同步。这些仍是本轮第三阶段集中交付剩余范围，不应标记为完成或生产放行。网站旧订单路由只覆盖未上链订单，统一订单页面需后续集成。无需另建资金/交易体系。
- 本地以真实现有轮询和 dispatch 单测及新增 smart-menu 测试验收，新增数据库测试纳入已有 Contracts workflow，未修改任何现有 CI 覆盖范围或新增工作流。生产 SQL、CI、真实客户端、正式 Mini App 均未运行。不实际发送 Telegram 消息，不读写生产数据库，不执行资金操作。

## 第二批 · 市场、个人订阅与原生分享（开发候选）
沿用首批 23c99e8 和现有单消费者。以下进度更新覆盖首批相应待办，候选代码不代表已部署。

- 八语言「市场动态」按需呈现近七天最多五条固定价上架、已核验主网成交。须有官方已发送回执、当前频道及策略版本一致、相符的公开交易记录和有效资产映射。过期手动挂牌不展示。官方商品和拍卖播报保留详情按钮，下一行增加 Subscribe to Market Updates / 订阅市场动态，指向 @FgmtAlerts。不重发历史消息。
- 「我的订阅」首版按 Telegram 私聊本人及 NFT 原始地址保存，每人上限十件。展示最新公开动态，失去有效记录仍可退订。分享链接仅恢复候选卡，需在本人私聊中明确点击订阅。回调绑定服务端最近卡片和十分钟有效期，写入前重查产品与 NFT 指纹，重复订阅不新增。此版仅按需查看。七天、五条和十件为初始实现参数，待实测调整。
- 原生 Inline 支持空查询、new、sale、gift、用户名、匿名号码、受支持的商品链接和 invite。仅返回公开字段或本人有权分享的现存邀请码卡片，用户主动选择发送。邀请码须存在有效活动、开放归因、本人网页读取授权、登录及钱包证明。无授权时保留网站入口。禁止自动归因、自动发送及奖励写入。
- 增量 SQL v4-admin-center-customer-market.sql 依赖现有 Admin Center、Growth Bot 读取授权、频道交易播报及紧凑模板，排在 escrow-broadcast 和 compact-broadcast 之后。按需启用 V4_OPS_CUSTOMER_SMART_MENU_ENABLED 和 V4_OPS_CUSTOMER_MARKET_ENABLED。个人订阅、Inline 另需 V4_OPS_CUSTOMER_WATCH_ENABLED、V4_OPS_CUSTOMER_INLINE_ENABLED，全部默认关闭。Inline 还须另行确认 BotFather 配置。播报第二行随模板部署生效，沿用原播报开关。未改变任何现有资金、交易开关或 P3.2 代码。
- 集成前在既有 Contracts 任务验证 SQL 与回归，并核对实机链接、语言选择续接、退订、分享和旧客户端。未执行生产 SQL 或启用 Telegram。剩余工作包括商品页低强调订阅、价格条件和拍卖筛选、事件触发私聊通知与频控去重、完整 NFT 查询分享和客服语言迁移、后台菜单编辑、正式 Mini App 审核和联调。

## 第三批 · 精准订阅与提醒（开发候选）
- 商品页右侧低强调订阅文字入口，适用拍卖详情也可打开同一个 @FgmtBot。使用固定 product UUID / auction UUID 深链接。浏览器构建开关 VITE_V4_CUSTOMER_WATCH_ALERTS_ENABLED 默认关闭；Bot 必须先可用再开启网页入口。打开或分享链接不等于同意订阅，需本人私聊确认；首次语言选择后恢复候选。八语言入口、确认、提醒、静音与解除订阅。
- 复用同一 NFT 原始地址订阅表（每人最多十件），对旧订阅不追溯开启推送。支持显式开启、静音、退订，静音仍保留订阅。启用时记录当前基线；价格变动使用最新已准入的手动挂牌不可变价格版本，支持涨跌与上次价格比较；有效期、币种、产品与地址始终匹配。重新上架使用新商品 UUID 或确有下架/过期且重新准入的版本；单纯续时不视为重新上架。已核验主网 V3 托管商品及已核验历史固定价成交也可发起订阅，未核验/未上链资产与其他来源暂不声称可用。历史成交价不作当前报价。
- 拍卖观察使用独立可信主网公开投影，仅监控公开、非冻结、两分钟内更新的候选；新增拍卖、已独立确认的最高出价、距离截止一小时提醒，延长截止时间按新截止去重。保留旧钱包关注和成交通知能力，未增加未经验证的最高出价或成交播报。
- 同一客户轮询程序最多每 30 秒尝试扫描（每批最多 100 个订阅）和领取一条；不新增后台进程/工作流。持久化事件键基于 Telegram 数字 ID、事件类型、目标 UUID 与版本/出价/截止时间。私聊通知每人每分钟最多一次、新提醒每人滚动 24 小时最多十次，全球两秒间隔；六小时以上未发送事件抑制，派发前再次检查同意、身份边界、最新价格、挂牌、竞拍和截止时间。已领取即不确定，任何超时/未知回执不重放，明确拒绝（含 429）标记失败。采用保守的最多一次尝试策略，允许漏掉过期、被替代或失败通知。轮询延迟及高流量下扫描耗时仍需生产前验收。
- v4-admin-center-customer-watch-alerts.sql 独立增量，继承 customer-market.sql 及真实挂牌/拍卖数据结构。若部署过 v4-nft-auctions-customer-alerts.sql，必须先安装旧版再安装本增量；本增量自动更新旧版 claim，沿用其授权条件，并与新版共享锁、最高出价/截止去重以及分钟级频控。未安装旧版则不创建旧版 sender。若未来首次安装旧版，须同步集成这一兼容更新。旧版已发或不确定的同类提醒优先去重，两套领取锁防止同时发送。滚动十次限制仅适用于新增提醒；旧版其他既有消息不改变原日策略。
- 在已存在的 SMART_MENU、MARKET、WATCH 开关基础上增加 V4_OPS_CUSTOMER_WATCH_ALERTS_ENABLED（默认关闭），公开菜单或原试点授权仍保留；新提醒不更改官方频道发送策略、钱包签名、付款、上架、P3.2 或结算。现有 Contracts 任务内追加 SQL 权限、静音/过期、挂牌版本、主网拍卖、重复发送、跨旧版去重及频控回归。当前仅本地 Node 验证，PostgreSQL、完整前端构建和实机 Telegram 验收待合并时集中执行。

## 第四批 · 八语言查询、客服、快捷操作与后台菜单（开发候选）
- 在原六键与首次语言选择基础上，补齐客户私聊 NFT、钱包总览、资产分类与属性、历史查询、查询异常、原生导入提示、推广收益及已确认的客户提醒的八语言。未选择语言时保留原双语兼容；官方频道、内部运营及独立支付/结算通知不改变原规则；员工自写客服回复不自动翻译。
- 查询成功后仅对经现有公开准入及资产原始身份精确匹配的有效记录显示商品/拍卖详情、订阅及可分享按钮。仅已公开且符合 Inline 分享条件的固定价商品支持主动分享；礼物可打开公开详情。不将私人钱包、资产列表或历史记录放入公开卡片。新开关 V4_OPS_CUSTOMER_NFT_SHORTCUTS_ENABLED 默认关闭；继续受现有 SMART_MENU、查询权限及对应订阅/分享开关约束。正式 Mini App 入口待审，不提前将普通网页伪装为小程序。
- 客服五类（交易、会员、广告、账号、其他）与受控问题类型、确认提交、已存工单刷新、本人隔离和重复提交保护；沿用原有工单限额、员工认领、回复、结案权限。不新增自由输入、资金决策或生产放行。先选语言再续接 /support 深链接，原客户客服开关继续生效。
- Admin Center Bot Center 增加六键顺序及八语言每键名称配置、对应语言预览，复用版本草稿、发布、回滚及审计。动作固定六种、稳定图标辅助兼容旧键盘；不接受任意链接或动作。已发布模板最多缓存 30 秒，草稿不生效。欢迎口号和内部权限不变。共享 JSON 默认文案与数据库校验保持一致。
- 增量 SQL v4-admin-center-customer-menu-support.sql 排在 customer-watch-alerts 与原 support-broadcast 之后，增加服务角色受限的查询/客服 RPC 和菜单模板校验。已纳入现有 Contracts SQL 测试，不新增工作流。聚焦 Node 回归 64/64 通过（含官方播报回归）；本地不具备完整仓库依赖与 PostgreSQL，完整前端构建、SQL 实际运行及 Telegram 实机仍待统一集成验证。没有部署生产、发送真实消息或改变 P3.2 与资金策略。

## 第五批 · 正式 Mini App 专用业务入口（开发候选）
本节更新首批“路径尚未实现”的断点。已实现独立 Vite HTML 入口 mini-app.html（Cloudflare Pages 正式路由 /mini-app），未部署、未放行。普通商城、管理员入口、现有 Telegram OIDC 和 TON 钱包证明逻辑不修改、不在 Mini App 中加载。设计参考 Telegram 官方 Mini Apps 身份验证、Bot Developer 条款及 TON 区块链指引；本批只读取数据，不提供数字商品支付、资金发送、竞价、签名、上架变更、Premium、钱包连接或外跳付款路径。
- 五个页面及八语言、RTL、紧凑列表、刷新、分页、行详情和 Telegram 返回/关闭操作：Marketplace 使用已准入且价格/版本相符的固定价 NFT；Top Auctions 使用可信、两分钟内更新、未冻结的主网公开投影，优先截止时间，等待首拍在后；公开视图限制最近/有效 200 个候选，按 20 条分页，非全量目录。My Assets 只显示当前 Telegram 数字 ID 的已登记频道/群组，不声称实时资产所有权；My Orders 只展示该账号作为买/卖方的未上链订单记录，预订不等于付费；My Store 只展示该账号已有定价登记。非本账号、其他绑定 TG 账号、钱包 NFT、链上钱包订单、收款钱包、联系人和接收人都不会因 Mini App 登录被读出。钱包相关完整业务仍需独立 TON Connect 所有权授权、钱包数据授权及合规评审，未纳入本轮放行。
- Edge Function v4-customer-mini-app 从 Telegram SDK 读取原始 initData，服务端使用 Telegram 生产 Ed25519 公钥及固定客户 Bot 数字 ID 核验签名。只有缺少 signature 的旧客户端且已配置匹配 Bot token 时，使用 Telegram WebAppData HMAC 校验；错误签名不会降级。拒绝重复字段、无效编码、篡改用户、非数字 ID、未来时间和超过 15 分钟的凭证。每次请求重新核验；不接受客户端用户 ID、钱包、session JWT 或任意过滤条件，不签发网站/后台登录。前端不自行持久化 initData，响应 no-store，过期清屏；必须重新从 Bot 打开。该短期凭证仍可在有效期内重复用于本人只读访问，非一次性支付授权。
- 服务端仅接受正式 Origin、POST JSON、固定页和分页，受控 RPC v4_ops_customer_mini_app 仅 service_role 可执行；保留公开菜单/可信查询/根试点权限。每账号每分钟最多 30 次，精确按数字 ID 过滤；私有结果只返回白名单字段。缺表/读取异常显示不可用，不伪造空余额。SQL 增量 v4-admin-center-customer-mini-app.sql 紧随 customer-menu-support，依赖已归档的 watch-alerts、语言及权限 RPC；不要重跑全量非幂等 Admin Center 安装。实际数据库联调待统一验收。
- 五键欢迎与唯一常驻 Open Freegment 继续使用原生 web_app、同一个固定 URL 与 page allowlist。轮询 getMe 实际 ID 必须等于 V4_OPS_CUSTOMER_MINI_APP_BOT_ID，才显示入口；错配且菜单管理启用时将当前聊天菜单恢复 default。启停和失败不更改六个原生聊天按钮。未启用管理开关不调用 setChatMenuButton；API 返回失败仅报告 menu_sync_failed，不伪称成功。
- **集中验收顺序（不自动上线）**：先合并独立分支并运行既有 Contracts/Frontend Build；安装增量 SQL；部署独立 Edge Function（verify_jwt=false，由函数自身严格核验 initData），部署 Mini App HTML；确认构建产物 mini-app.html、正式地址/CSP/客户 Bot 数字 ID、Telegram iOS/Android/Desktop/Web 签名及八语言、权限隔离、过期、频控、空/异常数据和实际投影。通过独立审核后，在 Edge 和 VPS 使用相同 V4_OPS_CUSTOMER_MINI_APP_URL=https://freegment.com/mini-app、V4_OPS_CUSTOMER_MINI_APP_BOT_ID 和 V4_OPS_CUSTOMER_MINI_APP_PAGES，统一保留各自 V4_OPS_CUSTOMER_PUBLIC_MENU_ENABLED / V4_OPS_CUSTOMER_PUBLIC_LOOKUP_ENABLED 权限策略。V4_OPS_CUSTOMER_MINI_APP_APPROVED 默认不设或 false；先在试点放行服务器，再放行 Bot，常驻按钮另设 V4_OPS_CUSTOMER_MINI_APP_MENU_MANAGED=true。现代签名不需要将 Bot token 新增到 Edge Secrets。撤回先关闭 Edge/审批开关、保留菜单管理以在下次 /start 或语言变更恢复默认；已有旧欢迎按钮仍可能存在但 Edge 拒绝访问，全量清理及 BotFather 设置需单独验收。
- 本地 Node 聚焦测试 72/72 通过（新增签名、HMAC、篡改、时效、请求边界、本人 RPC 绑定、菜单 ID/撤回和语言一致性等 8 项）；SQL 测试与 Deno 检查并入既有工作流。完整 PostgreSQL、Vite/TypeScript 构建、真实 Telegram 客户端及生产部署未执行。未触发新工作流、无真实支付或 P3.2 改动。

## 第六批 · 统一集成与放行门（2026-12-17）
- 将独立 Bot 五批提交截至 43b67bce37bf676b3b0d25f9d0c92d0aad2bb9a5 合入最新 feature/v4-unified。以统一分支现有 P3 开发为第一父提交、Bot 分支为第二父提交，不使用强制覆盖，不覆盖未上链其他账号的文件。两份 CI 文件按共同祖先进行三方合并，保留双方触发条件、测试及 P3.3/P3.4 工作。Node 聚焦回归 72/72 并验证 YAML；完整 CI 以合并提交真实 GitHub Actions 为准。
- 生产 Supabase 元数据预检：项目 ACTIVE_HEALTHY，旧版 auction alert、公开/试点查询及客服 RPC 已存在；五个新增 Bot 表/接口组尚未部署。按 customer-language → customer-market → customer-watch-alerts → customer-menu-support → customer-mini-app 顺序安装独立增量；不重装已有 auction alert，不运行新建数据库脚本或其他账号的资金、订单 SQL。上线前须确认所需 CI 成功，逐步核查 schema/RPC 权限、版本兼容及已发布模板未被替换。所有新 Bot/Mini App 开关仍默认关闭；旧生产行为保持不变。
- 集中部署仅涉及上述五份 SQL 及独立 v4-customer-mini-app Edge/页面/客户 Bot 代码。SQL 测试文件仅可在隔离 CI 数据库执行；严禁复制测试账号、测试交易、服务凭证或 Telegram initData 到生产。实际实机验收由真实客户 Bot 的授权试点账号从 Telegram 打开，不使用伪造签名或部署后自动发送通知。

## 第六批执行证据及剩余实机断点（2026-12-17 北京时间）
- 已完成双父提交统一合并：83ff5e5083058d2b7bd191901faf1f7528171b9d，前序统一分支 811d42ede2aa9744feea9bf17b39fb4d67a8adf0，独立 Bot 分支 43b67bce37bf676b3b0d25f9d0c92d0aad2bb9a5。实际树差异核对无遗漏/意外覆盖。
- GitHub Actions 实际结果：Contracts（49872421380）success，四个 job 均通过（含五项独立 PostgreSQL 增量验收）；NFT auction isolated candidate（49872425981）success。首次 Frontend Build（49872421459）因并行 P3.4 新增两条静态公共文案未进入八语言词库而失败；集中修复 d437c3ee88fb7c23e3750a8bc055af45f489c7eb 仅修改 public-ui-copy.json，不更改支付资格或钱包逻辑。Frontend Build（49873780363）success，含 Vite/TypeScript、Deno 与公共文案校验。Node 72/72。翻译修复后 NFT 候选自动触发 49873780293，归档时状态 success；合并提交的候选 CI 已通过。
- 生产 Supabase qmvvlkierfiogituccbo 已一次事务式安装五份经 GitHub 原文核验的增量，迁移版本 20261216183805 / v4_customer_smart_bot_five_batch_increment；生产复核五张新私有表 RLS、匿名/认证/服务角色均无直接 SELECT 权限，16 个新 RPC 仅 service_role 可执行，客服字段/菜单校验/市场摘要及已发布配置读取正常，旧发布模板 customer v2、internal v1 未被替换。
- 独立 Edge Function v4-customer-mini-app 已实际部署 version 1，ACTIVE，按归档 verify_jwt=false（由函数自行验证 Telegram initData）；未设置新 Secrets、未开启新功能开关。正式 https://freegment.com/mini-app 已通过浏览器实际加载 Marketplace，等待结束后显示 “Open @FgmtBot in Telegram to use Freegment.”，普通浏览器无身份保护符合预期。执行环境直连 HTTP 超时，尚未取得 Edge 无效凭证 HTTP 实际响应，也未核验 Cloudflare 具体部署 SHA。
- **尚未完成**：将统一代码接入 VPS 现有客户 Bot 轮询实例；确认运行时配置与真实 Bot getMe 数字 ID；按已归档试点规则核验真实 Telegram initData、五个业务页面、八语言和六键行为、Open Freegment 常驻按钮、订阅/客服以及撤回。未重启 VPS、未实际发送 Telegram 消息、未启用全量功能或支付/资金放行。实机完成前不得标记客户 Bot 全部上线。只做证据归档，不增建工作流。

## 实机试点隔离增量（2026-12-17）
- VPS 已实际取得统一归档 28802534d8c2bee3e356fc7665d35ec7377ff3f7 并完成独立运行目录模块加载；现行 freegment-customer-poll.service 仍 active，使用 /opt/freegment-ops-bots/freegment-customer-poll.mjs，已有 systemd 独立功能配置。客户 Bot getMe 确认 @FgmtBot 数字 ID 9247468922；Edge 生产无身份请求实际返回 HTTP 503 / disabled，符合默认关闭策略。
- 由于生产已有公开菜单/查询及独立 systemd 开关，试点绝不能通过关闭原公开功能限制用户。加入可选 V4_OPS_CUSTOMER_SMART_PILOT_ONLY=true：轮询按现有 v4_ops_customer_poll_context 当前根绑定校验每个交互，非根或校验异常保持旧菜单/查询/客服；无全局新提醒领取。Mini App Edge 使用同一独立试点开关将 p_public 和 p_lookup 同时保持 false，避免原公开配置误放行。正式放行仍须独立审核；不修改原资金、授权、订单、P3.4 逻辑、数据库结构或网页布局。
- 聚焦 Node 本地回归 75/75（新增根/普通客户隔离、权限失效、RPC 失败以及 Edge 公共配置覆盖）；使用既有 CI 路径，不新增工作流。试点上线前须核验 CI 与 Edge 新版本、真实签名和单一 VPS 轮询消费者；提醒生产实际发送与全量 Inline 另待试点验收后按同批开关检查，不在根专属试点领取全局队列。

## Secrets 容量限制与独立 Mini App 发布策略（2026-12-17）
- 生产 Secrets 写入被 Supabase 100 条上限拒绝；VPS 已完成 e15d54cf247e3584d752170034e292b0080f0bcb 的独立脚本准备和模块加载，脚本于配置阶段终止，未进入 systemd 切换。不得删减既有项目 Secrets、迁移 Bot token 或重装数据库来解决此项限制。
- 新增单行私有 release policy 与 service_role-only 投影包装 RPC，默认 disabled。数据库维护者可按审批切换 root/verified/public，五页名单由该策略控制。所有浏览器身份先由 Telegram 官方 Ed25519（仅固定已核验 @FgmtBot 数字 ID 9247468922）或已存在的可选旧客户端 HMAC 凭证验证，再调用单个私有放行 RPC；不需要新增 Edge Secrets。旧 public/lookup 环境开关、请求参数均不可改变数据库发布策略。无有效签名将直接返回 401，不访问数据库；已验证身份在 disabled 时返回 503。缺失策略、非法页、未知结果均拒绝。
- SQL 只新增 v4_ops_private.customer_mini_app_release 与 v4_ops_customer_mini_app_release 包装函数，原投影、频控、身份授权、订单/支付和客户 Bot 轮询源码不更改。无默认启用，无直接普通用户/服务角色表写权限，单独由数据库维护者设置试点模式；验证通过后才允许 root，正式切换 public 或 verified 不属于本次试点。VPS 沿用已准备的 e15d54c 客户 Bot 运行目录，只需一次服务配置，保持旧公开功能。
- 本地聚焦 76/76；新增独立 PostgreSQL 策略、权限、默认关闭、真实非根拒绝与服务端模式/allowlist 传参回归并纳入原 Contracts CI，不另建工作流。Edge 发布和实际 Telegram initData 验收以真实运行证明为准，旧客户端无 signature 且无既存 Bot token 时仍会拒绝，不降低校验条件。

### 无新增 Secrets 方案真实部署记录
- 7af235fb4a2c18aac2e8bbe79599f1df3f7a953f：Contracts 49881825962、Frontend Build 49881825880 均 completed/success。五批原 SQL 已保留，新增发布策略 PostgreSQL 测试通过原隔离数据库任务。
- Supabase 生产迁移 20261216191505 / v4_customer_mini_app_release_policy 已实际安装；私有表 RLS=true，anon/authenticated/service_role 均无直接表读写，包装 RPC 仅 service_role 可执行。初始 disabled 探针返回 disabled=true。Edge v4-customer-mini-app version 3 ACTIVE，未新增或删除任何 Secrets。安全 Advisor 对本表仅报告有 RLS 无策略的预期 INFO，私有表拒绝客户端访问。
- CI 成功后，以已验证根绑定数量恰为 1 的约束将数据库模式从 disabled 更新为 root；生产读取确认五页允许，非根测试返回 denied=true，无通知/资金操作。VPS 已准备 e15d54c 独立轮询脚本，比较至 7af235f 无客户 Bot 运行脚本变化；等待实际 systemd 切换及真实 Telegram 签名访问。用户真实实机和全量发布未验收。

## 根试点实机体验与 Mini App 集中紧凑版调整（2026-12-17）
- 用户实际 VPS 输出 ROOT_ONLY_PILOT_READY：客户轮询使用 e15d54cf247e3584d752170034e292b0080f0bcb 独立目录，active/running；Edge 无身份 HTTP 401 / identity。随后 Telegram 实机截图确认八语言首选、简体中文记忆、五个原生入口、六键及常驻 Open Freegment；商城显示实际挂牌、我的资产显示本人登记频道、我的订单显示三条订单，热门拍卖和我的店铺显示空状态，商城商品详情显示实际价格与记录时间。非空拍卖/店铺及八语言实机回归仍待验收；旧订单“未知”状态不根据截图猜测或更改业务状态。
- 用户同意紧凑版，并提供移动网站的连续两列列表、横向导航、侧边菜单作为信息结构参考。Freegment 保留独立品牌、原有深色基调和自己的青蓝活跃指标；五页统一减少字号、头部/行高及留白，连续列表取代每行独立大卡片，资产与金额双列、状态短标签、详情内容为主，保留必要只读和身份提示。订单表头按金额而非已付金额，未知状态保持未知。新增原生 modal 侧边菜单，按已授权页面分组，仅已有五页和关闭小程序；支持 RTL、键盘关闭、Telegram 原生返回，不新增钱包、搜索、虚假数据或功能入口。
- 本次仅 Mini App 前端 TSX/CSS/八语言文案及本记录；不修改 Edge、SQL、Bot、P3.2/P3.4、CI 或生产发布模式。八语言 54 键完整，已有 Bot 及 Edge 32/32 本地 Node 测试通过；本地浏览器缺少可执行文件，未完成真实布局渲染或整仓构建，依赖一次既有 Frontend Build 和随后 Telegram 实机确认。正式授权仍保持 root 试点，布局优化不是全量放行。

## 紧凑版冻结及下一轮正式业务候选（2026-12-17）
- 08a6319ae3af624eb37932772755c1106463da69 实际 Frontend Build 49886602469、NFT auction isolated candidate 49886602423 均 completed/success。根管理员提交新版商城、我的资产、侧边菜单截图，确认紧凑连续列表、双列价格、五个导航、选中下划线与侧边菜单实际生效。用户明确结束本轮布局优化，转入正式业务功能开发；不因字号/间距再单独构建。其余新版页面非空数据、八语言及实际菜单返回仍需后续业务验收覆盖，不据此宣称全量试点完成。
- 下一批独立于并行 P3.4：商城、热门拍卖增加服务器名称搜索（不区分大小写、用户名可带 @、通配符按普通文本处理）、全部/用户名/匿名号码/收藏礼物类型筛选和分页。先按筛选条件选最多 200 个匹配候选，再沿用真实固定价/托管及主网拍卖、时效、交叉挂牌互斥核验，随后分页；不承诺全目录覆盖。无符合条件的已核验记录时真实返回空；未核验或异常记录不显示。保留当前五页原始紧凑布局，仅添加业务输入与选择控件，八语言 61 键。
- 新增 v4-admin-center-customer-mini-app-discovery.sql 在既有 release policy 后安装；既有 RPC 签名和发布单例保持不变，旧读请求与新检索共用私有投影、模式、页面名单、Telegram 数字身份、15 分钟凭证及 30 次/分钟同一额度。新唯一名称 RPC 仅 service_role 可执行；私有 helper 不对服务角色或客户端开放，不接受任意 SQL 条件、用户 ID、支付或其他私人筛选。Edge 对请求形状、搜索文本长度、类型及页枚举再验证并继续白名单输出；前端只在新 Edge 与数据库均声明 discovery 能力后显示表单，因此自动前端部署先到时不影响旧版只读页面。不创建新 Secrets、表、Bot 进程、资金入口或全量发布。
- 本地客户轮询/原生导入/智能菜单/Mini App Node 回归 59/59，既有 workflow YAML 解析成功。将 discovery 安装和 SQL 回归置于现有 Contracts 独立 PostgreSQL 测试，涵盖默认关闭、根试点隔离、共享额度、页面权限、literal 查询、过滤前置、分页、价格异常和冻结/测试网拍卖不显示。完整 PostgreSQL 与 Vite 构建待本次集中 CI；未操作生产数据库或部署 Edge、变更 VPS 或根试点模式。先通过 CI，再一次性安装增量并部署对应 Edge，由实机检索验证后记录；本批不接入买卖/拍卖资金操作。并行 P3.4 保持原分支状态。

## 正式业务检索实机验收与四类资产导航重组（2026-12-17）
- ae1983f 检索候选后，并行提交 55bbd08 的 Frontend/Contracts CI 成功；生产已完成独立 discovery 迁移 20261216200654、v4-customer-mini-app version 4 ACTIVE。真实根试点截图确认 svip221 检索返回实际 200 GRAM 挂牌，不存在名称显示无匹配，收藏礼物筛选与热门拍卖显示空结果，原侧边菜单仍为旧版。数据库非根拒绝、私有 helper 和 service_role-only RPC 权限已核验。非空拍卖与店铺、八语言实机仍未验收；不据此开放资金或宣布全量上线。
- 用户确定新信息结构：顶部只有收藏用户名、收藏号码、收藏礼物、未上链资产，默认打开第一类；账户功能搬入三横菜单，顺序为登录 Telegram、我的资产、我的订单、我的店铺、广告管理、我的收益（邀请）、底部连接钱包。独立商城和热门拍卖导航取消；原 Bot 五个深链、常驻 Open Freegment、页面 allowlist 与账户隔离不改变，旧拍卖深链进入分类后的竞拍筛选。切换分类恢复热门推荐、全部挂牌及空搜索；主动筛选、排序、服务端检索及分页仍可用。
- 默认热门推荐不是虚构浏览量或成交排行。当前使用真实近期挂牌和有效拍卖截止时间，固定价与拍卖按各源排名交替混排；支持全部/出售中/竞拍中、价格升降、最近上架/开拍、即将结束；后续在真实热度指标正式验收后再替换推荐算法。每来源先按类型和文字检索限制最多 200 个候选再核验，合并排序后每页 20 条，最多浏览前 200 条；未上链复用已存在的公开目录 RPC，先取得最多 200 条已公开的近期核验记录再筛选，支持频道/群组、价格和核验时间排序。严格沿用既有公开目录与 observer 双开关、群组许可、最低价、所有权时效和管理员限制；关闭时明确说明未开放，不假称无商品。没有新 Secrets 或新发布开关。
- UI 保留独立 Freegment 紧凑风格、八语言 85 键。我的资产、订单、店铺仍为原生只读页面；Telegram 小程序身份由服务器 initData 校验，不视为官网 OIDC 或钱包会话。登录 Telegram、广告管理、我的收益与连接钱包通过用户主动点击进入官网正式 /telegram-login、/ads、/invite、/profile 页面，由官网各自执行登录、授权和钱包验证；暂不在 Mini App 内新增支付、钱包签名或会话桥接。未上链仍仅展示通过原公共目录核验的挂牌，不引入交易动作。
- 新增 v4-admin-center-customer-mini-app-catalog.sql，复用单例策略、根/验证身份、公有页许可、原 30 次/分钟额度和实际挂牌/拍卖互斥校验。独立 RPC 仅 service_role 可执行；Edge 验签后只接受明确的四分类、搜索、挂牌类型和排序枚举、页偏移，禁止客户端指定开关或他人身份，重新白名单投影。前端仅在成功受控 RPC 宣告 catalogNavigation 后切换新版，未安装增量及对应 Edge 时维持旧功能。部署顺序：现有集中 CI 通过 -> 单独安装本次 SQL、部署对应独立 Edge -> 根试点实机验收，保持当前生产策略及客户端 Bot 运行版本。
- 本地四组 Node 聚焦回归 62/62 通过、现行 Contracts YAML 可解析。新增隔离 PostgreSQL 用例覆盖四类、混合排序、分页、拍卖许可、根身份、共享额度、未上链关闭和白名单投影；本环境未装 PostgreSQL、Deno 和前端依赖，完整数据库、构建和真实 Telegram 验收待现有 CI/部署后执行。不新增工作流、无生产 SQL/Edge/VPS 改动、无 P3.4/P3.5 资金或证明代码改动。

### 四类资产导航集中 CI 及生产增量验收记录（2026-12-17）
- b3d32c736942fc82d8392f07bbdbd3d84809ba1a 的 Contracts 49898318993 四项均成功；原始 Core verification 明确执行 catalog SQL、回归 SQL 及四组 Node 62/62。Frontend Build 49898318990 失败发生于 PostgreSQL 镜像取得（containerd 镜像 Id 与旧校验不同）；并行修复 ffb2cff30e5d9bb4d559dfb596672a1a0550952e 的 Frontend Build 49898531967 completed/success，包含完整 Deno、TypeScript/Vite、八语言检查；两次提交之间没有 Mini App 业务源码改动。
- NFT auction isolated candidate 49898318780 的模拟器和范围检查成功，数据库容器初始化因 Docker Hub 429 失败，非 SQL 断言失败。b33208d026d6a1326381bb2fdfd01d99b17b17c0 只修改既有 nft-auction-candidate.yml，使用 GitHub 官方 Ubuntu 24.04 runner 预装 PostgreSQL 16、严格服务器主版本断言和隔离 auction_ci 数据库，保持全部原 SQL 测试。基于最新 P3.5 提交 a738f7a2c603eea087ca2d09d1ea3b80ffb32824 非强制更新。完整 NFT 候选 49900061810 completed/success。无新增 workflow、未重复手动触发构建。
- 生产 qmvvlkierfiogituccbo 安装 20261216204708 / v4_customer_mini_app_category_catalog，GitHub SQL 原文。根管理员绑定数量 1，发布模式 root、原五页 allowlist 保持；browse 仅 service_role 可执行，anon/authenticated 均拒绝。实际旧入口 capability=true、用户名 svip221 搜索 1 行，号码及礼物各 0 行；未上链 gate=false 探针明确 catalogClosed=true/0 行，非根 denied=true。未更改原未上链开关、权限、通知、交易或 Bot 运行配置。
- v4-customer-mini-app version 5 ACTIVE，维持 verify_jwt=false（独立 initData 验证），index.ts、handler.mjs、verify.mjs 及 deno.json 实际下载与 GitHub 原文逐一一致；无新增 Secrets。生产 HTTP 无凭证 POST 实际 401 / identity。正式 /mini-app HTML HTTP 200，脚本探针 HTTP 403 未核实 Cloudflare 构建包，不据此宣称实机通过。等待根管理员从 @FgmtBot 关闭并重新打开小程序，验证四分类默认热门、账户侧栏、检索/筛选、旧深链兼容和官网入口；保持 root 试点，不涉及资金。完成用户截图验收后再进入下一批业务。

## 四类导航实机证据与详情业务集中候选（2026-12-17）
- 用户从 @FgmtBot 重新打开实际 Mini App 并提交三张截图：默认收藏用户名、四分类标签、全部挂牌/热门推荐，显示 @svip221 200 GRAM 已上架；未上链资产实时显示 @pinbaobao 20 GRAM、频道已上架，说明生产公开目录与观察器开关当前允许展示；侧边菜单顶部登录 Telegram 并明确小程序身份已核验，顺序为我的资产/我的订单/我的店铺/广告管理/我的收益（邀请），底部连接钱包及官网连接提示。原独立商城、热门拍卖菜单已移除。截图确认导航与真实列表及账户菜单实际生效，未据此宣称号码/礼物非空数据、全部排序、外链点击、八语言实机、交易或通知真实发送已通过。
- 按既定下一轮集中开发：商品/拍卖/未上链挂牌详情从服务端按单个真实 ID 重新核验、白名单投影，不再把列表快照当作实时详情；新增购买前/竞拍前挂牌复核，官网真实 /product/:id、/auction/:id、/channels/:chatId 负责继续身份、所有权、钱包及最终交易资格核验。原生 Mini App 此批不传钱包、凭证、金额指令，不创建购买意向/订单、竞价或付款。挂牌已核验不等于付款资格，已预订或当前 Telegram 账号自己的未上链挂牌不提供继续购买。未上链热门说明改为近期核验挂牌，不声称拍卖排行。
- NFT 固定价与拍卖的提醒开启/关闭复用现有精确 NFT 身份的 customer_watch_alert_set、同一所有者订阅行、既有限额 10、共享 advisory lock、扫描/outbox 去重及频控；服务器计算摘要，客户端不能提交 NFT 指纹、Telegram ID、通知对象或任意类型事件。必须真实用户点击同意，重复开启不重复建立订阅，关闭不删除旧关注。未上链资产不冒用链上 NFT 订阅；若挂牌已失效，可在原 Bot 我的订阅管理旧提醒。根管理员试点仍不领取全局提醒队列，页面仅确认设置已保存，实际提醒发送取决于已部署 Bot 投递服务放行；未更改生产提醒开关。
- 我的订单使用原已授权订单列表及既有 v4_offchain_order_snapshot 的同账号投影同步交付、取消、退款复核、测试网锁定、已结案状态；详情仅按本人买家/卖家 ID 读取，刷新重新查证，投影不包含接收者、对手方、地址、付款引用或证据原文。原快照只覆盖最近100条订单，超出范围的列表仍保留原登记状态，详情提示不可核验；完整／更早或需处理的订单通过官网订单页面查看。测试网完成、退款与协商分配明确标注测试网，不暗示主网资金到账；不读写并行 P3.6 候选交付表或其他资金代码。
- 新独立 v4-admin-center-customer-mini-app-detail.sql 复用原发布模式/页面名单、Telegram 数字身份和每分钟30次额度；service_role-only RPC，严格 action/source/page/ID 枚举，Edge 二次校验请求、输出与用户签名有效期。只有安装后的成功 legacy release 宣告 detailActions 才启用新版详情，保持前端先部署时兼容旧读。八语言 111 键、紧凑详情按钮不改变已定稿顶栏/侧边菜单。
- 本地 Node 四组回归 65/65 成功，现行 Contracts YAML 可解析；新增隔离 SQL 回归覆盖权限、当前固定价及拍卖、失效/测试网/冻结记录、未上链开关/本人、精确同意/撤销/去重及他人隔离、状态快照和共享频控。完整 PostgreSQL、Deno/TypeScript/Vite 由现有 CI 执行；本地无 PostgreSQL 和前端依赖，未宣称全量通过，未部署 SQL/Edge 或变更 VPS、Secrets、根模式及交易开关。待集中 CI 成功后部署一次并实机验收。

### 精准详情集中 CI 与生产增量验收（2026-12-17）
- 26559bbc3a82369e91527251bef29850a29b1944：Frontend Build 49990897236、NFT auction isolated candidate 49990897257 completed/success；Contracts 49990897224 的 Core verification 154094039146 在隔离数据库权限及工作队列测试中失败，原因是 PL/pgSQL 变量 nft 与 customer_watches.nft 歧义。分支已有等效修复 1a1a265a3cf78da7a54aee7e8dbd307712fc7b28（仅将该局部变量改为 v_nft_address，表列和全部权限/测试不变）；不重复提交。修复版 Frontend Build 49992311314、Contracts 49992311322 均 completed/success；Core 154098676970 原失败步骤及 Test 均成功。原 NFT 通过后未重复构建（修复仅详情 SQL）。
- 生产应用 GitHub 修复版 SQL 原文，迁移 20261217063413 / v4_customer_mini_app_precise_detail。模式 root、原五页名单不变；detail RPC anon/authenticated 无执行权限，service_role 可执行。生产根账号实际 RPC 探针：旧 release detailActions=true；@svip221 精确详情、挂牌复核 available/listed、未开启提醒且未写入同意；@pinbaobao 详情 available/listed、模拟关闭门禁返回 closed/0 行；本账号订单详情返回 refunded，源为现有订单快照；非根 denied=true。探针仅读取业务数据（使用正常共享额度），未发生订阅变更或资金交易。
- v4-customer-mini-app version 6 ACTIVE，维持 verify_jwt=false（独立 Telegram initData 验签）；上线后下载 index.ts、handler.mjs、verify.mjs、deno.json 与 GitHub 修复版原文逐一一致。未新增 Secrets、未重启 VPS 或改变 Bot、通知投递和交易放行配置。当前执行环境直连 Edge 的无凭证 HTTP 探针超时，未取得实际 HTTP 状态，不据此宣称真实 HTTP 或 Telegram 实机通过。下一步由根管理员关闭并重新打开 @FgmtBot 的 Mini App：详情/挂牌复核、主动提醒开关及 Bot 我的订阅一致性、未上链详情、订单状态与刷新。官网入口仅核验跳转，禁止把挂牌复核等同于最终购买资格；不要求签名付款或实际交付。实际提醒发送与非根放行仍待独立验收。

### 精准详情实机反馈与客户 Bot 健康检查恢复（2026-12-17）
- 根管理员实机截图：@svip221 200 GRAM 精确详情、购买前挂牌复核成功（尚未发起付款）、开启资产提醒显示已保存；未上链 @pinbaobao 20 GRAM 仍显示正常，订单列表同步三条测试网退款/完成状态。未完成实际未上链详情、单订单详情及 Bot 订阅一致性/投递验收。返回 Bot 后 `/start`、主菜单及退出查询连续不响应。
- 用户 VPS 诊断：freegment-customer-poll.service inactive/dead、MainPID=0、Result=success、ExecMainStatus=0、NRestarts=0；持久状态 blocked=false、游标存在、1 个会话。最后日志在多次 transient_failure 后两次 healthy=false，随后正常停止；没有证据表明发生 409 或状态锁定，Telegram 上游具体 HTTP 状态未被原版记录。代码确认原健康检查把所有非成功 getMe/getWebhookInfo 响应当作确定性身份/钩子阻断，从而使连续进程以成功状态退出。
- 修复只区分确定性身份错误/Telegram 认证错误/真实 webhook 和可重试的 HTTP、格式、网络异常；未完成两项验证绝不调用 getUpdates。临时异常保留游标和会话，清除健康缓存，2/4/8/16/30 秒退避，429 至少等待 30 秒并按有效 retry_after（上限 300 秒）延迟；日志仅记录健康阶段、状态码和非敏感分类。真实错 Bot、明确认证失败、非空 webhook、既有 409 持久锁保持停止；无 webhook 改动、第二轮询、Secrets、交易、SQL 或 Mini App 前端改动。本地以最新 GitHub 依赖运行客户轮询 24/24 通过；现有集中 CI 待验收，随后只替换客户 Bot release 并重启其单一服务，保留原配置与状态。

### Bot 永久修复实机验收记录（2026-12-17）
- fd803c7b9ad011157287714f0daebc83782dd544 的 Contracts 49994587155 completed/success。用户临时重启后服务 active，截图确认 /start 回复、Mini App 开启和关闭提醒均在 Bot 我的订阅显示同一资产 @svip221 的状态；关闭保留旧关注，未证实实际提醒投递。用户随后确认 CUSTOMER_BOT_HEALTH_FIX_READY 后 /start 正常回复，并要求开始下一步。不据此宣称真实交易、全量发布或上游故障真实注入验收。
- 用户要求此后每次集中提交报告附一键可点击续开发指令：复核实际提交短 SHA 的全部 GitHub Actions 验收结果，如有失败直接修复，全部通过后继续实际归档阶段/批次及具体批次内容。不得虚构阶段或跨越真实资金门禁；阶段编号以 1c5c793 七阶段及后续 GitHub 细化归档为准。

## V4 第二阶段 · Mini App 账户业务第一批（2026-12-17，集中候选）
- 保持四类市场标签和既有侧栏顺序。顶栏登录 Telegram 打开真实签名身份账户（只投影签名用户的安全用户名/名称）；按当前 Telegram 数字 ID 统计实际登记资产与定价记录、按原页面名单展示。我的资产/店铺点行按真实 ID 和当前卖家重新读取单条记录：他人/不存在/未定价店铺记录为空，绝不传输 payout wallet 或扩展到同一钱包的其它 Telegram 账号。保留登记不等于所有权的提示，管理/上架前往现有 /offchain 真实功能入口，不新建挂牌/资金动作。
- 我的收益通过仅 service_role 的原 v4_growth_bot_my_rewards 读取已显式授权、尚有效的同一 Bot 账号短期读权限；只投影可申请、锁定、累计广告金奖励三个纳币字符串，不授予新的读取权限或包含钱包、他人订单、奖励明细。前端 30 秒短快照、刷新重新校验；未授权在官网 /invite 开启现有授权。广告管理仍经官网 /ads 核验钱包，未把 Bot 的奖励授权扩展到广告账本或投放操作。真实广告余额/原生修改需后续单独授权。
- 原生钱包连接候选以项目已固定 TON Connect SDK/UI 和官方 manifest 为基础，独立内存存储、禁恢复、禁分析事件、连接页离开时断开；仅本地显示缩略地址、网络和未核验状态，不发送钱包地址给 Edge、不请求 ton_proof、签名、支付，不共享网站会话。网站继续执行钱包身份核验。SDK 的连接界面仅支持其已确认的英/俄语种，Freegment 自身 132 键八语言；真实移动钱包连接尚需 CI 和实机确认。
- 新 v4-admin-center-customer-mini-app-account.sql 复用现行策略、五页名单、30次/分钟共享额度；account RPC 仅 service_role 可执行；Edge 验证严格 account request 形状与身份，到期拒绝，白名单回传。legacy release 宣告 accountActions 后启用，与先部署前端兼容。完整隔离 PostgreSQL 测试包含真实归属/其它账号/店铺过滤、根试点、页限制、共享额度、收益授权及聚合隐私。既有增长回归继续验证实际授权函数；新测试双重投影。原生连接静态约束测试不等同钱包实机。
- 基于并行最新 P3.7 第二批 1a1c31a53902c3500f98e8a45144d1a4de32553b；仅对最新 Contracts workflow 安装步骤追加 account SQL，保留对方所有审计工作。本地 Node 72/72、八语言完整检查通过；本环境无 PostgreSQL、Deno 或前端依赖，完整数据库与 TypeScript/Vite 构建由既有 CI 执行。未部署增量、未修改 VPS/Supabase 数据或 Secrets、未开放真实支付、真实成交、交付或自动退款。下一批在本批 CI/生产根试点实机确认后继续原生 TON Proof 会话候选及钱包绑定的广告只读授权（不绕过 P3.7 独立审计和真实交易门禁）。

### 第一批 CI 修复及生产增量（2026-12-17）
- 9d3ac70fc833a366e0ee91001b5816a1f2f6b986：Contracts 49998675857 全部通过；Frontend Build 49998675973 与 NFT auction isolated candidate 49998675975 的 emulator 均因 src/mini-app/main.tsx 收益/连接钱包 JSX 标签及文本缺失而构建失败，后者 database 通过。采用共享分支已有精准修复 25ee76d4b4524cd37b7f3be15b607289523310bb（仅恢复两处 JSX），不重复提交或重跑已通过的 Contracts；修复版 Frontend Build 49999471295、NFT auction isolated candidate 49999471501（scope、emulator、database）均 completed/success。部署前比较确认该修复版与 feature/v4-unified 当时分支 HEAD 一致，无回退并行 P3.7。
- 生产原发布模式 root，五页名单不变。仅安装经过验收的 v4-admin-center-customer-mini-app-account.sql，Supabase migration v4_customer_mini_app_account / 20261217072306 成功；旧 release 只追加 accountActions 能力，不丢现有订单快照、catalogNavigation 或 detailActions，未设 Secrets。账户 RPC anon/authenticated 均禁止执行，service_role 允许。
- 使用当前有效根绑定的脱敏生产数据库实际读探针：capability ready/accountActions true；summary 登记资产 2、定价资产 0；本人精确资产 1 条、他人资产 0 条；收益 authorized=false（未授予新同意，也未读取真实金额）；非根账号 denied=true。共用额度仍生效，未修改用户资产、订单或资金授权。
- v4-customer-mini-app Edge 从 v6 增量到 v7 ACTIVE；下载 index.ts、handler.mjs、verify.mjs、deno.json 与 25ee76d GitHub 原文逐一一致。保持独立 Telegram initData 验签及原 verify_jwt=false；无 VPS/Bot、Secrets 或其它 Edge 修改。当前只确认生产数据库和 Edge 版本，未确认 Cloudflare 前端实际部署 SHA 或 Telegram 客户端当前版本。
- 待根管理员实机：重新打开 @FgmtBot 的 Mini App，核验签名 Telegram 账户、资产精确详情/官网管理入口、空店铺与官网管理、收益未授权提示、广告官网入口、原生钱包本地连接/显示未核验/断开。无需进行付款、签名或发起交易。用户实机确认后才继续第二批（原生 TON Proof 钱包身份验证候选、Telegram 与已验证钱包身份关联、广告余额和投放数据独立授权读取、资产上架与店铺管理业务衔接）。真实付款、成交、交付及自动退款保持关闭，保留并行 P3.7 成果。

### 第一批实机反馈及钱包通信修复候选（2026-12-17）
- 根管理员实机截图确认：我的账户显示已核验 Telegram 身份，登记资产 2、已定价店铺 0，与生产探针一致；官网 Telegram 账户页面可打开；我的资产显示两条本人频道、我的店铺正确空状态、我的收益正确提示临时授权。钱包选择弹窗可打开，但用户确认桌面扫码与移动原生钱包拉起均未成功连接，移动端钱包图标缺失。未将第一批标记为全部实机通过，订单/精确资产详情/广告入口等没有本轮新截图的项目不据此新增通过结论。
- 代码定位：mini-app.html 原 CSP connect-src 仅允许 Supabase，img-src 仅 self/data，既拦截官方钱包目录和 TON Connect HTTP SSE /events、/message，又拦截图标。以官方 ton-connect/wallets-list 的 wallets-v2.json blob c2c9cedbaf12f61aaf3b50347fb7710642009fad 为可审核快照固定在本域，保持官方钱包名称、连接链接及 bridge 原样；CSP 仅加本域目录、官方目录 URL、快照中 HTTPS bridge 两个协议端点及图片来源，保留默认拒绝、原脚本/字体/表单/对象规则，不允许任意 HTTPS、iframe 或外部脚本。以后钱包目录更新应与 CSP 同批更新；若钱包服务商改变桥或图标域名，需要重新审核。
- 保留独立内存 TON Connect SDK，不恢复官网授权、不请求证明/签名/支付；明确 SDK 原生 back 返回策略，异步 bridge 状态错误和连接 CSP 违规只显示八语言通用提示，不记录私密会话/地址/URL。当前未登记独立 Telegram Mini App 短名，不假定 startapp 链接已配置；不变更 BotFather/VPS/Supabase/资金开关。待整批 CI 后重测桌面扫码、手机原生钱包和图标，再决定第二批钱包身份验证候选。
- 本地使用当前 GitHub 精确源文件执行 Mini App Node 回归 24/24 成功（含原 22 个回归及 2 个新增传输/CSP 回归）。完整前端构建与共享 CI 待集中验收，Telegram 实机未复测。

### 钱包连接实机复测及图标/外部链接体验收尾（2026-12-17）
- 29b328e 的 Frontend Build 50002701722、Contracts 50002701732、NFT auction isolated candidate 50002701547 全部 completed/success；正式域名的 37 钱包目录和 CSP 分别与归档原文件 blob c2c9cedbaf12f61aaf3b50347fb7710642009fad、SHA256 e7c05b0c9481e7ed158fc123c13fe779afe8938502ebcf2365cce6bad1450e43 匹配。用户截图已确认 TON 主网钱包本地成功连接（未核验），不凭截图宣称移动端全流程或断开重连均通过。
- 实机仍有 Keeper、Walt、Tonhub、Tomo、Mirai、Tonkeeper Pro 等远程图标空白。直接下载并检查了原目录图标，部分源返回重定向、404 或其他 HTTP 错误；本轮将 36 个可核验官方图标/官方站点 favicon 重新栅格化为本地 WebP（不加载远程 SVG），Mirai 官方图标不可达，使用中性 M 字母占位，不伪造商标。逐项来源和 SHA256 归档到 V4_MINI_APP_WALLET_ICON_SOURCES.json；37 个钱包的名称、协议链接、平台、功能和通信桥均与原目录保持一致，仅替换图片链接，目录查询版本更新以避开旧缓存。保留既有图片白名单用于 SDK 内置目录异常回退，不扩展任何脚本或网络权限。
- iOS Telegram 显示的长连接 URL 是原生外部跳转确认，TON Connect 协议参数不是乱码；不隐藏、缩短、代理或绕过 Telegram 系统保护，不改变官方钱包跳转地址。钱包选择前增加八语言核对域名/取消/二维码提示；SDK chooser 自己负责重试，正常取消、等待回传、无关 CSP 事件不再误显示连接不可用。未核验连接仍不请求证明、支付、交易签名或后台授权。等待集中 CI 和手机复测后再进入第二批，未更改生产数据库、资金或 P3.7 后续开发。
- 本地使用当前 GitHub 源文件及 37 个最终 WebP 资源执行 Mini App Node 回归 25/25 成功，覆盖源目录非图标字段不变、37 个路径/格式/哈希、八语文案、原安全边界及取消流程。完整 CI 和生产实机待验收。

### Mirai 图标补全（2026-12-17）
- 1f8a6d5 的 Frontend Build 50005742512、Contracts 50005742435、NFT auction isolated candidate 50005742577 均 completed/success。用户提供 Mirai Mini App 实际图标（640×640 WebP）；保留原始图案及色彩，仅缩放至 288×288 WebP，替换原中性 M 占位。来源记录明确为用户提供而非独立官方来源核验，保留原始与派生 SHA256，更新目录及单图缓存版本。37 个钱包的连接地址、通信桥、名称、功能和权限均保持不变。仅此项资源增量及对应回归；无需 Supabase/VPS 部署，仍待手机最终复测后进入第二批。
- 本地 Mini App 回归 25/25 通过。最终 CI 和手机实机待确认。


### 第一批最终 CI、37 款图标生产资源与手机实机归档（2026-12-17）
- GitHub 24b6ddc33f18ecb120ab9871e5c51af943567e56：Frontend Build 50006998724、Contracts 50006998503、NFT auction isolated candidate 50006998604 均 completed/success；复核三项全通过，无失败需修。相关八个 jobs 均通过。
- 生产资源检查：正式 HTTPS 目录 37/37 款钱包，37/37 本地 WebP 返回 HTTP 200，逐项内容 SHA256 与 V4_MINI_APP_WALLET_ICON_SOURCES.json 一致；非图标字段与原固定目录保持一致，生产 CSP 和正式钱包资源版本 local2 与修复候选一致。Mirai 为用户提供原图的 288×288 WebP（4210 bytes，SHA256 0d38106264c22f739c653d66976de275b9fe0093a63cc3fc5e568b6901ec5575），不冒称第三方独立官方证明。
- 根管理员明确反馈“Mini App 钱包第一批最终手机实机验收6项全部通过”。结合此前桌面扫码成功、手机连接、钱包未核验状态、钱包图标/用户提供的 Mirai 图标及原生长链接确认说明/取消重连的反馈，以用户最终六项确认结束第一批体验修复。该实机记录是用户报告，不是代理代操作，也不等于 TON Proof、广告授权或资金交易验收。不再重复触发第一批构建。
- 保持当前正式 root 模式、原发布页面、所有真实资金交易开关与并行开发成果；第二批候选单独验收后才部署。

## V4 第二阶段 · Mini App 账户业务第二批（2026-12-17，集中候选）
- 原生 TON Connect 保留第一批目录、CSP、内存连接及官方弹窗。新增明确的身份签名按钮，普通连接仍不请求签名。只允许主网标签、固定键 canonical V4R2/V5R1 StateInit（V5 标准 client context）和服务端推导原始地址；严格域名/域名字节长度、2 分钟挑战、时间戳、公钥、64 字节 Ed25519 签名及完整 StateInit；不支持的合约/动态公钥钱包须拒绝并走官网，不把身份签名当作当前链上资金/资产归属证明。协议依据 TON 官方 TON Proof 及标准钱包代码哈希文档。签名之前服务端检查 root 发布门、共享限额、签名 Telegram launch 摘要与挑战；签名通过后二次原子消耗，不允许重放或跨账号/launch。关联仅存在本次 verified initData 会话（不超过 10 分钟及 Telegram 身份期限），新挑战、显式断开或已连接钱包主动断开撤销旧关联与 Ads 授权；页面切换只断开传输，保留短期关联以进入账户业务。无官网 auth token、管理员会话、付款或交易权限联动。
- 新 SQL 增量默认 wallet_identity_enabled=false，且仅 root 模式、当前有效根 Telegram 绑定、允许页面通过；与现有服务角色 RPC 和 30 次/分钟共享限额一致。身份关联私表 RLS，anon/authenticated/service_role 均无直接表权限，仅 Edge 经 service_role RPC 访问。客户广告授权由独立显式按钮控制，关联本身不自动授权；每次读取重新核验 root、Telegram launch、关联及授权有效期。结果仅返回绑定钱包的充值/赠送/有效优惠券余额、原 Ads 近30日有效曝光/点击/花费统计、最多20条近期广告标题及状态；不传输广告链接、账目、媒体、对手方或支出操作。广告授权可撤销，前端财务快照最长30秒，官网继续独立处理实际余额/投放操作。
- 我的账户、我的资产/店铺管理增加当前账户关联钱包状态、核验入口及本人登记/定价记录与原业务管理衔接；未核验仍可进入官网由原流程重新核验 Telegram、钱包、资产所有权及上架资格，不把登记当成所有权，不新增上架、价格、更换收款钱包、资金写入端点。八语言新增身份签名、独立授权、退出、统计提示。原网站与 Mini App 的交易与签名环境保持隔离。
- 本地 Mini App Node 28/28、37 个 WebP/哈希、八语完整度、Contracts YAML 解析均通过。新增真正的 V4R2/V5R1 TON Proof 加密 fixture（签名、错误域名/挑战/地址/公钥/网络/签名/过期/非规范 StateInit）及隔离 PostgreSQL 测试（默认关闭、root、角色、会话、重放、广告独立授权/撤销、他人隔离、到期/解绑）；仍需现有 GitHub Actions 的 Deno、PostgreSQL 及 TypeScript/Vite 完整运行。生产只读取了现有 Ads 表/函数定义及根上下文函数结构；未修改生产数据库、Edge、Secrets、VPS 或任何真实资金开关。下一次全部 CI 通过后安装 GitHub 原文增量并部署现有 v4-customer-mini-app，默认关闭探针/权限核验后仅根试点打开此新门，进行不涉及资金的原生实机验收；失败先修复，不提前开放客户或交易。


### 第二批 CI 修复、生产增量及根试点预验收（2026-12-17；真实设备待用户确认）
- b8f8a12d78e52849c8316580b854b34a7582579e：Frontend Build 50042236919 失败于旧 P3.7 静态测试禁止所有 setConnectRequestParameters（未区分 identity TON Proof 与资金动作）；Contracts 50042236849 Core 154267123043 失败于隔离 Ads fixture 已存在 title 字段，最终汇总随之失败；NFT auction isolated candidate 50042236831 三项成功。共享分支已有修复 154d90918f742f8bc52adb195ba42448ba524dd8，严格限制仅 null 或精确 tonProof challenge 参数、仍拒绝 sendTransaction/signData/signMessage/session restore，验证挑战格式及回传匹配；SQL fixture 使用 ADD COLUMN IF NOT EXISTS，不修改生产 migration；并保留 R5 八语言修复。复核修复版 Frontend Build 50042916741、Contracts 50042916933、NFT auction isolated candidate 50042916717 全部 completed/success，8/8 jobs 成功，未重复提交修复或重跑。
- 生产 qmvvlkierfiogituccbo（ACTIVE_HEALTHY），部署前确认单一有效根 Telegram 绑定，原模式 root、原五页名单，Ads 实际表列与 migration 一致，wallet 私表/RPC 尚不存在。按 154d909 GitHub 原文安装 Supabase migration 20261217114001 / v4_admin_center_customer_mini_app_wallet_identity；新能力默认关闭。RLS=true，anon/authenticated/service_role 均无私表直接 SELECT/INSERT/UPDATE/DELETE 权限，anon/authenticated 不可执行 wallet RPC，service_role 可执行；默认 disabled 探针通过。Security advisor 本次相关仅私表 RLS 无政策 INFO（有意拒绝直接访问），无新相关 WARN/ERROR。
- v4-customer-mini-app 从 v7 增量到 v8 ACTIVE（保留 verify_jwt=false 与独立 signed Telegram launch 验证、原 import map），从生产下载 index.ts、handler.mjs、verify.mjs、wallet.mjs、ton-proof.ts、deno.json 共6文件与 GitHub 原文逐一相等。没有修改其它 Edge、VPS、Secrets、支付/成交/交付/退款配置。仅在确认 root 模式/五页名单/恰好一名有效根绑定且关联表无记录后，事务内打开 wallet_identity_enabled；真实数据库根状态未核验、未核验 Ads 读取不返回金额、未签发 challenge 的 preverify 拒绝、非根 denied 均通过，关联表仍0行。未伪造或替用户提交钱包 proof，未授予广告授权，未操作任何资产。若需停止本次根试点，仅将 wallet_identity_enabled 恢复 false，无需删除表或其他数据。
- 正式域名 /mini-app HTTP 200；实际加载 miniApp-D6i2tsd4.js（SHA256 fab3059b7fa5aebb8b2ce042af51b9e94e46027c03603ac5b5b4c5c09648c7ff）含 walletActions/ads_grant/ads_revoke，wallet-view-C7Eh6oRk.js（SHA256 73c7cbbdac63515ff7a491dd5498506798793a65c8f56e3fc137ae275a7ed380）含修复后 challenge 校验、TON Proof 和验证按钮；确认生产实际资源具有第二批能力，不能据此推断 Cloudflare 部署 SHA。生产 Edge 实际无 initData 请求 HTTP400/request，非法 initData 的 status 和 ads_read 各 HTTP401/identity，无敏感结果。
- 实机尚需根管理员本人：关闭旧 Mini App，从 @FgmtBot 重开。未核验普通钱包连接、广告未授权不展示；支持的 TON 主网 V4R2/V5R1 钱包只确认身份证明（不是支付/任意签名），返回显示当前 Telegram 会话钱包已验证及期限；进入广告管理仍须独立点击授权，读取本人数据，撤销立即隐藏、刷新不自动授权；我的账户/我的资产/我的店铺与原管理入口衔接；明确断开后关联及广告授权消失。手机号、initData、完整 proof、会话 token、钱包私钥/助记词不应发给聊天或日志。用户报告后再复核后端脱敏状态并归档实机结果，之后继续现有 GitHub 归档下一批正式业务。此为 Mini App 主网身份只读试点，绝不视为并行 R5 隔离测试网真实设备/交易证明；P3.7/R4/R5 NO_GO 与真实资金关闭均不变。

### 第二批根管理员 TON Proof 回传卡死修复候选（2026-12-17）
- 用户实机截图显示普通 TON 主网连接仍为「已连接 · 未核验」，确认回到 Mini App 后验证按钮禁用超过 30 秒。此前生产只读探针显示 1 条已签发 challenge、0 条成功 proof、0 广告授权；不能凭此确定钱包端签名是否实际返回。代码确认原流程仅依赖 TonConnect UI onStatusChange 且未设置等待终点；实际锁定 SDK 5.1.2 / UI 6.2.1 的 UI 回调会先 await 钱包元数据读取，原生 SDK 回调及 getter 不依赖该异步目录步骤。SDK 源码与官方 API 对照，修复明确缺陷但不能在用户复测前断言根因唯一。
- 改为原生 connector.onStatusChange + 当前 SDK wallet getter 复核，1 秒定时检查、focus/pageshow/visibilitychange、Telegram activated 事件和有界原有内存 bridge 恢复，不恢复之前的连接会话。显式准备、等待钱包、服务端校验、完成/失败阶段，25 秒回前台等待上限、115 秒 challenge 安全窗口、准备/校验有限等待；超时/取消/旧异步 chooser 回来均释放按钮并清除 pending 请求，新增八语进度/取消提示。仅接受当前 challenge 的 proof，阻断迟到与重复回调，后端响应丢失仅查询同一签名 Telegram 会话状态、不重放 proof，断开途中撤销；服务端 TON Proof 签名/身份/关联/Ads 授权规则保持不变。旧会话存储异步清理不得清除新视图内存。
- 本地按 GitHub 精确源+ 37 个原钱包资源执行 10 项回传生命周期、28 项现有 Mini App、4 项 P3.7 安全边界共 42/42 通过，使用锁定 TypeScript 7.0.2、SDK 5.1.2、UI 6.2.1、UI React 6.1.2 对修改的 TypeScript 文件进行编译检查通过。新增回传回归接入原 Frontend Build Node 22 工作流；Contracts 保留原 Mini App 安全校验且核对原始 SDK/恢复监听器清理。完整 GitHub Actions、正式前端资源及手机/电脑实机仍待验收；只修改前端、测试、文档及既有工作流，不修改生产 Supabase、资金、R4/R5/P3.7 并行成果，全部真实付款/成交/交付/自动退款保持关闭。

- 回传修复 20909465ffdcb9f931b9d71e14bc7dbf1d16350a 实际 GitHub Actions：Frontend Build 50051789953（154299813132）、Contracts 50051790113（154299813055、154299813541、154299813851、154302908847）、NFT auction isolated candidate 50051790024（154299812516、154299912245、154299912387），三个工作流均 completed/success，8/8 Jobs 全部通过。正式域名 /mini-app 及实际加载入口 miniApp-Bn61np26.js（SHA256 f8748473805462b5004d5f66bff37844dcee090e6fdd3a4c0e25b27cb9055763）、wallet-view-C7JK8qpW.js（SHA256 eb962ff072d360e1a91ad6ff9643163a8b6c8fce12f8f7d08c6bceba7a42d0eb）均 HTTP 200，确认钱包脚本含 unPauseConnection/activated/walletProofWaiting/walletProofCancel 及 25s/115s 等回传边界；不冒称 Cloudflare 具体部署 SHA 已独立验证。无需再修改 Supabase/VPS；根管理员本人须彻底关闭旧 Mini App 后重开执行不涉及资金的真实 TON Proof 实机复测。实机尚未通过，不开放真实资金或进入下一批。


### 第二批根管理员六项最终实机通过（2026-12-17）
- 根管理员明确反馈“Mini App TON Proof 回传修复后，钱包身份验证及第二批6项实机验收全部通过”。按本批实机清单：普通连接未核验及广告隔离；原生 TON Proof 验证与有效期限；当前 Telegram 会话关联；广告独立授权、本人数据读取及撤销（刷新不自动授权）；我的账户、资产、店铺及原管理入口衔接；明确断开后的关联与授权清理。以上为用户本人实机验收报告，并非代理代操作；不保存完整地址、proof、initData 或密钥。
- 复核 20909465ffdcb9f931b9d71e14bc7dbf1d16350a：三个 GitHub Actions 工作流、8/8 Jobs 全部成功；96dba2ed6f79eaf25a9e8f60df673ae83fa28275 为上述正式域名资源及 CI 证据文档归档，不包含执行代码变化。
- 本次生产 Supabase 只读脱敏复核：模式 root、wallet_identity_enabled=true，关联表一行、已过期 challenge 一行，当前有效 challenge、有效/持久钱包证明、有效/持久广告读取授权均为 0。该快照符合当前无有效钱包或广告授权的状态，不能独立还原此前已经撤销的验证历史；六项实机通过依据为上述根管理员本人报告。未修改生产数据库或执行任何资金操作。
- 结束第二批，随后沿 SMART-ACCESS-20261216 §§5–6 既有原生资产导入及多账户归属衔接待办继续。保持根管理员试点、网站独立权限及既有 Bot 确权；P3.7、R4、R5 并行成果不覆盖，真实付款、成交、交付与自动退款继续关闭，本次验收不得当作 R5 真实设备/交易证明。


### 第三批：Mini App 已关联账户资产与 Bot 原生导入衔接候选（2026-12-17）
- 按既有 SMART-ACCESS-20261216 §§5–6 原生资产导入、多 Telegram 账户归属管理待办推进，不新增 V4 阶段，不重复第二批钱包修复。我的资产→管理资产→读取已关联资产：仅根试点、有效签名 Telegram launch、同一 launch 的未过期主网 TON Proof、已有官网 durable account binding 指向同一钱包时读取。只投影账号昵称/用户名、短期账号序号、归属、资产名称、类别、状态和价格；排除其他钱包或不匹配的 payout wallet，不返回 Telegram ID、chat ID、完整地址或凭证。不创建、更换、删除永久关联；不涉及上架、定价、交付、付款。
- 最多50个关联账号、200个资产，超限明确标记；当前账号优先，前端可按账号筛选，30秒以内内存快照（proof 或 launch 先到期则提前失效），离开页面/Telegram 前后台切换时清除，不自动重读或持久化。八语言新增文案。现有资产登记和官网管理入口保持原状。
- 导入优先复用现有 Bot /start import_assets 与官方 requestChat（现有客户端支持时）；Mini App 仅在独立原生导入数据库政策及原官网已验证会话 gate 均允许时显示固定 Bot 入口，Bot 仍须验证本人、当前会话、Bot 环境开关及实际 Telegram 所有权后仅保存草稿。此批没有新增 Mini App 内嵌 chooser、没有自动跨账号写入或绕过官网验证；原生 chooser 的客户端能力与生产 Bot gate 仍须实机检查。
- 新增独立默认 false 的 asset_management_enabled，要求原 root 模式、wallet_identity_enabled 和 assets 页 allowlist；通过服务角色专用 RPC，复用共享配额，无资产/资金业务写入。Supabase 增量 SQL 为 supabase/operations/v4-admin-center-customer-mini-app-assets.sql，需待 CI 完成后单独安装、确认 native policy/底层表及现有 Bot 配置，仍默认关闭，随后仅根试点启用及实机验收。关闭此开关即停止新增能力，既有第二批不受影响。
- 本地 PGlite 隔离 PostgreSQL 执行原 release/wallet SQL、新 assets SQL 与回滚 fixture，通过默认关闭、根权限、会话/钱包绑定隔离、跨账户/不同 payout 排除、数据上限、原 Bot 双 gate、页面门禁和过期。新视图 TypeScript 7.0.2 strict 检查通过；25项 Edge/八语言回归通过。四项未改动钱包图标/资源静态检查仅因本地临时源目录未同步全部资源而未重跑，上一版 CI 已通过；原 Contracts CI 仍会运行全量测试。未部署、未开启新生产策略；P3.7/R4/R5 与资金交易关闭策略不变。


### 第三批 CI、生产 Supabase 增量及根试点预验收（2026-12-17；实机待根管理员本人）
- cf6e13ca5ca5a010dfa901dcef2e680c13de8557 的 Frontend Build 50057518848（154319475916）、Contracts 50057518810（154319475757、154319476335、154319476395、154322256572）、NFT auction isolated candidate 50057518704（154319475067、154319546576、154319546741）均 completed/success，3/3 工作流及 8/8 Jobs 全部通过，无须重跑。分支原 head 即该提交。
- 生产 qmvvlkierfiogituccbo 只读前置：原 release mode=root、wallet_identity_enabled=true、五页 allowlist 不变；现有持久钱包身份、账号关联、频道/群组、官网会话及 native policy 表列与候选一致，新 RPC 尚不存在。恰有一个有效根 Telegram 绑定，根账号有一个官网持久钱包关联，同钱包两条关联账号、五项匹配 payout wallet 的登记资产；native import 原政策 enabled=true，根官网有效 gate 一项（此为瞬时结果，官网会话后续可能过期），Mini App 当前有效 proof/Ads grant 均为0。未泄露账户/钱包/资产 ID。
- 按 GitHub 原文安装 migration 20261217140057 / v4_admin_center_customer_mini_app_assets；asset_management_enabled 初值 false，anon/authenticated 不可执行，service_role 可执行，默认 disabled 探针通过。Security advisor 仅现有相关 RLS 无 policy INFO（拒绝私表直访的设计），无新相关 WARN/ERROR。
- 现有 v4-customer-mini-app 从 v8 更新至 v9 ACTIVE，保留 verify_jwt=false（仍验证签名 Telegram launch）、原 import map；生产下载 index.ts、ton-proof.ts、handler.mjs、assets.mjs、wallet.mjs、verify.mjs、deno.json 全7文件逐一与 cf6e13c 原文一致。正式 /mini-app HTTP200，实际加载 /assets/miniApp-BCjrUuwS.js HTTP200，SHA256 e8bb89ab667c5fbf0f5faa5206e4f12617713e4c824f2812a8e3f242eea66043，含 assetManagement、import_assets、linkedAccounts、readLinkedAssets；不冒称已独立核对 Cloudflare 部署 SHA。真实 Edge 无 initData 请求 HTTP400/request、伪造 initData HTTP401/identity。
- 仅确认根模式、有效单根绑定及 assets allowlist 后，开启独立 asset_management_enabled=true；真实数据库 service_role 探针：无有效匹配 proof 的根查询返回 verify、非根 denied、过期 launch rejected，探针在事务内 rollback，不消耗生产配额。未创建或代签 proof、未操作、导入或上架任何资产，根现有有效 proof/Ads 授权仍0。原 native policy 不变，未部署或修改 VPS/Bot、其它 Edge/Secrets/业务数据或任何资金操作开关；Bot 实际环境开关及客户端 requestChat 成功仍需本人实机确认。需要停止第三批试点时仅将 asset_management_enabled=false，不改变第二批或其他政策。
- 实机清单：①彻底关闭旧 Mini App 从根 @FgmtBot 重开，未核验读取必须提示验证、不返回多账号资产；②同一主网钱包身份验证后从我的资产→管理资产→读取已关联资产，核对两个既有关联账号及各自记录（前置快照五项，实际以当前记录为准），筛选以及30秒/切前后台失效；③使用不关联的自有钱包或显式断开复测不泄露其他账号资产，非根亦不得读取，不创建新永久关联；④确保官网独立 Telegram+同一钱包有效登录，进入 Bot 原生导入，选自有带公开用户名的测试频道、超级群组并仅授权 Bot 所需确权权限；⑤两种导入仅生成草稿，重复选择不重复写，不得自动定价/上架；⑥从 Mini App 或官网原管理入口刷新，核对当前账号归属和草稿，断开或过期不再读取，任何资金动作均不执行。若现有 Bot 原生选择器未出现，报告客户端现象以便检查 VPS 开关/日志，不扩大原 native policy。
- 用户实际完成后才归档实机通过并依原 V4 七阶段 GitHub 待办继续；根试点不当作 R5 实机资金证明，P3.7/R4/R5 并行成果及真实付款、成交、交付、自动退款关闭策略保留。


### 第三批根管理员实机反馈与两项体验修复候选（2026-12-17）
- 用户截图已证明未验证时读取跨账号资产提示先验证；同钱包原生 TON Proof 后列出两个账号五项记录，按另一账号筛选正常。未完成第三批全部实机：用户观察到读取结果约30秒自动消失、右侧菜单固定「连接钱包」，无法找到断开按钮。原设计为30秒内存快照，不表示钱包证明已经到期；钱包页卸载时主动断开临时 SDK transport 但服务端 Telegram session proof 仍可有效，侧栏此前未读取服务端状态。不得将登记资产视作实时所有权。
- 新独立内存 read-lease 控制器仅在用户明确点击读取后、当前资产管理页前台时每20秒重新调用相同服务端授权 RPC，成功替换快照、保持同一已选账号；单次快照仍最多30秒，且不超过实际 proof/Telegram launch 到期。延迟响应超过旧快照时立即隐藏，只有后端新有效授权读取才能恢复。过期、拒绝或读取失败停止自动刷新；切出 Telegram/页面隐藏即时取消并清空数据与筛选，回来自动重读（原主动读取有效时），卸载停止。不会重签、续写或延长 proof，也不改变 Ads 独立授权。纠正八语「全部类型」为「全部账号」。
- 菜单打开时主动查询当前签名 Telegram 会话的 wallet status，显示已验证身份/短地址/实际有效期，未验证的当前 SDK transport 单独显示，不把已验证身份当作持久钱包连接或官网会话；管理钱包入口及在钱包页外且已验证时的直接断开按钮。直接断开先卸载私有账户视图、阻止同时重新验证，再调用原 unlink，只有服务器确认 proof 与 Ads 授权均消失才视为成功；失败明确提示并重读状态。若当前钱包页持有 SDK transport/证明流程，仍通过其原断开按钮，避免并发挑战。未启用 session restore、交易签名或新权限。
- 本地新增9项 read lease/侧栏边界、原10项 wallet proof、4项 P3.7 静态安全回归共23/23通过，TypeScript 7.0.2 / SDK 5.1.2 / UI 6.2.1 / UI React 6.1.2 对整个 Mini App 入口及依赖严格检查通过；八语言166项完整。接入原 Frontend Build 验收，完整 CI 待复核。仅前端、测试、既有 CI 与文档变更，无 Supabase、Edge、VPS、Bot 或资金策略变更，P3.7/R4/R5 保留。复测重点：连续前台查看/切换筛选超过60秒不消失；后台返回新读、真正到期提示验证；菜单准确显示短地址与身份有效期/断开，断开后跨账号数据清除且不能自动恢复；再完成第三批尚余 Bot 频道/群组导入与草稿、官网衔接验收。


### 第三批体验修复 CI 与实际生产前端复核（2026-12-17；实机待本人）
- fe7cee0d1e0413c77ab9f1d07cc0893e7df81802：Frontend Build 50075162973（154380775747）与 NFT auction isolated candidate 50075162869（154380775286、154380874977、154380875313）均 completed/success，2/2 工作流、4/4 Jobs 全部成功。Contracts 按路径过滤未触发，原第三批 cf6e13c 的三工作流与8/8 jobs仍成功；无失败、无重跑及合约修改。
- 正式 /mini-app HTTP200，实际加载 /assets/miniApp-9lQ7RC2m.js HTTP200（SHA256 1eb892687ab5b7e0735c43d9effcfb2ed84974e3c8836fd893ffd7c10b2e0329），核对生产编译代码含 read-lease 的20秒续读/30秒快照/identityDeadline 边界、allAccounts、钱包状态/断开入口及原 assetManagement/import_assets；实际 wallet-view-RZL-jEjT.js HTTP200（SHA256 6b2bb3610f7be32546187ba1009642a7e150e9e562c87b3eab515ab0167e8680）含 onTransportChange 与 restoreConnection 配置。确认正式资源具备候选修复；不冒称独立核验 Cloudflare 部署 SHA。无需修改生产数据库、Edge、VPS 或资金策略。
- 待根管理员本人：彻底关闭旧 Mini App 后重开、验证同钱包，持续前台查看至少60秒并切换账号，保持有效 proof 时正常续读、不折叠；真正 proof/launch 到期或读取被拒绝时隐藏，后台返回仅经重新授权读取恢复。打开右侧菜单核对短地址、真实有效期，点击断开后再次读取必须拒绝跨账号资产。重新验证并确保官网同 Telegram+钱包的独立登录有效，从 Bot 原生入口导入自有测试频道、超级群组，核验草稿、重复导入不重复写、官网归属且未自动定价或上架。不得执行交易或提交资金签名。只有用户实机确认后才结项并沿原归档继续下一正式批次；P3.7/R4/R5 并行成果和真实资金交易关闭策略不变。

### 第三批最终六项根管理员实机结项（2026-12-17）
- 本次重新查询 fe7cee0d1e0413c77ab9f1d07cc0893e7df81802 push Actions：Frontend Build 50075162973（154380775747），NFT auction isolated candidate 50075162869（154380775286、154380874977、154380875313），2/2 workflows、4/4 jobs completed/success，无失败。Contracts 未因本次前端路径触发；原第三批 cf6e13c 三工作流 8/8 jobs 的通过证据见前文。
- 比较 fe7cee0 → cb45197ea19a5456f623c8747992b9fc7fc9a713：仅上文生产前端验证归档增加6行，无代码/SQL/资金配置变更；保留正式 /mini-app 实际 HTTP200、miniApp-9lQ7RC2m.js 与 wallet-view-RZL-jEjT.js 的原 SHA256 证据，不将该历史检查冒称为本次新 HTTP 探针。
- 根管理员明确报告「Mini App 第三批最终六项实机验收全部通过」。据本人确认及此前截图，归档关联资产持续读取、账号筛选、钱包状态及断开、Bot 原生频道/超级群组导入、草稿保存、官网管理衔接六项接受结果；这是根管理员客户端实际验收报告，不是代理代操作或逐项独立重放。未扩大为非根全量放行、资产实时所有权或交易证明。
- 本次生产只读聚合核对：mode=root；wallet_identity_enabled=true、asset_management_enabled=true；有效根绑定1、根持久关联1、同钱包关联账号2、匹配钱包的登记资产6（较试点部署前5增加1）；草稿3且未定价3，含频道2及超级群组1，其中当前根账号草稿1。后台瞬时记录与用户确认相容；不据此单独证明每次导入、重复导入或客户端持续读取历史，不记录账号/钱包/频道标识。未修改生产数据库、Edge、VPS、Secrets、业务配置或关闭策略。
- 第三批正式结束（CI/实际生产资源归档/根管理员实机同意/脱敏后台互证）。下一批沿 1c5c793 与 SMART-ACCESS-20261216 既有待办继续，保留 P3.7、R4、R5，不新增阶段；真实付款、成交、交付及自动退款保持关闭。后续候选单独 CI 与生产根试点验收，未承诺正式全面上线。

## V4 第二阶段 · Mini App 账户业务第四批（2026-12-18，集中候选）
- 沿原 1c5c793 七阶段及 SMART-ACCESS-20261216 §§8–9、SMART-MARKET-SUBSCRIBE-20261216 的个人精准订阅管理要求，补齐第三批之后的「我的订阅」私密管理。菜单获独立真实状态探针确认后才出现；当前 Telegram 账号可读取全部既有 NFT 订阅（最多10）、提醒开关、明确确认后取消订阅，包含已不在当前挂牌目录的旧订阅。沿用原 Bot 共享订阅/提醒同意，开启调用原 watch_alert_set，关闭仅静音保留关注，取消调用原 watch 删除；不新建订阅表、通知队列或新投递服务，不假定已发送任何消息。
- 新独立 subscriptions_enabled 默认 false，仍只允许 root 模式、当前有效根 Telegram 绑定和原 allowlist、签名 launch、30次/分钟共享额度、service_role 专用 RPC，按同一身份锁和原 Bot 归属校验执行，拒绝跨账号/过期/未放行请求。新 RPC 无钱包、资金、收款、挂牌、订单或交易权限。Edge 严格请求枚举、固定 UUID、回传白名单、时效及数量检查。前端不缓存私有列表，隐藏时清空/回前台重读，操作失去确认时提示刷新；退订需二次明确确认；八语言共175键。
- 独立 SQL 及隔离回归进入既有 Contracts；实际签名/伪造用户、非法请求、关闭/拒绝/限流/到期、返回字段和八语言聚焦 Node 5/5 通过。完整 PostgreSQL、Deno、前端构建及真实 Bot/Mini App 同步需本轮 CI 与后续根试点实机验收。未变更生产数据库、VPS、Edge、通知投递或现有真实资金交易关闭策略，P3.7/R4/R5 不回退；不将候选等同生产发布。第四批 CI 通过后只安装独立 SQL、更新现有 Edge 并核验正式前端，再仅根试点启用 subscriptions_enabled. 实机验证订阅显示、Bot 与 Mini App 双端开启/关闭同步、取消确认及取消后同步、过期/关闭/账号隔离。不要求实际资金或发送提醒。

### 第四批 CI、Supabase 生产增量及根试点后端核验（2026-12-18；实机待本人）
- 8f8d3a8f799af1bd8adfa8bf8577b9b6132092df：Frontend Build 50101617273（154474487281）、Contracts 50101617281（154474487300、154474488008、154474488179、154477854862）、NFT auction isolated candidate 50101617300（154474487542、154474582755、154474583403）全部 completed/success，3/3 workflows、8/8 jobs，无失败或重跑。部署前确认 feature/v4-unified 与该提交一致。
- 生产 qmvvlkierfiogituccbo ACTIVE_HEALTHY；原 root 模式、五页名单、wallet_identity_enabled=true、asset_management_enabled=true；恰有1有效根 Telegram 绑定，原 Bot 订阅列表、同意及删除函数存在。根已有1条订阅、开启提醒0；不记录账号、资产或订阅 ID。生产迁移 20261217163737 / v4_admin_center_customer_mini_app_subscriptions 按 GitHub SQL 原文成功，初始 subscriptions_enabled=false；anon/authenticated 不可执行、service_role 可执行，默认关闭探针通过。相关私有表 RLS 保留；安全 Advisor 相关项仅既有 RLS 无 policy INFO（拒绝直接客户端访问的设计）。
- Edge v4-customer-mini-app 既有 v9→v10 ACTIVE，verify_jwt=false（继续独立 Telegram initData 验签），import map 不变。部署后下载7个文件逐一与候选原文完全一致；仅 handler.mjs 相对 v9 变化。未改变 Secrets、其它 Edge、客户 Bot 或 VPS 通知投递配置。
- 实际正式 /mini-app 正常加载，普通浏览器按设计提示 Open @FgmtBot in Telegram to use Freegment；浏览器 DOM 显示实际 main script /assets/miniApp-Ud4FkDqW.js（与上批文件名不同）。CI Vite 日志构建为 miniApp-BkJ4QqEB.js，不能仅由不同环境的文件名推断内容相同；直接打开生产 JS 受浏览器访问限制，本次未独立取得其正文或 SHA256，不冒称完整生产资源哈希/Cloudflare 部署 SHA或真实 Edge HTTP 请求证明。新前端菜单的可用性由真实 Telegram 实机核验。
- 在独立默认关闭及 Edge 内容核验后，仅在原 root 门、五页名单和恰一有效根绑定条件下开启 subscriptions_enabled=true，其余策略不变。真实 service_role SQL 探针在回滚事务内执行：能力查询 ready 且不返回列表、根本人读取 ready、1项订阅/0提醒、与现有 Bot list 完全一致、非根 denied、过期 rejected 均 true。探针未变更真实订阅或发送通知，回滚共享额度计数。未支付、成交、交付或自动退款，P3.7/R4/R5 均保留。
- 待根管理员实机：彻底关闭并从 @FgmtBot 重开 Mini App，侧栏出现我的订阅；确认本人现有订阅及关闭状态；Mini App 开启后返回 Bot 我的订阅显示开启；Bot 关闭后 Mini App 刷新显示关闭且仍保留订阅；对本人选定的临时测试订阅测试取消确认/保留，再明确取消，两端刷新后均移除；用非根自有账号复测不得显示/访问根专属订阅页面、无根数据泄露。非根仍可使用原独立 Bot 自己的功能；实际提醒投递未开启/未验收，绝不要求资金签名或转账。若新入口不出现，报告实际客户端并重新检查生产资源，而非提前全量放行。需要撤回第四批可独立关闭 subscriptions_enabled，不改变前三批。待本人确认后才结项及继续下一正式业务批次。

### 第四批最终六项根管理员实机结项（2026-12-18）
- 本次重新查询 8f8d3a8f799af1bd8adfa8bf8577b9b6132092df 的全部 push Actions：Frontend Build 50101617273（154474487281）、Contracts 50101617281（154474487300、154474488008、154474488179、154477854862）、NFT auction isolated candidate 50101617300（154474487542、154474582755、154474583403），3/3 workflows、8/8 jobs completed/success。比较至874ea5f2be508bc23ea3261a9be987614d860e98，仅生产验收文档增加8行；结项前统一分支 HEAD 与该提交一致。
- 根管理员明确报告「Mini App 第四批最终六项实机验收全部通过」：我的订阅、Mini App 开启提醒、Bot 同步开启、Bot 关闭后 Mini App 同步且保留订阅、临时订阅确认/取消及双端移除、非根账号隔离，按上文六项原清单正式接受。此为本人实机报告，不是代理代操作、独立逐项重放或实际通知送达证明；保留前述生产 JS 正文/哈希未取得的限制。
- 本次生产只读脱敏汇总：mode=root、subscriptions_enabled=true、wallet_identity_enabled=true、asset_management_enabled=true；有效根绑定1、根当前订阅1、开启提醒0，与试点部署前快照一致；记录相容于本人关闭提醒及移除临时测试订阅的报告，不将瞬时快照单独当作逐项操作历史。迁移 20261217163737 仍在；anon/authenticated 无新 RPC 执行权限，service_role 有执行权。不记录账号/订阅/资产标识。未改变生产数据、Edge、VPS、Secrets、真实通知投递或资金策略。
- 第四批正式结束（全部 CI、既有生产增量及后端核验、实际客户本人验收和本次脱敏复核）。按 1c5c793 / SMART-ACCESS-20261216 既有计划继续下一正式业务批次，P3.7/R4/R5 及真实付款、成交、交付、自动退款关闭策略不变。不新增阶段或将根试点冒称全量正式开放。

### 第五批候选：Mini App 原生客服工单（2026-12-18）
- 承接 SMART-ACCESS-20261216 §4 客服入口及既有客服需求，仍属 V4 第二阶段，复用 Bot 的五类结构化问题、本人最新工单、进行中唯一工单及 Admin Center support 队列；不新增独立客服系统或交易流程。八语种标签沿用 Bot，员工回复保留原文并过滤链接/控制字符。
- 新 service_role-only RPC 使用签名 Telegram ID、根模式及独立默认关闭 support_enabled；仅允许状态能力探针、本人读取、显式确认提交；禁用、拒绝、过期、共享额度及既有客服创建限额均沿用安全边界。无自由文本、钱包授权、资金或通知投递权限。已有未结案工单会复用，不自动重试提交；失败时先刷新查询。
- 候选验收要求：Frontend Build、Contracts（新增 SQL 回滚与 Edge 签名/投影测试）、其它被触发工作流全部成功，方可部署增量 SQL 与原 Edge handler，再在原根试点确认运行资源和脱敏后台状态。非根不能读取根工单；未发布前不得开启 support_enabled。
- 实机清单：①根客服入口和本人最新工单；②选择类别/问题、确认前不创建；③确认提交、Bot 读取相同工单且重复提交复用未结案；④后台同一任务处理/合法回复；⑤Mini App 与 Bot 刷新同步结案和回复；⑥其他账号隔离、无资金签名或交易动作。P3.7/R4/R5 保留，真实付款、成交、交付、自动退款继续关闭。

### 第五批 CI、Supabase 生产增量及根试点后端核验（2026-12-18；实机待本人）
- f5352a2ca347874e433d535e1a47f5da8aadd93f：Frontend Build 50107459451（154495193070）、Contracts 50107459362（154495193295、154495193612、154495193984、154499116949）、NFT auction isolated candidate 50107459647（154495194662、154495317235、154495317262）全部 completed/success，3/3 workflows、8/8 jobs，无失败或重跑；部署前后确认统一分支未新增或回退其它候选。
- 生产 qmvvlkierfiogituccbo 初始 root 模式、五页名单、wallet_identity_enabled=true、asset_management_enabled=true、subscriptions_enabled=true；有效根绑定1，根已有工单0、未结案0；全局已有工单1及客服任务1（非本人记录内容未读取）。既有 Bot support v2 RPC 存在，客服/任务/试点/共享额度四私有表 RLS 均保持开启。生产迁移 20261217170409 / v4_admin_center_customer_mini_app_support 使用本次 GitHub SQL 原文成功；support_enabled 初始 false，默认关闭服务角色探针通过；anon/authenticated 无新 RPC 权限、service_role 有执行权限。相关安全 Advisor 仅既有四张私有表 RLS 无 policy INFO，设计上拒绝直接客户端访问。
- Edge v4-customer-mini-app v10→v11 ACTIVE，继续 verify_jwt=false（原独立 Telegram initData 验签）、import map 不变；部署后下载七个文件（index.ts、ton-proof.ts、handler.mjs、assets.mjs、wallet.mjs、verify.mjs、deno.json）逐一与候选原文完全一致，仅 handler.mjs 较 v10 改变。未改动其它 Edge、Bot/VPS、Secrets 或通知投递。
- 实际访问 https://freegment.com/mini-app 正常显示非 Telegram 启动提示 Open @FgmtBot in Telegram to use Freegment，DOM 主脚本 /assets/miniApp-CUxPFNsO.js（与第四批不同）；CI 构建为 miniApp-DLbiSTBj.js。不同环境文件名不构成资源正文一致证明，未独立获得正式 JS 正文或 SHA256、Cloudflare 部署标识，也未模拟真实 Telegram 签名 HTTP 请求；真实前端客服入口由本人实机确认。
- 仅在原 root 门、原五页且前三项已启用策略、恰一有效根绑定条件下，将独立 support_enabled=true；其余策略不变。真实 service_role 回滚探针显示 capability_ready、own_ready、own_empty、same_bot_ticket、non_root_denied、expired_rejected、wrong_pair_rejected 七项均 true；未创建、修改真实工单/任务、通知或资金记录，额度计数回滚。重复工单复用及 Admin Center 真正回复、关闭仍需本人实机验证。
- 本人实机六项：①从 @FgmtBot 彻底关闭重开 Mini App，侧栏客户服务显示本人暂无工单；②选账户/登录，首次提交进入确认页，返回可取消、刷新后仍无工单；③再次明确提交一张测试工单，在 Bot /ticket 或客服刷新见同一工单编号，Bot 再确认提交相同类别/问题仍显示同号，Mini App 不显示第二张提交表单；④根管理员 /admin/tasks 认领该工单并填非敏感测试回复后「回复并结案」；⑤Mini App/ Bot 刷新见原编号、已结案及一致原文；⑥另一自有非根 Telegram 账号 Mini App 不得访问根客服入口/工单，原 Bot 独立能力不受影响。不同客户端/语言反馈如实记录，不要求任何付款或资金签名。实机未完成不得结项、继续下一正式批或全量放行。可独立关闭 support_enabled 撤回本批，前三批和第四批不受影响。
- P3.7/R4/R5 并行成果不回退；真实付款、成交、交付及自动退款继续关闭，未触碰实际资金执行配置。

### 第五批最终六项根管理员实机结项（2026-12-18）
- 再次查询 f5352a2ca347874e433d535e1a47f5da8aadd93f 的 push Actions：Frontend Build 50107459451（154495193070）、Contracts 50107459362（154495193295、154495193612、154495193984、154499116949）、NFT auction isolated candidate 50107459647（154495194662、154495317235、154495317262）全部 completed/success，3/3 workflows、8/8 jobs。与 2ccb9795ffdb8675857faa4fae56957eed1a2f91 比较仅增加生产归档文档9行，结项前统一分支 HEAD 与其一致。
- 根管理员明确报告「Mini App 第五批最终六项实机验收全部通过」，接受上一节实际清单：原生客服、分类及确认取消、重复工单防护与 Bot 同步、Admin Center 实际认领及回复、结案及回复双端一致、其他账号权限隔离。这是本人实机验收报告，并非代理重新操作。
- 本次生产只读脱敏汇总：mode=root、support_enabled=true、subscriptions_enabled=true、wallet_identity_enabled=true、asset_management_enabled=true；有效根绑定1，根工单1、已结案1、未结案0、已回复1、与约定测试回复完全匹配1、共享 Admin Center support 任务与 bot-support 工单关联1。anon/authenticated 无新 RPC 执行权，service_role 有执行权。该快照相容于本人完整闭环报告，不将快照单独当作全部点击历史；不读取/保存个人身份或工单标识及无关客户内容。延续生产资源正文及哈希未独立取得的限制。
- 第五批正式结束；本次未改动生产数据、Edge、Bot/VPS、Secrets、现有交易权限或通知投递。按 1c5c793 及 SMART-ACCESS-20261216、SMART-BOT-EXPERIENCE-20261216 既有规格推进剩余正式业务，不新增七阶段，不回退 P3.7/R4/R5，真实付款、成交、交付及自动退款保持关闭。

### 第六批候选：Mini App 八语言设置与主动公开商品分享（2026-12-18）
- 承接 SMART-BOT-EXPERIENCE-20261216 的明确语言同步及 SMART-ACCESS-20261216 §§4、7、8 的主动分享；复用已有 Telegram 数字 ID 语言偏好表与 Bot RPC，不新增语言表、网页语言同步或 Bot 发送动作。Mini App 菜单仅在独立真实查询通过后显示语言设置；八种原生语言名、明确保存、打开/恢复时重读，已保存返回值更新当前语言及 RTL，Bot 下一次正常交互读取相同偏好。
- 使用独立默认关闭 language_settings_enabled、public_share_enabled；仅 root、当前有效签名会话及共享限频、service_role 新 RPC。分享只接受 marketplace 的固定价公开 NFT UUID，核验当前实际挂牌及互斥拍卖、已有公开市场播报且价格匹配；只返回布尔准入，不返回任何私人字段、任意 URL 或价格。30秒内由客户自行点击 Telegram 原生选择聊天分享官网固定商品短路径，或主动复制；不发送消息、不写入推广/奖励、不假定发送完成。不允许订单、未上链频道或非公开/失效/未播报商品、任意外链。关闭各功能相互独立。
- 已复核官方 Telegram Mini Apps、Sharing Button、Main Mini App/direct link 规则：原生 openTelegramLink 和 https://t.me/share/url?url=URL 编码组合；未登记/核验 Main Mini App 或短名，故本批不生成 startapp，也不改旧 Inline 查询、官网短链接及 Referral Engine；待既有合规及实际配置证据后继续深链/推广归因联动。无需支付、钱包签名、提现或通知。
- CI 新增隔离 SQL 及 Edge 验签、八语言共215键、字段白名单和公开链接准入回归；候选通过全部工作流后才进行独立 SQL/Edge 增量及根试点实际验收。实机：八语言保存/RTL，Bot /start 或语言设置及另一账号隔离，公开合格商品分享选择器及取消、复制官网正确链接，私有和关闭/失效资产不显示分享，不生成奖励或交易。P3.7/R4/R5、真实付款/成交/交付/自动退款关闭策略不变。


### 第六批 CI、Supabase 生产增量及根试点后端核验（2026-12-18；实机待本人）
- d52eec223c5b6ee01cc32fecd561d8c15d5a9431：Frontend Build 50113343154（154515870670）、Contracts 50113343204（154515870036、154515870645、154515870677、154519701564）、NFT auction isolated candidate 50113343286（154515868601、154515948043、154515948129）全部 completed/success，3/3 workflows、8/8 jobs，无失败或重跑。部署前确认 feature/v4-unified 与该版本一致。
- 生产 qmvvlkierfiogituccbo ACTIVE_HEALTHY；既有五页、mode=root、四原功能开关 true、有效根绑定1。生产迁移 20261217173325 / v4_admin_center_customer_mini_app_experience 按候选 SQL 原文安装成功，language_settings_enabled/public_share_enabled 初始均 false。真实 service_role 两项默认关闭探针均 true；anon/authenticated 无新增 RPC 执行权限，service_role 有。安全 Advisor 查询未返回涉及该新增 RPC 或涉及本次核对的 release/limits/customer_bot_languages 的命名发现项；不据此宣称整个生产库无其它历史 Advisor 项。
- Edge v4-customer-mini-app v11→v12 ACTIVE，保持 verify_jwt=false（原独立 Telegram initData 验签）及原 import map。GitHub 中六个函数源码文件逐一核对，唯一变化为 handler.mjs；沿用生产已安装的 deno.json（仓库该目录没有独立 deno.json），部署后下载七个文件逐一与部署输入一致。不改动其它 Edge、Secrets、Bot/VPS、投递或资金策略。
- 正式 https://freegment.com/mini-app 实际正常渲染未在 Telegram 启动的预期提示 Open @FgmtBot in Telegram to use Freegment，DOM 主脚本 /assets/miniApp-CyjvzMFS.js（与第五批不同）；CI Vite 构建为 miniApp-DUorCBw8.js。环境产物名不同，未取得生产 JS 正文或 SHA256、Cloudflare 部署 SHA；不冒称独立证明前端代码完全一致或真实 Telegram 身份 HTTP 请求，需本人客户端核对新入口。
- 在回滚事务中临时打开新功能，使用实际 service_role、现有根 ID 和实际公开固定价商品验证：读取与 Bot 相同、八语言 Mini App RPC→Bot RPC 写读一致、Bot RPC→Mini App RPC 读一致、非根拒绝、过期拒绝、公开商品准入、真实现有非 listed NFT 拒绝、订单私有页拒绝、非根分享拒绝全部 true。未持久写入偏好或额度计数，无消息发送/奖励写入。随后仅在原 root 模式、五页、四原开关均开启、有效根绑定恰一且两新开关此前关闭的条件下开启 language_settings_enabled/public_share_enabled。生产最终复核 language_ready、share_ready、root_only 全 true（只读业务探针，额度回滚）。实际当前公开挂牌准入数1，供实机测试的公开用户名 @svip221；实际资格可能随挂牌状态变化。
- 待根本人：①关闭旧 Mini App 重开，侧栏语言设置有八个语言选项，明确保存各语言，Arabic RTL 可读、金额/用户名不乱，最后恢复简体中文；②Mini App 保存英文，Bot /start 或正常交互显示英文，再用 Bot 语言设置切回中文，Mini App 重开/刷新显示中文；③另一自有非根账号保持自己 Bot 偏好，Mini App 不开放根语言设置或私有数据，勿新建根绑定；④在收藏用户名搜索 @svip221，若此时仍合格，详情点击分享进入 Telegram 选择聊天，取消不发送（可自行选择 Saved Messages 受控测试）；⑤点击复制链接，核对仅官网 /product/UUID，打开正确商品，不包含 initData/身份/钱包/推广参数；30秒资格过期后应重新核验；⑥我的订单/私有资产/未上链等无分享，已失效/不合格商品不提供分享（如当前无法自然测试失效，报告实际情况，后端真实非 listed 探针已拒绝，禁止为测试下架正式商品）。无交易、签名或实际推广奖励；实机未确认不得结项或继续下一正式批次。
- P3.7/R4/R5 保留，真实付款、成交、交付及自动退款继续关闭。两新开关可单独回退，不影响前五批。


### 第六批最终六项根管理员实机结项（2026-12-18）
- 再次查询 d52eec223c5b6ee01cc32fecd561d8c15d5a9431 的全部 push Actions：Frontend Build 50113343154（154515870670）、Contracts 50113343204（154515870036、154515870645、154515870677、154519701564）、NFT auction isolated candidate 50113343286（154515868601、154515948043、154515948129），3/3 workflows、8/8 jobs completed/success。与 f05800f05e670e47de8095f0299973d6981cf735 比较仅增生产归档文档10行；结项前 HEAD 与该归档一致。
- 根管理员本人明确报告「Mini App 第六批最终六项实机验收全部通过」，接受上文八语言/RTL、双端语言同步、账号隔离、公开挂牌原生分享、复制公开链接、失效及私有数据隔离六项。这是本人客户端实机报告，不是代理独立逐项重放或证明实际消息已发送。
- 本次生产只读脱敏汇总：mode=root，原四功能与 language_settings_enabled/public_share_enabled 均 true；有效根绑定1、根持久语言记录1且合法八语言值1、根已恢复简体中文1，当前公开挂牌分享准入1。迁移 20261217173325 仍在；anon/authenticated 无新增 RPC 执行权，service_role 有。快照与本人验收相容，不单独证明所有语言切换历史、剪贴板或聊天选择器操作。延续生产 JS 正文/哈希未独立取得的限制。
- 第六批正式结束；本次未改动生产数据库、Edge、Bot/VPS、Secrets、实际投递或资金策略。按照 1c5c793、SMART-ACCESS-20261216 与 SMART-BOT-EXPERIENCE-20261216 继续剩余业务，不新增阶段，不回退 P3.7/R4/R5；真实付款、成交、交付及自动退款保持关闭。


### 第七批候选：本人邀请资格、真实归因统计及原生推广分享（2026-12-18）
- 承接 1c5c793 第二阶段及 SMART-ACCESS-20261216 §§4、7、8 / SMART-BOT-EXPERIENCE-20261216 已归档的推广入口；保留「我的收益（邀请）」既有官网授权及收益查询，补齐 Mini App 内的本人邀请码/分享能力，不新增阶段或独立归因系统。
- 新增独立 invite_share_enabled 默认 false、仅 root 试点及 service_role RPC；严格绑定已验签 Telegram 数字 ID、原页面许可、共享限频、官网最长15分钟的 Bot 读取授权、相同钱包/TG 对、当前主网证明及已有可用邀请活动。复用 v4_ops_customer_invite，代码仅允许32位小写十六进制；真实归因人数来自既有 growth_attributions 聚合，不返回被邀请方身份、钱包或奖励金额。读取授权可以通过既有官网入口撤销；客户端展示租约最长30秒且不超过授权/钱包证明/活动/签名会话；离开或切入后台立即清理，过期后手动重读；不承诺已复制或已外发链接远程撤回。
- 客户主动使用 Telegram 原生选择聊天分享或复制既有 https://t.me/FgmtBot?start=ref_… 链接（非 startapp），无自动发消息；八语言文案及 RTL，分享需合格的当前活动与已有本人代码。无活动、无授权、证据过期、其他账号、关闭及 public 模式拒绝。保留原官网生成/读取、Bot /start 归因及营销路径，不在本批写入新归因、代码、奖励、充值、提现、交易或活动启用。
- 开发前生产脱敏只读汇总：capture_enabled=true、当前符合既有邀请活动门禁数0、根现有邀请码记录1且目前可用邀请资格0。生产不创建或激活测试活动；真实正向分享实机需后续已有合法有效活动，当前只验收实际拒绝路径，正向由隔离 SQL fixture 与 Edge 测试覆盖，不伪报全链路生产验收。
- 独立目录本地 Node 专项34/34通过（含新增两项）；钱包37图标回归因隔离目录无二进制资源而排除，完整仓库 CI 仍保留；SQL、完整 Frontend Build、Contracts、NFT auction candidate 待 GitHub Actions。全 CI 通过才执行独立 Supabase 增量、Edge、根试点验收，保留 P3.7/R4/R5 并行成果及真实付款、成交、交付、自动退款关闭策略。本次无生产修改。


### 第七批 CI、Supabase 生产增量及根试点后端核验（2026-12-18；实机待本人）
- 62f4521cc972648ec845169eb4c5cbe79e18e8a4：Frontend Build 50125311341（154557965674）、Contracts 50125311469（154557965459、154557966179、154557966493、154561159394）、NFT auction isolated candidate 50125311311（154557963813、154558175369、154558175402），全部 completed/success，3/3 workflows、8/8 jobs；Core verification 日志确认新增邀请 SQL/测试、两项 Edge/分享回归及37钱包图标检查成功。生产部署前 feature/v4-unified 与该 SHA 一致。
- qmvvlkierfiogituccbo ACTIVE_HEALTHY；应用候选原文 migration 20261217183031 / v4_admin_center_customer_mini_app_invite，默认 invite_share_enabled=false，真实 service_role 默认关闭探针 true，anon/authenticated 无新 RPC 执行权限，service_role 有。三个既有私有表 release/limits/growth_bot_read_grants 的 RLS 无策略 INFO 属于默认拒绝架构，实际 anon/authenticated 均无四种直接表操作权限；Advisor 未返回命名为该新增 RPC 的发现项，不据此宣称生产库全局无历史风险。
- Edge v4-customer-mini-app v12→v13 ACTIVE，保留 verify_jwt=false（独立 Telegram initData 验签）、原 deno.json import map。仓库六个运行源码逐一与原部署比对，唯一改变 handler.mjs；部署后七个文件逐一匹配输入。无其他 Edge、Secrets、Bot/VPS 改动。
- 正式 https://freegment.com/mini-app 浏览器正常渲染公开启动提示 Open @FgmtBot in Telegram to use Freegment；生产 DOM 主脚本 /assets/miniApp-CUwlrqjD.js（与第六批不同），CI Vite 为 miniApp-IyyMzZDk.js。环境产物名不同；未独立获取生产 JS 正文或 SHA256/Cloudflare 部署 SHA，不冒称前端完整同一性或真实 Telegram 启动验签已经实机通过。
- 在回滚事务中仅暂开新增根试点开关，以生产真实根绑定、真实 service_role 调用核对 actual_no_campaign_denied、nonroot_denied、expired_denied、invalid_page_denied、existing_bot_no_invite 全 true；额度和试点临时写入回滚。因生产当前无匹配活动，未创建/激活任何活动，不伪造授权或奖励/归因；正向分享与授权、活动暂停/过期、计数、账号隔离由隔离 CI 证明。随后按原五页、root、六原开关开启、有效根绑定1、新开关原关闭、无合格活动条件，仅开启 invite_share_enabled。
- 最终生产只读脱敏：root_only=true、invite_share_enabled=true、earlier_six_flags=true、root_bindings=1、eligible_campaigns=0、root_codes=1、root_eligible=0、live_grants=0、anon_denied/authenticated_denied/service_allowed/private_table_direct_denied 全 true。新开关可单独回退；无需启动任何资金功能。
- 待根本人：①关闭旧 Mini App 后从 @FgmtBot 重新打开，进入「我的收益（邀请）」看到「邀请推广」与无可分享状态，不能显示分享/复制按钮或他人数据；②前往官网收益页，完成官网既有 Telegram 与同钱包身份核验，在官网明确开启临时 Bot 读取授权（最长15分钟、无付款，勿发送任何敏感凭证）；③返回 Mini App 刷新：收益若获合法授权可显示既有真实快照，而邀请仍因无有效活动不可分享；④官网关闭临时读取授权，返回刷新确认收益不可再读取、邀请依然拒绝；⑤切换另一个自己控制的非根 Telegram 账号，不应读取根私有数据或进入根专属邀请能力，不新增根绑定；⑥关闭/重开或等待会话到期后再次核对拒绝路径，分享和复制按钮均不出现，不开启活动、不发送推广消息、不产生归因/奖励/资金动作。真实正向邀请链接、原生分享、复制、归因人数的生产实测暂不可执行，独立注明「无活动，拒绝路径通过」而非实际正向通过。
- 本次 P3.7/R4/R5 并行成果及真实付款、成交、交付、自动退款关闭策略保持不变。根本人实机反馈前不结项、不进入下一正式批次。


### 第七批六项根管理员实机受控结项（2026-12-18）
- 复核 62f4521cc972648ec845169eb4c5cbe79e18e8a4：Frontend Build 50125311341（154557965674）、Contracts 50125311469（154557965459、154557966179、154557966493、154561159394）、NFT auction isolated candidate 50125311311（154557963813、154558175369、154558175402）3/3 workflows、8/8 jobs 全部 completed/success；37a625e13586fafe467a01be6fc30aaa81f4835f 仅增加生产归档文档11行，结项前 HEAD 与其一致。
- 根管理员本人确认六项实机全部通过：邀请页面、官网临时授权、授权后读取、撤销、账号隔离、无有效活动拒绝分享及复制。本人实机报告并非代理逐项独立重放；无有效活动，真实正向分享、复制、归因人数生产实测留待已有合法有效活动，隔离 CI 正向测试不替代该实测。不擅自创建/激活活动、发奖励或发送推广消息。
- 本次生产只读脱敏：root_only=true，invite_share_enabled=true，六既有开关均 true，根绑定1，合格活动0、根码记录1、有效邀请资格0、有效读取授权0，anon/authenticated 拒绝 RPC、service_role 可执行，迁移记录1。快照与实机报告相容，不单独证明过去授权操作或历史发送；继续保留生产 JS 正文/哈希未独立取得的限制。
- 本批受控范围正式结束；按 1c5c793 第二阶段统一运营与 SMART-ACCESS-20261216 §9 继续既有 Admin Center / Bot Center 的 Mini App 可观测性、独立紧急控制与审计，不新增阶段，不修改生产数据、Edge、Bot/VPS、资金或 P3.7/R4/R5 并行成果。真实付款、成交、交付及自动退款保持关闭。


### 第八批候选：Admin Center Mini App 试点状态、独立紧急暂停及审计（2026-12-18）
- 承接 1c5c793 第二阶段统一运营和 SMART-ACCESS-20261216 §9；复用已验收的 Admin Center / 双 Bot 控制中心 → 客户 Bot，根管理员专属 Mini App 试点控制。展示原发布单例的 mode、五页 allowlist、七项功能配置、更新时间及最近20条本面板暂停审计，明确数据库策略不代表 Telegram 客户端/消息运行健康，不统计未观测分享、访问或成交。
- 复用 member_for_basic_session 读取、member_for_session 敏感操作（现有钱包签名/MFA 机制），auth.uid()、实时根角色与会话权限；普通员工、anon、service_role 不得绕过真实根会话或访问私有表。公开 RPC 精确绑定 root，不接收客户端 actor/wallet；私有投影不可直接执行。固定允许暂停目标、明确原因与确认、完整单例版本校验及行锁、同一事务写入既有 audit。被其他运营修改的旧快照或重复暂停拒绝；请求失败禁止沿用旧数据误操作。
- 候选只允许收紧 root 模式：七项独立功能、五个页面（不能去掉最后一页）、全部 Mini App 暂停（mode=disabled）；不提供从 disabled、verified、public 模式扩大准入的接口，不创建活动或资金门禁，不直接恢复。恢复或重新开放继续既有受控部署/安全复核流程，避免把根运营权限变成生产放行权。暂停钱包同时影响依赖钱包的关联资产/广告读取；已读取快照、旧 Bot 按钮或已复制链接不能远程清除，后续服务端请求受实际门禁；不停止已成立订单、原 Bot 消息与网站业务。
- 新独立 SQL v4-admin-center-customer-mini-app-admin.sql 和隔离回归加入现有 Contracts，沿用钱包登录及真实近期签名 fixture；覆盖普通员工、未签名/过期签名、撤权、单项/页面/整体暂停、旧版本冲突、审计、最后一页及运行 RPC 的拒绝。新增纯前端数据白名单/门禁/依赖/原因测试本地 Node 4/4 通过，完整 PostgreSQL 与 TypeScript/Vite、现有 NFT auction candidate 由 GitHub Actions 执行（本地缺 PostgreSQL/前端依赖，不宣称全量完成）。无新增 workflow。
- CI 全部通过后只部署本次 SQL，无 Edge/VPS/Secrets 变更；先根管理员只读实机、员工拒绝、签名门禁，然后仅选择当前无有效活动的邀请推广进行受控暂停及审计验证；其恢复通过单独受控复核，避免为实测暂停全站或已有前六批功能。全局/其他页面暂停由隔离测试覆盖，不扩大生产放行。P3.7/R4/R5、真实资金关闭策略保留。本次未修改生产数据。


### 第八批 CI、Supabase 生产增量及根管理门禁核验（2026-12-18；实机待本人）
- ad79982b458c09e53c8acb7a791c870ea8db2da2：Frontend Build 50136118704（154596009793）success、NFT auction isolated candidate 50136118791（154596008916、154596133878、154596133905）success；Contracts 50136118885 的 Unified/Historical 两 Job success，Core 154596009718 因 authenticated 角色解析私有 schema 的 has_function_privilege 文本参数触发 permission denied，汇总 154598314735 failure。根因仅测试断言，不放宽私有权限。
- f832b6fa0c4cd5757c9f7b3ac810675caf3900dd 仅修改 v4-admin-center-customer-mini-app-admin.test.sql（6增1删）：实际员工直接私有投影拒绝测试与 owner 角色下检查实际 API role 的有效 ACL 分离。Frontend Build 50165604361（154699860258）、Contracts 50165604258（154699860004、154699860498、154699860899、154703277048）全部 completed/success；原失败的管理员/待办隔离步骤 success。NFT candidate 原成功且修复文件不触发该 workflow；综合3类 workflow/8个最终有效 Job success，不将未触发说成新跑。部署前统一分支 HEAD 与修复 SHA 一致。
- 生产 qmvvlkierfiogituccbo：部署前单例1、root 模式、原五页与七功能均 true、有效根管理员1、合格邀请活动0；按已通过候选 SQL blob 82c067444577828d1042791f1d2d11601458ee97 原文应用 v4_admin_center_customer_mini_app_admin，迁移 20261217215350 记录1。安装仅新增私有投影及两个受控 RPC，不改变数据或七开关、页面、Edge/VPS/Secrets；投影实际结果 root/五页/七开关一致、暂停审计0。
- 新 RPC anon/service_role 均无 EXECUTE；authenticated 可请求但必须实际根会话，并在暂停时完成既有近期签名门禁；实际 authenticated 无身份负向探针读和写都捕获 42501，invite=true & pause_events=0，回滚事务，无伪造生产根或员工会话。私有 projection anon/authenticated/service_role 拒绝，release 表 anon/authenticated 无直接读/改权限。Security Advisor 0029 标记两个既有架构式 authenticated SECURITY DEFINER RPC（显式根及 auth.uid 门禁、空 search_path、隔离 CI 实际员工/签名/撤权/过期验证）；未声称无警告。0008 release 私有表 RLS 无策略是默认拒绝，不放宽。Advisor https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable 。
- 正式站点 /admin/tasks 浏览器实际显示 Connect TON 与授权管理员钱包提示；主 HTML 引用 /assets/main-7PnQlZ7f.js，未验证签名后的管理面板、前端发布 SHA 或 JS 正文哈希。实际路由 /admin/tasks?section=bots&view=customer 由 AdminShell 源码确认；/admin/bots 非有效路由（不要使用）。不能替本人签名，不将登录入口/数据库投影视为实机完成。
- 待本人：①在 /admin/tasks 以已授权根钱包登录，双 Bot 控制中心→客户 Bot→Mini App 试点控制，读取最新配置；七功能根试点允许、五入口根试点允许；②确认根试点与无扩大准入的按钮，未填写原因不能暂停，未完成/过期敏感签名时提交仅邀请推广应被拒（若已有有效签名则跳过此实际拒绝，隔离 CI 有覆盖）；③已有自有员工账号可检查不出现根控制且无法读取/写入，不创建新员工或降权根账号；④展开敏感操作验证签名（非转账），填写固定非敏感原因「第八批邀请推广受控暂停验收」，仅暂停邀请推广，确认保存且该项关闭、其它六功能和五页不变；⑤关闭重开 @FgmtBot Mini App 核对邀请推广能力不可用、原前六批不受影响，后台读取最新配置显示目标、原因及时间，截图/告知结果。⑥本人完成上述测试回报后，独立后端核对实际唯一暂停审计和未变化策略、当前无合格活动，再执行狭窄受控恢复仅 invite_share_enabled=true，根须重新读取及确认拒绝路径（无活动仍不可分享）；不从界面直接扩大准入，不为测试关闭整体/其它页面或激活活动。无有效活动的正向推广实机仍待合法有效活动。未完成受控恢复及本人验收前不结项、不启动下一正式批次。
- P3.7/R4/R5 保留；真实付款、成交、交付及自动退款保持关闭。没有修改资金、订单、广告或奖励记录。


### 第八批前五项受控实机及仅邀请推广恢复（2026-12-18；第六项待本人）
- 重新复核 f832b6fa0c4cd5757c9f7b3ac810675caf3900dd：Frontend Build 50165604361（154699860258）、Contracts 50165604258（154699860004、154699860498、154699860899、154703277048）全部 completed/success；原 ad79982 的 NFT auction isolated candidate 50136118791（154596008916、154596133878、154596133905）success，修复仅 SQL 测试未触发该 workflow。三类 workflow/8个最终有效 Job success；与 55af1ade4ad2ae5d639b0c0ec3c73234d1fc1d50 比较仅增生产归档10行，恢复前统一分支 HEAD 与该归档一致。
- 根管理员本人明确报告前五项受控实机全部通过；这是本人实际报告，并非代理重放客户端或代签。生产脱敏独立证据：单例1，root 模式及原五页/其余六功能未改，invite_share_enabled=false，当前有效根管理员1，匹配暂停事件恰1，实际审计 wallet/actor 与当前根成员匹配，target=feature:invite、reason 与「第八批邀请推广受控暂停验收」吻合、beforeMode/afterMode 均 root，暂停时间 2026-12-17T22:28:04.186294Z（北京时间12月18日06:28:04），合格邀请活动0，第八批迁移记录1。真实 service_role 使用生产现有根绑定的回滚探针 root_binding_ready、paused_rejected 均 true，不返回个人ID。
- 按已约定受控范围，在短事务中锁定活动表与发布单例、校验完整单例版本/唯一匹配审计/根身份/无有效活动。只将 invite_share_enabled 恢复 true，并记录 updated_at、reason=Controlled recovery after root invite pause acceptance；比较除上述三字段外的完整行完全相同，否则回滚。恢复成功 2026-12-17T22:30:52.262175Z（北京时间12月18日06:30:52）。不伪造根管理员签名、身份或恢复审计；历史真实暂停审计保留1，恢复由本归档和生产策略时间/原因留证，面板仍只展示暂停记录。没有开放 verified/public，未更改五页/六功能、活动、奖励、资金门禁、订单、Edge/VPS/Secrets。
- 恢复后独立生产回滚探针（实际 service_role、实际根绑定）actual_root_no_campaign_rejected=true、nonroot_denied=true、root_only=true、七开关全 true、五页原序、原暂停审计1、合格活动0、迁移1。限额临时写入回滚；anon/authenticated 不得执行邀请 RPC，service_role 有权限；两管理 RPC anon/service_role 无执行权，authenticated 仍需实际根角色及暂停敏感签名。
- 第六项待根本人：Admin Center /admin/tasks?section=bots&view=customer → Mini App 试点控制 → 读取最新配置，邀请推广恢复为「根试点允许（仍需实际授权）」、原六功能及五个页面仍允许、最近暂停审计依然存在。关闭并从 @FgmtBot 重开 Mini App，进入「我的收益（邀请）」确认邀请推广入口恢复、无有效活动时依旧不显示可分享/复制链接（不激活活动或发奖励）。经本人确认再正式结束第八批，依 1c5c793 与既有规格继续下一正式批次；无有效活动的正向分享实测仍为保留项。P3.7/R4/R5 及真实付款、成交、交付和自动退款保持关闭。


### 第八批最终六项根管理员受控实机结项（2026-12-18）
- 复核 f832b6fa0c4cd5757c9f7b3ac810675caf3900dd：Frontend Build 50165604361（154699860258）、Contracts 50165604258（154699860004、154699860498、154699860899、154703277048）全部 success；原 ad79982 的 NFT auction isolated candidate 50136118791（154596008916、154596133878、154596133905）全部 success，修复仅测试 SQL 未触发后者。三类适用 workflow、8个最终有效 Job 全部通过。5e9838827490ab5074faba7a04da701578fecf24 相对修复仅增加归档文档18行，结项前统一分支 HEAD 与其一致。
- 根管理员明确确认最终六项受控实机验收全部通过（七项功能及五页、根签名/员工隔离、暂停邀请推广、审计、恢复及无有效活动拒绝）。此前实机截图显示邀请推广入口恢复且没有可分享邀请；属本人实机确认，不是代理重放或代签。
- 本轮生产独立只读脱敏核对：root 模式、原五页、七开关全 true、invite 恢复 true、恢复时间 2026-12-17T22:30:52.262175Z 且原因匹配受控恢复、真实根暂停审计恰1且保留、有效根绑定1、合格活动0、迁移记录1。无活动正向分享/复制仍需合法有效活动；不虚构、激活活动或奖励。继续保留前端发布正文/哈希未独立取得的限制。
- 正式结束第八批；本轮结项未修改生产数据、Edge、VPS、Secrets、资金、奖励或订单。按 1c5c793 及 SMART-ACCESS-20261216 §9 继续既有第二阶段运营可观测性，保留并行 P3.7/R4/R5 成果，真实付款、成交、交付、自动退款继续关闭，不新增阶段。


### 第九批候选：Mini App 已核验运行请求统计与运营可观测性（2026-12-18）
- 承接 1c5c793 第二阶段及 SMART-ACCESS-20261216 §9，复用已验收 Admin Center / 双 Bot 控制中心 → 客户 Bot → Mini App 试点控制，增加近7个 UTC 日的操作响应统计。列表、分类、查询、详情、挂牌复核、账户、钱包、关联资产、订阅、客服、语言、公开分享资格通过/未通过、邀请资格通过/未通过，共15类。只计服务端已有业务门禁成功返回、身份签名仍有效的请求，包含重复刷新；不是独立访客、实际打开/分享/发送、资产导入/上架、真实成交或奖励，不把未观察事件写成漏斗结果。失败、未授权、限流等无成功计数，不新增访问黑名单或营销归因。
- Edge handler 只向 observer 传固定类别，不传账号、搜索词、钱包、签名、链接、工单或响应正文；生产通过 Supabase EdgeRuntime.waitUntil 异步、最多2秒、无重试的服务角色 RPC 写入，仅保留 UTC 日/类别/计数，写入时清理30日外历史。最佳努力采集可能漏计，失败不改变业务响应；不开启采集或根模式关闭则无计数新增，无运行时支持则不采集。参考 https://supabase.com/docs/guides/functions/background-tasks 。
- 新独立默认关闭的统计策略及私有 RLS 表，禁止 anon/authenticated/service_role 直接读写；service_role 仅允许受控计数 RPC，管理员读 RPC 复用现有基本会话和实际根角色，无扩权/修改发布开关接口。读取失败不展示陈旧数据；0明确表示无已记录响应而非没有访问。前8批及其紧急控制独立，不改变任何钱包/支付/活动/交易权限。
- 隔离目录 Node 专项及现有回归 40/40 通过（未下载37款二进制图标，完整图标测试仍在原 CI 中）；新增 SQL 验证默认关闭、非枚举拒绝、真实服务角色计数、7日投影/30日清理、真实员工拒绝、root 读取以及单项停采和全局门禁。PostgreSQL/Deno/完整 TypeScript/Vite及其他工作流待 GitHub Actions，不冒称本地全量通过。沿用现有 Contracts，无新 workflow。
- 全部适用 CI 通过后才部署独立 SQL 及原 Edge 入口/handler 的增量，先验证默认关闭、原业务不受影响、真实根权限/非根隔离，再在原根试点受控开启统计并实际触发分类、搜索、详情、订阅/语言/邀请资格拒绝等读取，核对增量计数/页面刷新、无有效活动不等于分享、拒绝路径、独立停采且业务不受影响。禁止为了测试写入伪造生产事件或激活活动；未实测的实际分享、导入、上架、成交及完整跨入口归因仍留原计划及明确放行。本轮候选不改生产。P3.7/R4/R5 保留，真实付款、成交、交付及自动退款继续关闭。


### 第九批 CI、Supabase 生产增量及根试点初始采集（2026-12-18；实机待本人）
- 8feeb40e69e7a50d25a798316ac9301c2c059a36 的全部 push Actions：Frontend Build 50177075082（154739888492）、Contracts 50177075043（154739888251、154739888677、154739888827、154742467654）、NFT auction isolated candidate 50177075091（154739887172、154739964856、154739964957）全部 completed/success，3/3 workflows、8/8 jobs，无失败或重跑。Core 日志确认新统计 SQL、投影和服务端 observer 回归、37款钱包图标校验、Deno check 成功。部署前统一分支 HEAD 与该提交一致。
- qmvvlkierfiogituccbo ACTIVE_HEALTHY，原 root 模式、五页、七功能开启、有效根成员1、邀请暂停历史审计1，两个统计表此前不存在。按 GitHub SQL blob f16bdc20611f63ef61f77cf6057d32d677455c8b 原文安装 migration 20261217225834 / v4_admin_center_customer_mini_app_metrics，迁移记录1。默认关闭单例1、统计行0、两私有表 RLS 开启；anon/authenticated/service_role 无直接表读写，计数 RPC 仅 service_role、汇总 RPC 仅 authenticated 且实时根会话。实际 service_role 默认关闭返回 false、非法类别拒绝、authenticated 无身份汇总拒绝、统计行仍0，事务回滚；未伪造正向生产事件或根身份。Advisor 两项相关类型：私有表 RLS 无 policy INFO（默认拒绝架构）、authenticated SECURITY DEFINER RPC WARN（显式实时根和 auth.uid 门禁，CI 真实员工/root 会话覆盖）；未宣称生产整体无 Advisor 风险。见 https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable 及 lint=0008_rls_enabled_no_policy。
- Edge v4-customer-mini-app v13→v14 ACTIVE，verify_jwt=false（保留原独立 Telegram initData 验签）、import map 不变；部署前仓库与 v13 比较仅 index.ts、handler.mjs 变化，保留原生产 deno.json，其他四个源码一致；部署后实际下载7个文件逐一与部署输入完全一致，ezbr_sha256=81f046e5eedf14d834bde0cd15ab69876bf46e3bb4a3d888d7b92e543f9ae04a。未修改其它 Edge、Secrets、Bot/VPS、消息或资金门禁。
- 浏览器实际核验正式 /admin/tasks?section=bots&view=customer 显示 Freegment Admin Center 和 Connect TON 管理员钱包登录提示；主 HTML 引用 /assets/main-Cf1ZhgX7.js（此前 main-7PnQlZ7f.js），CI 主 JS 为 main-CoKAD6MV.js。不同环境产物名不证明正文一致，未取得生产 JS 正文/哈希或 Cloudflare 部署 SHA，尚未实际签名进入根面板。真实统计采集（包括 EdgeRuntime.waitUntil 实际运行）需本人操作后查询脱敏计数证明；CI 或回滚探针不是实机结果。
- 在核验原 root 模式/原五页/七开关、实际有效根 Telegram 绑定1、统计0且策略默认关闭后，仅开启独立 customer_mini_app_metric_policy.enabled=true；最终 root 模式、五页、七开关、邀请审计1均保留，启用后初始统计行0，合格邀请活动0。真实公开挂牌分享资格查询当前返回 @svip221（随真实挂牌状态变化）。没有写入任何人工统计事件、激活活动或更改根身份。先收集本人真实请求并读近七日计数；随后由维护者仅暂停该独立统计策略，保留原业务门禁及历史计数，待本人验证暂停时真实业务响应仍正常且计数不增后恢复，观察异步在途请求完成；不将停采当作清除历史或远程停止 Mini App。
- 待本人六项：①根钱包登录原后台面板「Mini App 运行请求统计」点「读取近七日」，看到 UTC 日期、采集策略开启及15类真实计数；②从 @FgmtBot 关闭重开 Mini App，正常浏览分类、搜索 @svip221、看详情（如仍合格）、可点购买前复核但不点付款/成交，后台重新读取，确认相应已验签响应计数增加；③正常查看公开挂牌分享资格，若出现分享/复制按钮无需实际发送；进入「我的收益（邀请）」刷新，当前无活动时只能增加邀请资格不可用而非通过，禁止激活活动；④已有自有员工账号不显示/不能读取根统计面板，另一非根 Telegram 账号无根私有权限；独立 CI 与生产 unsigned/ACL 补证，不新增员工或根绑定。完成前四项反馈后，核对生产聚合并独立停采，再指导⑤停采期间继续浏览、详情和邀请拒绝路径，后台显示暂停且计数不再增长（先等待在途后台写入结束再取基线）；⑥安全恢复仅统计策略，刷新新真实请求后计数再次增长、原七功能五页/审计与资金门禁不变。无实际分享、成交、奖励、转账或签名资金操作，不视重复请求为独立人数；异步最佳努力或自动刷新可能改变精确计数，不要求一点击必然+1。
- 第九批生产增量已完成，根本人前四项与后续停采/恢复六项实机未确认前不结项、不进入下一正式批次。保留 P3.7/R4/R5 并行成果，真实付款、成交、交付及自动退款继续关闭。


### 第九批前四项实机结论及独立统计停采（2026-12-18；第五、六项待本人）
- 复核 8feeb40e69e7a50d25a798316ac9301c2c059a36 的全部 push Actions：Frontend Build 50177075082（154739888492）、Contracts 50177075043（154739888251、154739888677、154739888827、154742467654）、NFT auction isolated candidate 50177075091（154739887172、154739964856、154739964957）3/3 workflows、8/8 Jobs 全部 completed/success；871150e022f90ef4036dadd28bc7e2e27afe43ce 相对候选只增生产归档10行，停采前统一分支 HEAD 与其一致。
- 根管理员明确报告前四项实机全部通过：根运营面板、七日真实请求增长、分享与邀请资格区分、账号权限隔离；这是本人实机报告，非代理独立逐项重放。本人首次收益截图提示未开启官网临时读取授权；当时独立查询有效官网 TG 会话2、具备同会话主网钱包证明2、读取授权0、真实合格活动0，故并非官网登录同步故障。本人明确授权后截图显示可申请0 TON、锁定0 TON、累计广告金奖励0.01 TON，独立生产查询当前有效授权1、可读取1且与三项截图金额完全吻合；当前无邀请活动，拒绝分享路径正确。未改变权限或代替本人授权，不披露账号/钱包/会话标识。
- 独立生成真实统计的脱敏核验：原 root 模式、五页与七功能均 true、实际根绑定1、邀请暂停审计1、迁移1，采集开启；真实累计21次、11个日/类别记录：page_read1、browse1、search1、detail2、account7、wallet1、support1、language1、subscriptions1、share_eligible3、invite_unavailable2；其它类别0。计数是成功的服务端响应，不代表独立访客、实际发送、成交或奖励。前述截图及计数足以证实已观测路径，非所有客户端操作完整日志。
- 经本人授权，仅在短事务中使用统计策略表 ACCESS EXCLUSIVE 锁，等待已读取策略的在途记录事务结束，核验完整发布策略指纹 ed752731f39292b08822ed50f5a15d0d 及原根试点状态，再修改 customer_mini_app_metric_policy.enabled=true→false。停采后观测 2026-12-17T23:15:03.094328Z（北京时间12月18日07:15:03）；原发布策略完整指纹不变，七功能、五页、root 不变；历史统计11行、累计21次，完整排序聚合指纹 58935f46fc62d5bb85d852affab61270，作为实机第五项冻结基线。未更改其他发布策略/活动/奖励/订单/真实资金权限、未清除统计、未伪造管理员签名或审计。
- 停采后真实 service_role 回滚探针：disabled_collector、catalog_ready、earnings_ready、earnings_authorized、invite_unavailable、all_counts_unchanged、collection_paused 均 true；探针使用当前真实根绑定但不模拟 Telegram 客户端签名，不持久写入统计或限频记录，不代替本人实机。停采期间本人从 @FgmtBot 关闭重开，浏览分类、搜索 @svip221、查看可用详情、查看收益/邀请（收益授权到期时合法要求再次明确授权），后台「读取近七日」显示「采集暂停或未启用」，历史21次/11类记录不增长。本人确认第五项后读取冻结指纹及原发布策略，再仅恢复统计 enabled=true；指导本人第六项真实操作及后台读取增长。恢复成功及实机六项确认前不得提前结项或启动下一正式业务批次。保留 P3.7/R4/R5，真实付款、成交、交付、自动退款关闭策略不变。


### 第九批第五项实机通过及仅统计采集安全恢复（2026-12-18；第六项待本人）
- 根管理员本人明确报告第五项通过：停采期间原业务正常，后台显示「采集暂停或未启用」，累计21次未增长；截图显示全部15类计数与冻结基线一致。复核 844c180f04988da845eb832110e16d911eee60d9 相对 871150e 仅新增归档文档8行，恢复前统一分支 HEAD 与 844c180 一致；未改变已通过 8feeb40 的3类 workflow/8个 Job 候选代码。该实机结论为本人反馈，非代理代签或逐项重放。
- 恢复前生产独立只读核验 2026-12-17T23:21:21.628288Z：采集 false、历史11行/累计21次、完整排序聚合指纹 58935f46fc62d5bb85d852affab61270 与停采基线完全一致；原发布策略指纹 ed752731f39292b08822ed50f5a15d0d 不变，root、五页、七开关全保留，邀请暂停历史审计1、合格活动0。冻结期间未写入任何统计。
- 依本人明确授权在短事务内锁定独立统计策略，校验完整发布策略与冻结统计指纹、恰一有效根绑定且策略仍为关闭，唯一修改 customer_mini_app_metric_policy.enabled=false→true。恢复后独立快照 2026-12-17T23:21:39.795041Z（北京时间12月18日07:21:39）采集 true、历史11行/21次及两个指纹仍完全相同、root/五页/七开关/邀请暂停审计1/活动0未变。无人工正向统计写入、不伪造签名或审计、无 Edge/VPS/Secrets 或资金、订单、奖励、活动修改。
- 第六项待本人：从 @FgmtBot 关闭重开 Mini App，正常浏览、搜索、查看详情，后台「读取近七日」显示根试点采集策略开启且原21次基础上有真实请求增长（可能含重复刷新，不要求精确每次+1），邀请无活动拒绝和原七功能五页不变。不要求发消息、启用活动、支付或资金签名。经本人确认并独立查询真实增长再正式结束第九批，按 GitHub 既有 V4 七阶段归档开发下一批；P3.7/R4/R5 并行成果及真实付款、成交、交付、自动退款关闭策略保持不变。


### 第九批最终六项实机验收及正式结项（2026-12-18）
- 复核 8feeb40e69e7a50d25a798316ac9301c2c059a36 的全部 push Actions：Frontend Build 50177075082、Contracts 50177075043、NFT auction isolated candidate 50177075091 全部 completed/success，三类 workflow、8个 Job 全部通过。2719414ef1fe06e64196468968d3eba4def28433 相对 844c180 仅新增安全恢复文档7行，结项前统一分支 HEAD 与其一致。
- 根管理员明确确认全部六项实机通过：根统计读取、真实请求增长、分享/邀请资格区分、账号权限隔离、独立停采且原业务正常、仅统计恢复并重新增长。此为本人反馈，不是代理代签或客户端重放。
- 恢复后独立生产只读脱敏核对 2026-12-17T23:25:31.806881Z（北京时间12月18日07:25:31）：采集 true、统计11行、累计28次，相对停采冻结及恢复即时基线21次净增7次。真实增长分布：列表读取1→2、分类浏览1→2、关键词查询1→2、详情读取2→4、公开分享资格通过3→5；其余计数不变（账户7、钱包1、客服1、语言1、订阅1、邀请资格不可用2）。未观测类别仍为0。计数包含重复请求及自动刷新，不代表独立用户、实际发送、成交或奖励。
- 原发布策略完整指纹 ed752731f39292b08822ed50f5a15d0d 不变，root 模式、原五页、七功能全 true、邀请暂停审计1、当前有效活动0、迁移记录1。保留生效活动缺失导致推广正向实机待验的限制；不激活活动或发奖励。未取得生产前端 JS 正文/哈希的限制继续保留。
- 正式结束第九批。结项只读核验及 GitHub 文档归档，不写生产统计、数据、Edge、VPS、Secrets、资金、订单、奖励或活动。依 1c5c793 的既定七阶段及 SMART-ACCESS-20261216 剩余业务继续实施，不另立阶段；保留 P3.7、R4、R5 并行成果及真实付款、成交、交付、自动退款关闭策略。


## 下一正式业务集中候选：SMART-ACCESS 精准挂牌启动与失效降级（2026-12-18）
- 第九批已正式结项，依 1c5c793 原七阶段及既有第三阶段 SMART-ACCESS-20261216 §7 补足精准商品入口的接收侧（不另设 V4 阶段）。此轮只实现原六批公开分享功能明确保留的深链候选，不重做 P3.7、R4、R5 或 Mini App 前九批。
- Telegram 官方 https://core.telegram.org/bots/webapps 的 Main Mini App/direct link 会将 startapp 传入 start_param 及 GET；接收器只采用完整 Ed25519/HMAC 验签通过的 initData 内 start_param，浏览器 GET/SDK 未验签值仅可触发读取请求，不能决定目标、权限、支付或归因。候选标识限定 p_<公开商品UUID>_v<正数挂牌版本>，仅对应主网已有公开固定价 NFT；不接受未上链/拍卖/订单、任意外链、旧版或私有对象。
- 独立默认关闭 deep_link_enabled，且仍依赖既有 root、marketplace、public_share_enabled、实时根 Telegram 绑定、有效签名及共享限频。复用 customer_watch_fixed 的真实 admitted version、金额、有效期与互斥拍卖核验及已有公开市场挂牌金额匹配，旧版本或停售返回空；v0 旧托管版本不具备明确版本边界，谨慎暂不支持。仅投影公开只读名称、类型、金额、挂牌时间、ID和版本；不返回身份/钱包/订单、推广来源、任意链接或资金资格。主流程与旧分享按钮不变；不将深链读取冒充分享、独立访客、成交或奖励。
- Mini App 对匹配启动参数在原根商城门禁读取成功后显示单独只读挂牌预览、刷新及返回商城；失效或闭合明确降级，不跳至新挂牌、不自动开启官网或钱包。恢复前台重新核验、最长30秒清除旧预览、身份过期立即隐藏；八语言提示含 RTL。候选不生成任何 Telegram Main Mini App 链接，不配置 BotFather/短名、发布 Inline 卡片、自动传播或发放奖励。正式链接发行、店铺及其它入口、活动来源映射、旧链接回退和实际平台合规放行仍按原 §7、§10 及既有归档实施；应先取得配置与合规证据，不能以候选接收器冒称已上线或通过实机。
- Node 隔离测试36项通过（不含37款钱包二进制图标完整校验，仍由现有 CI 执行）；新增测试覆盖签名 start_param、错误签名、URL/请求注入、版本/字段投影、限频/过期及八语言。现有 Contracts 加入隔离 PostgreSQL SQL 与测试，覆盖默认关闭、权限、正向准确版本、旧版本/重上架、非公开、拍卖、非根、过期、独立开关、原分享暂停及页门禁；本地未提供 PostgreSQL/Deno/完整 TypeScript，待全部 GitHub Actions 检验。无新增独立工作流。
- 通过全部 CI 后，仅受控安装独立 SQL 并核对默认关闭、原七功能与统计正常，不提前启用 public/verified；实际正向启动需已配置的 Main Mini App/direct link、合规批准且根试点受控开启，使用真实已公开且有正数版本的挂牌，拒绝路径先验收，保持真实业务数据不改、不伪造活动。P3.7、R4、R5 不变；真实付款、成交、交付及自动退款继续关闭。此提交不改生产。


### SMART-ACCESS 精准商品启动候选 CI、生产默认关闭部署及受控拒绝核验（2026-12-18；实机待本人/配置及合规证据）
- df18a65fe4112402fe54128ee32f18a65e5c7cf7 全部 push Actions：Frontend Build 50184018356（154763984488）、Contracts 50184018361（154763986587、154763986848、154763987013、154766453729）、NFT auction isolated candidate 50184018324（154763983698、154764062632、154764062705）均 completed/success，3/3 workflows、8/8 Jobs。Core 日志确认新 SQL 及隔离 SQL 回归、signed Mini App start_param 测试、37款钱包图标完整检验及 Deno check 成功。部署前统一分支 HEAD 与 df18a65 一致；不需修复 CI。
- 生产 qmvvlkierfiogituccbo ACTIVE_HEALTHY，原发布策略 root，五页、七功能全开，独立统计采集仍开，真实有效根 Telegram 绑定1、邀请暂停审计1；原完整策略指纹 ed752731f39292b08822ed50f5a15d0d。新 launch RPC/字段此前不存在。按 GitHub SQL blob 79e38a4b2b9bb80a7c796f67e80211de95357768 安装迁移 20261217234206 / v4_admin_center_customer_mini_app_launch；独立 deep_link_enabled=false，字段之外完整原策略指纹不变，RPC 仅 service_role 可执行，anon/authenticated 无执行权。安全 Advisor 当前未返回针对新增 launch 函数的命名发现；release 私有表的既有 RLS 无 policy INFO 保留默认拒绝（https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy）；未声称项目其余 Advisor 发现已全部清除。
- Edge v4-customer-mini-app v14→v15 ACTIVE，保留 verify_jwt=false（已有独立 Telegram initData 签名核验）及 Deno import map。部署前对比唯一变化 handler.mjs、verify.mjs，原其它生产文件不变；部署后实际下载7个文件逐一与部署输入完全一致，ezbr_sha256=f4a0808f110226cf3b95b72ebaa392ce4319028da3fc87f2eb217bd745c86e57。未改动其它 Edge、Secrets、VPS、BotFather 或资金门禁。
- 真实挂牌数据独立查询：已核验固定价 NFT 1，符合本批正数版本且市场金额匹配、无互斥拍卖的挂牌0；现有唯一可核验项版本0，按本候选必须拒绝，不能伪造、重新登记、修改挂牌/价格/交易来满足正向实机。回滚事务内用真实根绑定及现有 v0 商品核对默认关闭拒绝；仅事务内临时打开新开关并使用实际 service_role，版本不匹配、v0、非根、过期、不存在商品均拒绝（5项true），事务回滚，不持久修改开关或限频，不模拟 Telegram 客户端签名或代替本人实机。2026-12-17T23:42:53.785968Z（北京时间12月18日07:42:53）生产最终 root/五页/七开关/统计采集/邀请审计均保留，deep_link_enabled=false，除新增字段外原指纹完全一致，迁移1。
- 浏览器再次加载 https://freegment.com/mini-app 显示正常市场布局及预期「Open @FgmtBot in Telegram to use Freegment.」无身份提示。当前主脚本 /assets/miniApp-Df2qnopx.js；CI Vite 为 miniApp-BVbsl55G.js。不同环境产物名不能据此证明正文一致，未取得生产 JS 正文哈希或独立 Cloudflare 部署 SHA、真实 startapp 设备验收。
- 平台合规与配置：官方 https://core.telegram.org/bots/webapps 确认 Main Mini App/已配置直接链接须将 startapp 携带到已验签 start_param；https://core.telegram.org/bots/api 的 getMe.name/username/id 及 has_main_web_app 可核对实际 Bot 身份及 Main Mini App 是否配置（仍不能证明 URL/短名/合规）。当前没有实际 getMe.has_main_web_app、BotFather Main Mini App URL/短名配置证据，不假设常驻菜单等同配置。官方 https://telegram.org/tos/bot-developers §7.1–7.4 及 https://core.telegram.org/bots/blockchain-guidelines 明确 TON/TON Connect 与外部非 TON 资产推广及链接限制；同分支 src/pages/PremiumPage.tsx 仍含 USDT ETH/TRX/TON 选项，本批只读预览无自行跳转，但现有外围官网链接及跨链支付/钱包目录仍须实际合规审查，不能以只读候选、关闭资金开关或换域名声称全站合规。未核验真实生效配置，未启用正式直接入口。
- 下一步：根管理员仅检查 @FgmtBot Main Mini App 是否已配置、现有 URL/短名（禁止展示 Token），用 getMe 脱敏结果辅助；保持 deep_link_enabled=false，正常从 Bot 打开旧 Mini App 核对商城、分类、语言、账户和非根隔离。只有平台配置、合规及真实合格挂牌都得到证据并经批准，才在根专属受控范围启用新字段，执行实际已验签直达、正确版本、过期/旧版本拒绝、八语言/RTL、返回商城、非根拒绝六项，不发布公开链接或交易。当前无正数版本挂牌，正向实机及六项正式结项待验；不以 CI/回滚探针替代，不能直接进入下一正式批次。P3.7/R4/R5 全部保留，真实付款、成交、交付及自动退款继续关闭。


### BotFather Main Mini App 配置实机证据（2026-12-18 07:46 北京时间）
- 根管理员提供 BotFather /mybots 截图：明确显示 Freegment.com @FgmtBot 的 Mini App 当前 disabled，随后 BotFather 提示输入点击 Open App 时打开的 Mini App URL。由此确认在该截图时尚未启用 Main Mini App；不能将已有客户 Bot 常驻 Web App 菜单当作 Main Mini App 配置，也不能认定后续已经保存 URL。未收到启用成功回执；不要求本人提交 URL 或启用公开入口，继续保持生产 deep_link_enabled=false。
- 已复核 Telegram 官方 Main Mini App 文档 https://core.telegram.org/bots/webapps#launching-the-main-mini-app ：配置后会出现公开个人资料 Launch app 按钮并支持 startapp；官方 https://core.telegram.org/bots/blockchain-guidelines 对指向非 TON 资产使用/推广平台的链接仍有限制。需先完成已归档官网跨链入口、钱包与链接合规审查及真实正数版本挂牌条件，才申请受控启用；不以另外域名或隐藏支付选项代替合规。此记录仅补证据，不更改 BotFather、数据库、Edge、VPS、Secrets、P3.7/R4/R5 或真实资金交易关闭策略。正常从旧 Bot 菜单使用 Mini App 的回归仍需本人确认，精准链接六项实机未结项。


### Main Mini App 放行合规集中复核（2026-12-18；待业务取舍）
- ec8a9989adadf63bfccbba195b5e40f3e871f026 与 feature/v4-unified HEAD 相同；BotFather 本人截图确认 Main Mini App disabled，未保存 URL。Telegram 官方 https://telegram.org/tos/bot-developers §7.1–7.4、https://core.telegram.org/bots/blockchain-guidelines、https://core.telegram.org/bots/webapps 确认 TON/TON Connect、不得推广非 TON 资产或引导至此类外部平台、关联频道及公开 Main Mini App 入口；仅隐藏 Premium 并不充分，不能以跳转中间页、换域名、隐藏菜单或关闭支付按钮作为规避。
- 源码集中核对：src/mini-app/wallet-view.tsx 使用固定 @tonconnect/sdk 5.1.2 与 @tonconnect/ui-react 6.1.2 的未分叉 SDK、内存独立 transport、显式 TON Proof，不调用发送交易；本地图标目录 public/mini-app-wallets-v2.json 共37项，含多链钱包，现有 CI 验证仅修改 image。Telegram 允许通过 TON Connect 连接多链钱包，不允许无功能依据限制钱包选择；不要简单删除品牌/造白名单或宣传非 TON 功能。manifest URL 当前为 https://freegment.com，需纳入后续实际合规核查，不能仅以 SDK/图标通过 CI 宣称平台合规。
- Mini App 无 Premium 购买菜单，但 src/mini-app/main.tsx、account-view.tsx、wallet-view.tsx、experience.tsx 有官网身份、资产、店铺、广告、收益、钱包、商品/订单、分享等链接；客户 Bot freegment-customer-poll.mjs、freegment-smart-menu.mjs、freegment-smart-market.mjs 与 affiliated compact broadcast / nft-auction-broadcast、freegment-ops-bots.mjs 同样有官网链接。src/App.tsx 注册 /premium；src/pages/PremiumPage.tsx 仍列 ETH/TON/TRX、默认 ETH，create-v4-premium-stablecoin-order 同时识别三网络并核验多项 release/acceptance 及路线门禁。因此不只是 Main Mini App 内是否显示 Premium；保留官网跨链业务时必须真正消除 Telegram/关联宣传引流并作平台合规审查（会暂时影响既有官网跳转功能），或者在用户明确授权下全站对外新业务 TON-only，保留原程序与历史账证/异常处理，不启用资金。
- 生产只读查询：2026-12-17T23:50:00.795529Z（北京时间12月18日07:50:00），已核验固定价 NFT 1、v0 1、正数合格挂牌 0，root 模式、deep_link_enabled=false、统计采集开启。三条 USDT ETH/TON/TRX 路由均 enabled=false、observer_ready=false；现有历史账单 ETH 1/TON 3/TRX 1，未过期账单0（不等同于无待处理结算/异常）。无交易探针、无改动账单、订单或路由，不伪造挂牌。
- 用户提出仅 Main Mini App 内不出现 Premium 是否可正式放行。已说明官方限制涵盖引流和关联宣传，不能认定仅隐藏足够；询问在保留官网跨链业务时是否同意实际隔离外部跳转（影响既验收官网身份/资产/店铺/收益转接及商品分享），或者全站新业务 TON-only 暂停非 TON 新单和宣传、保留历史。未在用户明确决定之前替其删除、关闭或更改现有已验收业务，也不配置 Main Mini App、生成公开链接或放行。保留 P3.7/R4/R5、原资金门禁及第九批统计；下一步按用户决定只实施实际必要的合规候选，未完成精准链接六项实机，不另立阶段。

### 2026-12-18：TON-only 新业务实际暂停候选（待 CI、增量与生产证据）
- 用户明确选择方案一：网站 Premium 仅提供 GRAM（TON 原生资产）/USDT-TON，Mini App 不接入 Premium。非 TON 旧订单及跨链核验、历史审计代码保留，不在前端宣传或分配新 ETH/TRX 付款单。
- 官网支付选择仅两个明确按钮，旧非 TON payment/network 链接不再预选；V4 Edge 新账单端拒绝非 USDT-TON（含受控许可路径）。审查发现另有旧 create-usdt-premium-order 直写 premium_orders，故实际硬关闭该入口，保留旧实现；旧 create-premium-order 已退役。
- 数据库增量阻止新非 TON stablecoin invoice、非 TON 路由启用及未绑定历史账单的直接非 TON premium_order；旧账单、已存在订单及确切绑定的历史核验订单保留原路径。只允许受控且原校验通过的历史凭证处理，不新增资金授权、不修改真实订单。CI 使用一次性 PostgreSQL 夹具核验历史保留、旧路径拒绝、TON 候选通过及关闭策略保持。
- Main Mini App 维持未配置、deep_link_enabled=false、root-only 候选，不能将 TON-only 代码提交认作 Telegram 官方批准或公开放行；还需生产前端、Edge、数据库、外部广告/链接实际核验、真实正数挂牌版本及 BotFather 配置。不得伪造挂牌、不自动激活活动、不启用真实资金。P3.7/R4/R5 保持原分支成果。

### 2026-12-18：TON-only 新业务 CI 与生产增量验收归档（精准链接未放行）
- 8651162470471c7d54edaaecca572804d9811937 的全部适用 push Actions：Frontend Build 50188628028 / job 154779862073、NFT auction isolated candidate 50188628174 / jobs 154779861834、154779931601、154779931731 均 completed/success（2/2 workflows、4/4 jobs）。前者含既有 Premium 历史 fast-payment 回归、新 SQL 真实隔离 PostgreSQL 拒绝/历史保留测试、Deno check 和生产构建。改动8文件，非强制快进，保留原分支并行成果；Contracts 未命中本提交路径触发，未冒称执行。
- 生产数据库迁移 20261218072111 / v4_premium_ton_only_new_business（GitHub SQL blob f4ec40dd3a80d74192361e870371ae6c5d3af750）成功；两个 BEFORE trigger 均启用 O，非 TON 路由启用约束 convalidated=true。ETH/TON/TRX 路由 enabled=false、observer_ready=false，历史账单1/3/1（未过期均0），数量与部署前相同；原 ETH 历史快速核验策略 enabled=true 保持原状，未启用任何新增业务/新资金许可，不关闭历史核验。生产未创建、支付、改写任何订单；没有用假订单测试。安全 Advisor 返回17项既有/其他发现，未出现新增 TON-only guard 命名发现；不等于项目无安全问题。
- 旧 create-usdt-premium-order v92→93 ACTIVE，原 verify_jwt=false 保持，实际入口固定退役，不再进入旧 TRC20 逻辑；create-v4-premium-stablecoin-order v51→52 ACTIVE，原 verify_jwt=true 保持，新建/旧路由请求只接受 USDT-TON，保留原独立新单门禁。两函数实际下载文件总计5个逐一与 8651162 内容完全一致；共享依赖升级至该候选归档版本仅在新建账单部署包内，未改支付观察器、历史核验、退款函数或 Secrets。未对生产执行带已登录身份的下单 API 探针；隔离 CI 验证数据库实际拒绝，生产以函数源代码读回、约束及触发器状态验证，不将源代码读回冒称真实资金验收。
- 通过真实浏览器打开 https://freegment.com/premium，付款方式只有 GRAM TON、USDT TON 两个未预选按钮，历史订单链接保留；旧 ?payment=USDT&network=ETH 与 TRX 均实际显示同一两项且未预选，赠送按钮未启用，未输入收款人、连接钱包或提交支付。页面出现「实时 GRAM 报价暂不可用，稳定币价格不受影响」，未修复或假称报价成功；后续资金开放前另核验原报价路径。本次确认页面行为，不声称已获取 Cloudflare 生产正文哈希。已审核广告4条目标域名仅 freegment.com、ton-marketplace-cvj.pages.dev、telegram.org，明确非 TON network 参数0，标题/URL 常见跨链关键词初筛0；仅当前广告快照，不等于自动审核可保证未来站外内容合规。
- 生产 Mini App：root 模式、五页、七功能及统计采集均保留正常，deep_link_enabled=false。按真实 customer_watch_fixed、版本、互斥拍卖与公开市场金额匹配查询：已核验固定价 NFT 1、版本0 1、正数合格0。不可更改真实挂牌、伪造版本或创建测试交易满足实机。Main Mini App BotFather 最新本人实机截图仍为 disabled，未保存 URL、未发布正式启动链接。TON-only 改造解除已发现的新业务跨链问题；仍不代表 Telegram 官方审核批准，遵循 https://telegram.org/tos/bot-developers §7.4 及 §6.2（数字商品支付要求）、https://core.telegram.org/bots/blockchain-guidelines，Mini App 保持浏览/只读及身份功能，不引导绕过平台支付规则，外部链接及关联宣传持续真实合规核验。需核验真实合格挂牌、平台配置及根专属条件后才受控配置/验证 Main Mini App。
- 真实付款、成交、交付、自动退款原门禁未改变；未放行正式商品直达入口。P3.7/R4/R5 并行成果全部保留。精准商品链接六项实机验收仍待真实资格与设备证据，未宣布结项，不新增 V4 阶段。

### 2026-12-18：管理员 NFT 上传 CORS 与图片依赖修复生产部署（实机待验收）
- 本人截图：用户名与 Telegram 公开礼物 ScaredCat-2920 均报 Failed to send a request to the Edge Function；旧生产 admin-resolve-nft v104、telegram-nft-index-sync v101 实际源代码仅允许 ton-marketplace-cvj.pages.dev，正式 freegment.com 被旧 Origin 判断拒绝。原单/批上传均要求 image_url；生产 products.image_url 可空，无图片必填约束。
- d575066656f9a6933db7a9111fdbeb7a93f044e1 修正两个函数的明确 Origin 白名单（正式域名及既有 Pages，拒绝其他 Origin），用户名、+888 号改用无图片资料核验，保留礼物图片下载/保存、原根权限与钱包确认、链上地址/所有者/索引、官方 Collection 白名单、原 SKU 挂牌准入；同时修正用户资产页 Fragment 品牌文案。首次 Frontend Build 的八语种精确词条缺项导致失败，c6fd6cd20f3ca3d2852127933fd4aa9f12d926ed 补齐八语种；最新全部适用 Actions Frontend Build 50253439490、NFT auction isolated candidate 50253439637 均 completed/success（2/2，4/4 jobs）；专项本地4/4、CI Edge Deno check、前端构建及并行回归通过。
- 生产实际部署并重新下载核对：admin-resolve-nft v104→105 ACTIVE，verify_jwt=true 保留，SHA256 08c8b7bad16f7310d1194ecd94bcbb387990256c4bb91157140ebc55dabb45ce；telegram-nft-index-sync v101→102 ACTIVE，原 verify_jwt=false 保留，SHA256 aa55695108a7646461d3142346e5461b59f9ef8f7c8c7ffd3727fdd4a9548401，原内部 cron 凭证及 legacyRootAccess 不变。两个入口和共享 CORS/准入、根权限实现均与 c6fd6cd 逐一内容相等。没有变更生产数据库、Secrets、任何商品/订单/交易门禁。
- 正式 /admin/products 浏览器入口实际返回未签名管理员授权提示，HTML 引用 /assets/main-wzr6nSxj.js；不能仅凭资源名确定生产前端构建 SHA 或签名后的真实上传页面。执行环境直接 HTTPS OPTIONS 超时，尚未取得生产请求实测。公开 Telegram ScaredCat-2920 礼物页可读取；不证明其所有权、图片存储或根管理员接口已实测。需本人 Ctrl+F5，核对新版按钮「核验 NFT 资料（礼物含图片）」，只读取真实用户名、号码（如有）与礼物资料，礼物仅预览不擅自登记；有明确商品销售授权且归属真实、挂牌资格安全门禁满足后才进行人工交付挂牌。若仍失败收集脱敏错误与函数日志，勿跳过图片/根权限/所有权校验。
- 本次生产只读真实资格复核：已核验固定价 NFT=1，旧 v0=1，正数版本合格=0，root 模式、deep_link_enabled=false、public_share=true。Main Mini App 保持未配置/精准链接未公开放行，未替本人签名或伪造挂牌，实际资金付款、成交、交付、自动退款保持关闭；P3.7、R4、R5 原并行成果不变。


### 2026-12-18：管理员 NFT 实时主网核验 CI 与生产部署（待本人实机）
- 用户截图确认新版前端「TON 主网实时核验」和「更新商城索引（可选，与上传无关）」已出现，但显示 NFT_INDEX_SOURCES_FAILED: TONAPI_HTTP_401; TONCenter HTTP 500。生产 telegram-nft-index-sync v102 源码确实生成此错误，前端两个按钮调用不同函数；不能将旧索引同步错误当作实时核验失败或证明该标识不存在。部署前 admin-resolve-nft v105 仍含 IDENTIFIER_INDEX_REQUIRED，未切换至新代码。
- 5376fb90b2304a785b0e5e6a597b7b316773232e 全部适用 push Actions Frontend Build 50258444269、NFT auction isolated candidate 50258443919 均 completed/success（2/2、4/4 jobs）。覆盖专项 11 项、Edge Deno check、生产构建与并行 NFT 拍卖数据库/模拟器回归。保留原分支，未修改其他并行模块。
- 生产仅替换 admin-resolve-nft v105→106 ACTIVE，verify_jwt=true 保留，SHA256 83816662cbaeea492f3244a1426802fcfa1f9b4dd56f0635498066ff16518803；实际重新下载 entrypoint、admin-live-collectible、admin-nft-upload-policy、admin-wallet-business、deno.json 五文件均与 5376fb9 对应 GitHub 内容逐一完全一致。旧 IDENTIFIER_INDEX_REQUIRED 已从生产 entrypoint 移除。优先使用官方 Collection 只读 get_nft_address_by_index 与 get_nft_data，RPC 故障备用 TON Center 公开精确 NFT 查询，拒绝链上资料冲突；不查询商城 telegram_nft_items 作为上传前置依赖。保留根钱包确认、官方集合、地址、所有者、索引以及礼物公开页图片原规则。
- 本次未更改 telegram-nft-index-sync v102、后台同步任务、Secrets、数据库结构、商品/订单、资金门禁或 BotFather 配置；索引上游 401/500 独立故障仍未修复，不宣称索引同步正常。未代根管理员发送签名请求或伪造/发布商品，未得到真实用户名、+888 号、礼物生产核验结果。指导本人刷新后仅点蓝色「核验 NFT 资料（礼物含图片）」、不点黄色同步按钮，先只读核验；收到真实结果后继续检查正数挂牌资格及 SMART-ACCESS 六项。P3.7/R4/R5 保留，真实付款、成交、交付及自动退款继续关闭，精准链接不公开放行。
