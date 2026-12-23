# V4 consolidated development — collaboration guidance

## 永久开发原则 · 先核查再复用（2026-12-23）

每项开发先只读核对 main、当前候选分支、任务基线、计划及现有组件，记录对照版本。按「已有功能、需要复用、实际缺失、需要新增」归类。开发新功能前必须逐项回答：

1. 原有系统是否已经具备这个功能或者已制定相应计划？
2. 如果具备，为什么不能直接复用？
3. 如果确实不能复用，有什么可以验证的证据？

可复用时直接复用，只补有证据的缺口。回答不清楚就不得重建。未经业主确认，展示兼容问题不得扩大为新系统开发、业务放行条件或额外交易限制。既有能力、展示调整、新增接入及实际执行授权必须分别记录。


### W08 商城展示与验收边界

- 以业主确认的 R8 双端详情作为统一母版。适配前先核对正式路由与离线预览的组件调用和数据来源，分开记录排版、接入、权限及真实业务验收。没有可信来源时不补造身份、确权、统计、交易历史、参考价或挂牌截止时间。
- 公开频道、群组和 Bot 仅用实际用户名标识，不展示卖家可编辑的名称、头像、简介。保留解析、审核资料及原有交易限制。
- 礼物沿用已有商品图、同件可信海报与 GiftDetailMedia。新增真实素材接入独立 HOLD，不影响既有交易规则。隔离测试礼物、模拟账号与订单不得进入正式目录、素材、构建入口或真实验收。禁止用其他礼物或 Premium 动画替代缺失素材。
- 菜单归属不授予权限。后续账户、店铺和推广功能优先核查稳定账户归属与官网、Bot、小程序的共用数据，身份恢复和绑定规则须另行确认。

At the start of every task or resumed conversation, read [docs/operations/DEVELOPMENT_STATUS.md](docs/operations/DEVELOPMENT_STATUS.md), [docs/operations/DEVELOPMENT_HANDOFF.md](docs/operations/DEVELOPMENT_HANDOFF.md), and the corresponding GitHub Issue with its latest comments. Re-read live candidate/PR/CI refs; never use a prior chat as the sole development record. The current branch is an integration candidate, not a production release. The existing S01–S10 and security gates remain authoritative alongside user-confirmed requirements.

- Identify the assigned role A (integration/backend), B (customer frontend/Mini App), or C (admin/Bots). Owner decision 2026-12-22: only A is active; B/C are reserved, not separate active GitHub identities. Ordinary isolated candidate PRs use A's explicitly labeled substantive developer self-review, exact HEAD, full 19/19 mandatory CI, no material issue/conflict/unresolved discussion, current base and explicit owner final approval, followed by candidate CI. Never represent self-review as independent approval; independently required security/signing reviews and all actual GitHub/execution gates remain unchanged. Ask the owner if a role or task is unclear.
- Claim one W task via the Issue; document role, base SHA, intended files and dependency status. A coordinates overlaps; check latest comments before modifying files. A comment is not an atomic lock. Report conflicts rather than overwrite another role's changes. B and C may perform read-only W08/W09 audit; implementation requires the relevant dependencies and frozen interfaces recorded in their Issues.
- Work on a short-lived per-task branch and submit a PR to `feature/v4-consolidated`. Do not directly modify `main`, force-push, delete old branches, auto-merge historical PRs, or open a new permanent development line. Do not modify a shared interface or migration without coordination with A.
- Preserve existing accepted functionality and historical evidence. Record exact SHA, scope, test commands/results, known gaps and rollback in the task Issue/PR. Do not represent an unrun test as a pass or merge/CI as a production release. A maintains the stable task index; Issues record live progress.
- Never reveal or commit secrets, real signing credentials, or personal data; no unapproved live transactions, production deployment, wallet changes, or feature-flag activation. Do not replay historical one-time workflows to obtain a green check. Complete independently required security audits and signer controls with genuinely independent subjects, not three sessions of the same account.

If a dependency is unmet or the user-approved product rule is unclear, pause the dependent coding task and report the blocker in the Issue. User-approved changes must be explicit and reflected in applicable acceptance criteria.

## Permanent cross-conversation handoff (all roles)

- The repository and its Issues, PRs, Actions and rules are the shared development record. The handoff file is a dated checkpoint and navigation index, not a replacement for the authoritative live task Issues. Reconcile newer events before claiming work; do not infer progress from a stale checkout or a previous chat.
- Before ending any task, record the seven required fields in the task Issue (or #7 for repository-wide work) and return them to the owner: work completed; actual development state; branch, full commit SHA, PR and CI; remaining work/blockers; next task and acceptance criteria; authorization boundaries; copy-ready takeover prompt. Maintain relevant plan, decision, environment and evidence files through the same reviewed task PR when they change. Mark off pending tasks, failure and uncertainty explicitly. Update milestone/merge/acceptance/decision events in the Issue, including exact post-merge SHA/checks; never claim merged until read back.
- A maintains the rolling shared handoff via a candidate-targeted PR; B/C update their own task Issues and scoped evidence documents. No extra permanent branches, bypass, or redundant copies of the roadmap. GitHub records remain canonical between documentation PRs.
- Every authorization is scoped to the specific action, target, environment, time/conditions and attempt; record its sanitized decision, expiry/consumption and evidence link. Historical successful actions, test passes or a new chat do not transfer an execution permit. Pause and obtain fresh approval before any unapproved mutation, resource creation, real credentials/session action, deployment, funds, or cleanup. Do not commit private evidence, raw receipts or credentials. Follow the handoff file's verification and fail-closed rules.

## Owner interface review (permanent, effective 2026-12-22)

- Each frontend page group requires an owner-accessible interactive desktop and mobile preview before visual acceptance. Reuse the existing application and prior approved contracts. Use synthetic data, no production connection, real checkout, wallet request, signing or delivery. Hosting or deployment requires separate owner approval after confirming safety and no added fees.
- Invite owner review of layout, palette, artwork, typography, interaction and mobile behavior. Maintain [the design log](docs/operations/STOREFRONT_DESIGN_REVIEW.md) by page, device and revision. Record explicit decisions, requested changes and optional improvements separately. Respond to feedback with a revised preview for confirmation. No inference of final approval from CI, a PR merge, silence or a local draft note.
- Include preview version, feedback state and owner confirmation evidence in frontend handoffs. Keep independent backend and compatibility work moving while feedback is pending. Never expose requesters' private comments or credentials in fixtures.

## Freegment 商城界面基线 · 2026-12-22 业主纠正 · 所有角色适用

1. 原商城源码是界面基线。保留首页、导航、分类、列表、搜索、排序、配色、字体、布局、移动端框架和响应式断点。V1 及其资产详情修订均为未确认的历史参考，禁止转为正式页面、设计规范或默认入口。
2. 用户名、+888 号码、礼物、频道、群组、Bot 的商品详情共用原 OffchainMarketPage 展示框架。保持原路由和既有交互，禁止复制近似样式单独维护。
3. 官方和普通商品进入同一分类、列表、卡片、详情和付款确认。无来源专区、来源标记或额外确认。权限、上传、收款、手续费和交付的差异在后台处理。
4. 用户名及号码以原文字展示。频道、群组不强制头像。收藏礼物按对应编号使用官方动画。业主允许素材暂缺时保留原卡位和文字，禁止装饰图、会员礼物或不匹配动画替代。
5. 不因 W08 删除或替换既有模块、导航和业务交互。保留四类入口。入口顺序、未上链资产筛选和首页按下方最新确认执行。
6. 只在原页面框架内接入 W08 可信目录、详情、价格、订单和付款接口。保持既有消费者订单、历史快照及既有交易规则。
7. 预览直接构建现有真实前端源码和组件，仅替换模拟数据与外部服务边界。禁止平行视觉原型、真实购买、签名、支付、发货及生产连接。
8. 每组改动均先交付桌面、手机可交互预览。未经业主明确确认不得改变原视觉设计。CI、合并及视觉批准分别记录，部署另批。
9. 任何角色在领取前读取上述要求和界面记录，PR、W08 Issue 及七项交接记录源码基线、真实复用组件、设备验收、意见与未完成项。保留已验证业务成果。

## W08 商品列表筛选 · 2026-12-22 业主补充 · 所有角色适用

1. 仅修改原列表筛选区。官方和普通客户商品共用列表、搜索、状态、排序和筛选组件。六类详情继续共用 OffchainMarketPage。两张参考图决定控件样式，以下顺序优先于图中示例与历史菜单。
2. 默认首项按用户名、匿名号码、收藏礼物、未上链资产分别为 Hot Usernames、Hot Numbers、Hot Gifts、Hot Assets。其后固定 On auction、Sold、For sale。只按可信状态展示，无记录则为空。
3. 默认显示 Sort by（排序），无手动选中项。菜单依次为 Price high to low、Price low to high、Recently listed、Ending soon。后者仅纳入真实有效且未结束的限时商品，不推断拍卖。手动价格使用同一快照。重新选择对应热门时清除手动排序，恢复系统顺序。独立 Recommended 选项取消。
4. 仅 +888 从左至右为号码、状态、排序。Include 4 默认允许所有号码，Exclude 4 排除号码本身含 4 的商品。与搜索、状态、排序组合，并保留原系列和资产子类筛选。
5. 复用[历史智能推流要求](docs/operations/V4_TELEGRAM_ASSET_EXPERIENCE_BACKLOG_2026-12-12.md#L331-L371)。缺失规则或实现先报告核对结果。不得自行评分、套用建议权重、以时间或价格冒充推荐、将分页局部排序冒充全局结果。模拟顺序须标明，真实推流须核验可信来源。
6. 保留原字体和多语言机制。深色圆角按钮，桌面基准高度 36px、圆角 8px、间隔 12px、下拉间隔 6px，展开蓝底、选中蓝勾。小屏按序换行，长翻译不得遮挡。桌面和手机均交业主确认后定稿。

## W08 首页和导航 · 2026-12-22 业主最新确认 · 所有角色

1. 在原 Layout 居中排列首页、Telegram Premium、广告，保留语言与连接控件。原页脚热门拍卖位置改为首页，品牌语移至版权左侧。新访问及上下首页均回到未上链资产、热门资产、无手动排序及空搜索。详情返回保留原列表条件。
2. 业务板块按未上链资产、收藏用户名、收藏号码、收藏礼物排列。各自默认热门，保留既有直达分类入口。左侧类型并列为热门资产（全部）、群组/频道（两者合集）、Bot。撤掉全部类型下拉。右侧商品状态独立保留，排序只列上文四项，号码专属筛选不变。
3. 各来源统一过滤。未开放交易的 Bot 在列表和详情显示“暂未开放交易”，禁止购买。只有可信订单已进入对应交付阶段才可显示“待交付确认”。不得根据种类、所有权、挂牌或预览模拟推定交付状态。
4. 视觉、接入和发布分开验收。离线预览使用原组件与模拟快照，保持推荐顺序，禁止新建算法、改权重或把未接入的真实推流标成完成。

## W08 手机列表和账户菜单 · 2026-12-22 业主最新确认 · 各角色适用

1. 电脑端保持原 Freegment 布局。商品列表工具栏只移除“我的订单”和“刷新”，保留“我的用户名”、自动更新及异常重试。连接钱包后从个人账户菜单进入原订单页。不得删订单功能或放松买家及钱包校验。
2. 手机顶栏左侧保留 Freegment 标志，右侧三横线。四类商品沿用既定顺序和热门默认，横向排列、当前项蓝色下划线。长语言局部可滑动，列表按屏宽紧凑显示名称、价格、状态，不让整页或商品表左右溢出。
3. 账户面板从右侧滑入，背景变暗，支持关闭键、遮罩和 Escape。复用 TON、Telegram、个人资产、订单及原账户功能。仅按各自真实状态展示，钱包桥连接不能代替验证。预览的模拟状态不得传给认证、交易或广告服务。
4. 保留原有单一 MobileAdBanner、底部占位、可见性、隐藏、调度及计费规则。预览仅使用离线非计费样本。仅参考本轮截图的布局与交互，禁止引入其他品牌或无关功能。保留统一列表、原六类详情、搜索、排序、推流、多语言与现有业务规则。
5. 每版交付桌面和手机交互预览，核对广告、菜单、商品列表和详情，未经业主批准不得定稿。接入真实环境和合并须分别审批。

## W08 手机顶栏和账户菜单 · 2026-12-23 业主要求 · 优先于旧版菜单

1. 在原手机布局中等比缩小 Freegment 标志，首页、Telegram Premium、广告按顺序单行居中，长翻译在标志与右侧三横线之间适配。保留四个分类和蓝色下划线。抽屉不重复这三个链接。
2. 右侧抽屉保留关闭按钮、暗色遮罩、点击背景关闭与语言切换。平台组使用原关于、条款、隐私政策路由。未登录时平台在上，说明文字和等宽的 Connect TON、Connect Telegram 依次纵排，停靠底部安全区，不展示私人入口。
3. 复用原账户及验证逻辑。钱包验证后才显示钱包菜单及资产、订单等入口。Telegram 身份有效时从原 Telegram 菜单进入我的用户名、个人资料和退出。两种状态互不替代。模拟选择器仅存在于离线评审工具栏。
4. 每次改动按未登录、仅钱包、仅 Telegram、双连接检查，保留桌面、广告、统一商品、推流、筛选、排序和原六类详情。视觉待业主确认，不由预览触发真实业务。

## W08 双端导航、分类与时间 · 2026-12-23 业主最新要求，覆盖旧文案和抽屉语言位置

1. 语言按钮复用筛选菜单。线条地球、EN / CN / ZH-TW / RU / JA / FR / ES / AR 和下拉箭头，展开全称、蓝色高亮与选中勾。桌面保留位置，手机放在三横线左侧，抽屉不重复。顶栏仅将 Telegram Premium 缩写为 Premium，保留原业务文案和路由。
2. 桌面英文第四项 Collectible Gifts。手机依次 Off-chain Assets、Usernames、Numbers、Gifts。八种语言完整单行，保留蓝色下划线，不裁切、不用横向滚动代替适配。不得变更分类标识、搜索、推荐、筛选、路由或统一详情。
3. 只对同一可信目录快照中可售或有效拍卖商品的有效公开结束时间显示倒计时。状态下方小号灰字，手机仍与价格组合。缺失时居中且无空行。不得从授权、报价、订单、其他商品或固定天数推断期限，不伪造拍卖。无固定期限的官方商品保持无计时。
4. 预览使用隔离的客户商品计时样本，检查双端八语言、菜单交互、长短屏、倒计时和无计时对照。业主确认前不定稿，不以模拟数据证明真实后端已接通。保留广告、账户、业务与原授权边界。

## W08 商品列表、计价显示和礼物 · 2026-12-23 业主要求，覆盖旧版展示约定

1. 手机未上链资产、用户名、号码只省略常规挂牌、确权和出售文案。价格下方有有效商品截止时间才显示小号灰色倒计时，否则价格垂直居中。保留已售、已预订、暂停交易、拍卖等影响购买的状态，不改变确权、交易检查或 Bot 限制。
2. 桌面同类列表统一列宽，名称靠左，价格、状态和表头分别居中。保留行高、分隔线、箭头与原视觉。
3. 官方和客户商品的列表、卡片、详情及付款确认仅向买家展示 GRAM。保持后台资产定价模式与 USDT 锚定金额、实时有效报价、汇率失效处理及结算规则不变，不在浏览器伪造汇率。
4. 手机收藏礼物搜索框右侧放 Collections 下拉，保留系列搜索、选择和数量。等宽等高三列，编号左下、有效计时右下，底栏显示 GRAM 标志、金额和状态。仅使用对应系列和编号的官方素材，缺失时保留卡位和文字。点击沿用统一详情。保留广告、导航、账户、八语言、分类、推流和筛选排序。
5. 双端离线预览由业主确认后再定稿。不得用模拟商品或时间代替真实交易和数据验收。

## W08 手机四分类等宽导航 · 2026-12-23，覆盖旧版宽度和滑动规则

- 仅手机四分类。未上链资产、用户名、号码、礼物各占栏宽的 25%，整格可点击，文字水平垂直居中。四格等高、同字号同字重，蓝色选中线等长且在格内居中。
- 八语言均需完整单行显示，长名称在必要时使用准确短名，按最宽标签统一调整字号，不换行、不截字、不重叠、不横向滚动。保留原分类语义与交互。桌面、其他页面区域及业务不变，预览需经业主确认。

## W08 商城语言菜单与首访偏好 · 2026-12-23，覆盖旧版排列

- 桌面与手机共享固定顺序 English (EN)、Русский (RU)、简体中文 (CN)、繁體中文 (ZH-TW)、العربية (AR)、Español (ES)、Français (FR)、日本語 (JA)。选中项不置顶，保留地球图标、箭头、高亮、勾和阿拉伯语 RTL。
- 有效的手动选择优先。首次访问按浏览器偏好顺序选择首个支持的语言，无匹配用英语。简繁中文优先区分 Hans 和 Hant，无显式文字标记时 TW、HK、MO 用繁体，其余中文用简体。仅主动选择时写入本机偏好。离线预览使用独立存储，不改变商城、管理端或 Mini App 的其他设置。

## W08 收藏用户名详情母版 · 2026-12-23，待业主双端确认

- 只在原 OffchainMarketPage 共用的 OffchainMarketFrame 内预览用户名。官方与客户共用布局和付款确认，不加来源标识、商品图、第二套详情路由。号码、礼物、群组、频道、Bot 待确认后再按资料和资格适配。
- 返回须恢复分类、筛选、排序、搜索、滚动。标题用 username.t.me、相邻绿色出售或拍卖标签或红色已售标签，保留订阅。桌面居中等宽双栏同高，左价右资料，下方左主操作右计时。手机保留原页头、四等分导航、账户、广告，依次为价格、资料、有效倒计时、全宽主操作。八语含 RTL。
- 只在详情价格区允许独立可信美元参考 ~$x.xx，汇率缺失或过期即隐藏。历史仅凭成交时记录。列表、确认、实付及结算仍仅 GRAM，不显示 USDT，不改锚定或锁价规则。拍卖三列共用现行步长和最低价计算。已售仅用成交快照、所有者和时间，不许购买、出价、议价或计时。
- 计时只依据有效结束时间，天时分秒固定数字宽度。到期先撤销操作资格，真实接入时重新读后端，不能推断已售。资料、验证、Web3、联系及推广资格须有事实依据。所有权与出价历史用三列表格、完整时间、缩略账户和显示更多。转移无价格，外部、退款、测试或转移都不得算平台成交。
- 辅助入口按资格居中，蓝色握手、对话、分享线条图标及文字，隐藏无效分隔。固定价免费匿名议价与自愿付费 NFT 咨询分开。未上链仅付款核验后免费解锁。咨询与成交奖励、推广邀请奖励分账。复用原有订阅通知、推广及费率规则。严禁以模拟成功代替真实权限、交易或验收。详见 [W08 母版核对](docs/operations/STOREFRONT_DESIGN_REVIEW.md)。

### W08 用户名评审与复用约束 · 2026-12-23 R2

- 以业主本轮双端参考图及文字要求为依据。拍卖数字使用挂牌条款和现行算法，图片里的 5% 和整枚数字仅为示意。桌面剩余时间在右栏上下两行居中，手机横排放在按钮前。无期限不占位。离开列表时先停止记录滚动，再让详情回到顶部。
- 主操作只看有效商品、资格及截止状态。已售的联系和推广分别读取真实资格，不因已售一概开启或禁止。模拟结果不提供真实交易凭证。关注、议价、咨询和推广沿用原有模块，不能依据预览重定收费、奖励、时限或身份要求。
- 每次复核双端出售、拍卖、已售，八语含 RTL、四种连接状态、无期限、拒绝议价、缺汇率、未验证、到期、空历史、双历史及部分入口。先记录明确反馈，再由业主决定母版是否可用于其余板块。未确认不影响其他已批准隔离工作。

### W08 用户名 R3 · 2026-12-23

业主已确认 R2 整体排版。本轮八项细节见[双端设计记录](docs/operations/STOREFRONT_DESIGN_REVIEW.md)，R3 最终效果待业主明确确认。仅用户名资料中的 Telegram 名称及网址改为蓝色纯文本，覆盖此前的点击约定；所有者和历史钱包地址继续可点击。返回、辅助操作与文本复用原链接蓝，精确指针悬停仅加下划线。纯白镂空 GRAM 只用于购买按钮。拍卖说明使用实际条款和既有帮助入口。不得按示意图固定比例、延时、退款期限或成交时间。未确认不推广到其他板块。

### W08 用户名 R4 与商城公共导航 · 2026-12-23

保留已确认布局。英文购买主操作用 Buy for。文字链接按实际指针显示手型和悬停下划线，移出即消失，保留键盘焦点，触摸无残留。验收需使用浏览器实际指针和连续缩放，覆盖八语、四种账户状态及 320–1920px。共用顶栏空间不足时提前切入现有紧凑导航和账户抽屉，语言入口在菜单外，内容断点独立。拍卖说明限已核实目标，外链只允许用户主动打开，严禁自动请求、钱包或交易调用。倒计时由可信结束时间驱动，仅变动数字向上滚动，支持减少动态。按[设计记录](docs/operations/STOREFRONT_DESIGN_REVIEW.md)验收，R4 最终视觉待业主确认，#89 HOLD。

### W08 用户名 R5 · 2026-12-23

依照[设计记录](docs/operations/STOREFRONT_DESIGN_REVIEW.md)仅修改倒计时及配色。Ends in 和完整时间同排居中，英文天数正确使用单复数，时分秒双位细分隔。沿用 R4 的滚动和输入交互。购买及出价主按钮默认 #248BDA、悬停 #1F7CC2。详情链接、图标及两个不可点击资料字段共享 #53C8FF。不得扩散至其他按钮或公共布局。双端最终效果待业主确认，#89 HOLD。

### W08 用户名 R6 · 2026-12-23

业主实测倒计时参数覆盖 R4/R5 旧时长。沿用[设计记录](docs/operations/STOREFRONT_DESIGN_REVIEW.md)的布局及颜色。每位独立，双行上移 50%，700ms ease-in-out 一次 forwards。每格最小宽 21px、高 28px，间距 1px，行高 24px。以有效截止时间差为准，恢复时禁止追播，尊重减少动态。双端按实际浏览器时间轴验收。R6 待业主确认，#89 HOLD。

### W08 全站商品倒计时 R7（含 R7.1 实测补充）· 2026-12-23

1. 按[设计记录](docs/operations/STOREFRONT_DESIGN_REVIEW.md)统一商品计时。收藏号码、用户名、未上链资产在双端保留灰色小字，整天起显示天和小时，整小时起显示小时和分钟，整分钟起仅分钟，其余正值仅秒。相邻单位为零仍显示，最多两项。八语适配，英文单位正确变形并以 left 收尾，中文以“剩余”开头。窄屏 11px，宽屏沿用 12px。单行显示，超长隐藏并以省略号收尾，无滚轮或底框。
2. 业主已按实际 HTML 确认礼物 tiny-text，只取最大有效单位，不加 left，无滚轮。真实编号固定在图片左下角，公开倒计时固定在右下角，无有效期限则省略时间。两者共用[实测角标样式](docs/operations/STOREFRONT_DESIGN_REVIEW.md)，窄卡字号 7px、行高 9px，随卡片宽度适配。详情沿用 R6 的 Ends in、天数同框和独立滚轮。仅变位执行 700ms ease-in-out 一次 forwards，双行上移 50%，尊重减少动态。
3. 三种模式复用 MarketCountdown 及共享时钟。用有效公开结束时间和当前时间差向下取整，最低为零。前台约每秒采样，界面只更新变化值。切页、恢复、增量加载、收到新期限按绝对时间重算，禁止逐商品开定时器、累计递减、补播或按秒请求后端。
4. 缺少有效公开期限不显示。到期停止失效操作，按原服务核验状态，不能推断售出、结算或交付。自动续期按原配置独立判断。不得从订单、授权或汇率推断期限，不移植第三方脚本、依赖、接口或交易逻辑。隔离预览不构成生产验收。

### W08 收藏号码与用户名共享详情 R8 · 2026-12-23

1. 业主确认 +888 采用[用户名母版的新排版](docs/operations/STOREFRONT_DESIGN_REVIEW.md)。以下手机标题、订阅、历史顺序与双按钮要求优先于旧版。复用 W08AssetDetail、OffchainMarketFrame、CollectibleDetail、CheckoutConfirm 及 MarketCounter。官方与客户同布局，不另建号码路由体系、计时器或交易流程。礼物和未上链详情待双端效果确认后再排期。
2. 标题与资料保留完整 +888 号码及前导零。号码资料用名称、号码、SIM 用途说明、细分隔线及所有权替换用户名专属字段。号码、用户名和网址均为 #53C8FF 纯文本。真实核验通过才显示已验证，禁止以挂牌状态代替证明。模拟核验仅限隔离样本。
3. 桌面保持等宽等高面板、标题右侧订阅及右栏倒计时。手机 Back 居左，标题与状态合并居中，依次为价格、资料、有效时钟、交易、辅助行、唯一居中订阅及历史。隐藏无资格或空内容并收起间距。保留导航、广告、交互色、八语和 RTL，滚轮遵守 R6/R7.1。
4. 链上 NFT 拍卖按有效一口价和交易资格显示等高并排出价与购买，扣除间距约 40% 和 60%，长金额完整保留。无一口价则出价占满可用宽度。普通出价遵守现有最低价且严格低于一口价，拍卖购买只按后端金额，禁止走固定价付款。拍卖不开放固定价议价。当前仅离线核价，真实交易保持关闭。
5. 仅展示适用且可核验的记录。出售仅所有权，拍卖先出价后所有权，已售先所有权后可选出价。共用三列表格、UTC 日期时间、地址中间省略和独立展开。转移不填金额，禁止把外部、测试、退款、模拟样本等计为本站成交。
