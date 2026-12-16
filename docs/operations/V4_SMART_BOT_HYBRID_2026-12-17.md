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
