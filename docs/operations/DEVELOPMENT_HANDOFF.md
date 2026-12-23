# TON Marketplace — 永久跨对话开发接管

## 2026-12-23 UTC+8 · W08 R11.2 · 开发 A 源码整合与写入准备

1. **完成内容**　业主已确认双端菜单及此前商城布局。核对 main、候选、R8、#25、#103 和隔离补丁。复用原首页、商品与未上链详情、拍卖预览、钱包与 Telegram 组件，保留已有校验、付款与订单路径。详见[界面记录](STOREFRONT_DESIGN_REVIEW.md)。
2. **实际状态**　已在 R8 隔离副本整合。前端 TypeScript 构建、Vite、W08 类型检查、变更代码 lint 和 W08 单测 39/39 通过。Chromium 离线检查原双端预览与正式组件，四首页、六类详情、拍卖预览、四种账户状态和八语。服务边界使用隔离替身，不代表真机或真实交易验收。
3. **远端基线**　main 为 3bfa64f5dd8f4ffce400fe6188e905b19e67fee5。work/w08-existing-detail-and-order-compat 的 R8 为 7a562a8d22c7bc557ef0297c923619f7e9909839，目标 feature/v4-consolidated 为 4022988b8f116687237df9c0865402b45283f503。[任务 #25](https://github.com/jill0010/ton-marketplace/issues/25) 和 [PR #103](https://github.com/jill0010/ton-marketplace/pull/103) 开放。[19/19](https://github.com/jill0010/ton-marketplace/actions/runs/51197822297) 仅属于 R8。本条记录写于申请前，新提交、CI 与独立审查结果以获准后的实时记录为准。
4. **缺口**　公开目录无完整推流、历史和全量拍卖数据，不推断美元汇率或挂牌期限。新增真实礼物素材独立 HOLD。四个无明确官网目的地的菜单项保持禁用。离线状态、示例价格和权益不得作为正式能力。
5. **下一步及回退**　先等业主批准单次写入。复查仓库、基线、任务与文件，变化即停。仅向原分支非强制快进一个增量提交。回读校验，等新 HEAD 全部强制 CI 及独立审查通过，才另行申请合并。写入前丢弃隔离副本即可。写入后如需回退须另获授权，以独立反向提交保留后续有效修改。
6. **授权边界**　仅隔离整合与准备。未获 GitHub 写入或合并授权。暂缓 My Profile 等新页面。#89 HOLD，不建 R3，不动 main、资金配置、数据库、授权、部署、认证、签名和真实交易。
7. **接管提示**　开发 A 续接 W08 R11.2，先读 AGENTS、台账、交接和设计记录，回读 #25、#103、候选和工作分支。按最新授权和已核验增量执行，历史许可不复用。若仍在 R8 等业主本次许可，若已有新提交先核对差异、CI 和独立审查，不重复写入。

## 2026-12-23 UTC+8 · W08 R8 · 开发 A 收藏号码及用户名共享详情交接

1. 按业主确认方案复用原用户名详情框架、付款确认及统一时钟，新增 +888 资料与说明、共享一口价操作区、历史优先级和手机标题与订阅位置。永久规范及[双端记录](STOREFRONT_DESIGN_REVIEW.md)已同步。
2. Freegment-W08-Collectibles-R8.html 为隔离模拟。Chromium 两资产各八语，320、375、390、767、768、900、1100、1280px，出售、两种拍卖、长一口价、已售共 640 组通过。另测四账户、出价上限、付款禁用、列表返回、订阅隔离、历史及空状态。新增 3 项单测、预览构建、应用与预览类型检查、增量 oxlint、公开文案检查通过。未复测未改动的滚轮参数。
3. work/w08-existing-detail-and-order-compat，父提交 2d0b560eafbdc0684257c54e5ffae64a0cf05018，目标 feature/v4-consolidated 4022988b8f116687237df9c0865402b45283f503。精确 HEAD、最终门禁与技术自审以 [#103](https://github.com/jill0010/ton-marketplace/pull/103) 和 [#25](https://github.com/jill0010/ton-marketplace/issues/25) 最新记录为准。
4. 方案已定，双端效果待业主确认。现有 v4-nft-auctions 仅提供报价预览，真实签名、交易与交付未开放。未用真实设备、账户和服务联调。
5. 待确认号码资料、双按钮、手机标题和订阅、历史顺序后再推进礼物和未上链详情。独立已批准工作照常。回退仅撤本笔增量，恢复 R7.1。
6. #89 HOLD。无合并、部署、主线、数据库、合约、权限、真实认证、资金或交易操作。其他授权与开发计划不变。
7. 接管提示　开发 A 先读 AGENTS、台账、界面记录和交接，核对 #25/#103 最新 HEAD、门禁与业主反馈。R8 限双端离线预览，未确认前不扩展另外两类详情。不重复验收未变内容，保持 #89 HOLD 和七项交接。

## 2026-12-23 UTC+8 · W08 全站商品倒计时 R7.1 · 开发 A 增量交接

1. 业主补充 Fragment 礼物 HTML 和两处 CSS 实测参数，已并入 AGENTS 及[统一倒计时规范](STOREFRONT_DESIGN_REVIEW.md)。礼物 tiny-text 与角标参数、表格单行省略和窄屏字号核实项均关闭。
2. Freegment-W08-Username-R7.1.html 默认显示礼物。双端共用角标，窄卡 7px/9px，窄屏列表 11px。96 组样式检查、预览构建、增量 oxlint、应用类型检查通过。原 R7 逻辑验收沿用。仅离线 Chromium 视口，未做生产联调。
3. 沿用 work/w08-existing-detail-and-order-compat，父提交 1331c1b18b78c63660a9a7508794aac225edbb14，目标 feature/v4-consolidated 4022988b8f116687237df9c0865402b45283f503。完整 HEAD、CI 与技术自审见 [#103](https://github.com/jill0010/ton-marketplace/pull/103) 和 [#25](https://github.com/jill0010/ton-marketplace/issues/25)。
4. 本次采集参数无待核实项。整体界面评审和真实服务接入仍按原计划，参数确认不代替上线授权。
5. 后续沿原计划推进。仅在收到新的具体差异时增量调整。回退可撤本笔变更并使用 R7 文件，保留其他已批准开发。
6. #89 HOLD。无合并、部署、主线、数据库、真实认证、签名、交易、资金或权限操作。共享计时、700ms ease-in-out 滚轮、业务规则与授权边界不变。
7. 接管提示　开发 A 先读 AGENTS、台账、设计和交接，核对 #25/#103 最新 HEAD 与 CI。R7.1 已关闭礼物 HTML/CSS 与首页表格参数核实，不重复开发或验收。按原计划继续，保留 #89 HOLD 和七项交接。

## 2026-12-23 UTC+8 · W08 全站商品倒计时 R7 · 历史记录，礼物核实项已由 R7.1 关闭

1. 完成列表 short-text、礼物暂定 tiny-text、详情 R6 counter 的统一计时、到期检查和模拟临界场景。永久规范及[双端设计记录](STOREFRONT_DESIGN_REVIEW.md)已同步。
2. Freegment-W08-Username-R7.html 待业主对照。W08 32/32、应用及预览类型检查、增量 oxlint、公开文案通过。Chromium 双端计时切换、到期操作、128 组列表与卡片、880 组详情几何、滚轮时间轴和冻结恢复通过。模拟 12 件拍卖同刻到期合并一次复核，延时后按新期限再核验。原目录和结算门禁保留。
3. work/w08-existing-detail-and-order-compat，父提交 ba387b32753bff089c3e9577ae64b5aecbd171cb，目标 feature/v4-consolidated 4022988b8f116687237df9c0865402b45283f503。完整 HEAD、CI 和开发 A 技术自审见 [#103](https://github.com/jill0010/ton-marketplace/pull/103) 及 [#25](https://github.com/jill0010/ton-marketplace/issues/25)。
4. 礼物实际 HTML、CSS 和最终模式待核实。仅离线服务快照、模拟接口和 Chromium 视口验收，未接通真实 W08 目录时钟或进行生产联调。
5. 请业主检查双端切换、零值、滚动、到期和礼物角标。回退仅撤 R7 增量并停用本版文件，保留 R6 和其他已批准隔离工作。
6. #89 HOLD。不合并、不部署、不改 main、生产配置、数据库或业务规则。无真实认证、签名、交易、资金、交付或权限操作。
7. 接管提示　开发 A 先读 AGENTS、台账、交接、设计记录及 #25/#103 最新评论，核对 HEAD 和 CI。按业主 R7 双端反馈和礼物实测资料继续倒计时评审。待确认前不推广其他详情排版。#89 HOLD，七项交接和原授权边界不变。

## 2026-12-23 UTC+8 · W08 用户名 R6 · 开发 A

1. 按业主 DevTools 实测参数更新用户名倒计时，覆盖旧 240ms，详见[设计记录](STOREFRONT_DESIGN_REVIEW.md)。复用现有时间差和布局，未调整其他视觉或业务功能。
2. Freegment-W08-Username-R6.html 为双端离线预览，最终对照待业主确认。W08 28/28、应用及预览类型检查、增量 oxlint、公开文案通过。浏览器实测 700ms、ease-in-out、单次 forwards 和 48px 双行上移 24px。首秒、连续秒、跨分/时/天、冻结恢复、缩放、减少动态及 880 组几何检查通过。
3. work/w08-existing-detail-and-order-compat，父提交 ffa52db00c1e707e682050282fc8e4e4745a6464，目标 feature/v4-consolidated 4022988b8f116687237df9c0865402b45283f503。完整 HEAD、CI 和技术自审见 [#103](https://github.com/jill0010/ton-marketplace/pull/103) 与 [#25](https://github.com/jill0010/ton-marketplace/issues/25)。
4. 仅验证离线模拟时基和 Chromium 双端视口，未连接生产时间服务或真实交易。其他业务门禁保留。
5. 由业主对照双端滚动节奏和框体，确认前不推广。回退仅撤 R6 增量并停用本版文件，保留 R5 和其他已批准隔离开发。
6. #89 HOLD。不合并、不部署、不改 main、生产配置及数据库。无真实认证、签名、咨询、奖励、交易、资金或权限激活操作。
7. 接管提示　开发 A 先读 AGENTS、台账、交接、设计记录及 #25/#103 最新评论，核对 HEAD 与 CI。按业主 R6 对照意见继续用户名局部评审，未经确认不推广。#89 HOLD，原计划、授权及七项交接制度不变。

## 2026-12-23 UTC+8 · W08 用户名 R5 · 开发 A

1. 依据[业主三项反馈](STOREFRONT_DESIGN_REVIEW.md)调整用户名详情倒计时、购买与出价的默认及悬停色、共享链接和线条图标色。复用 R4 的数字滚动、主按钮和指针交互。
2. Freegment-W08-Username-R5.html 仅离线模拟，最终效果待业主确认。W08 27/27、应用及预览类型检查、增量 oxlint 和公开文案检查通过。Chromium 覆盖八语、倒计时居中/跨位/到期、颜色与悬停、不可点击字段和两端三态。
3. work/w08-existing-detail-and-order-compat，父提交 0e1c1bc626dcfd7edfed079efb2f5db23f0de8f5，目标 feature/v4-consolidated 4022988b8f116687237df9c0865402b45283f503。最新完整 HEAD、门禁及开发 A 技术自审见 [#103](https://github.com/jill0010/ton-marketplace/pull/103) 与 [#25](https://github.com/jill0010/ton-marketplace/issues/25)。
4. 仅核对模拟状态和浏览器渲染，未接入生产时间服务或进行真实交易验收，之前的业务门禁仍适用。
5. 请业主核对双端倒计时和目标颜色。确认前不推广至号码、礼物或未上链资产。回退只撤销 R5 增量并停用本版预览，保留 R4 与其他已批准隔离开发。
6. #89 HOLD。不合并、不部署、不改 main、生产配置及数据库。无真实登录、签名、付款、交易、咨询收费、奖励、资金及权限激活操作。
7. 接管提示　开发 A 先读 AGENTS、台账、交接和设计记录，核对 #25/#103 最新 SHA、CI 和业主意见。以 R5 继续用户名双端评审，未经确认不推广，延续七项交接与已定授权边界。

## 2026-12-23 UTC+8 · W08 用户名 R4 · 开发 A

1. 业主保留既有用户名排版，提出[五项局部要求](STOREFRONT_DESIGN_REVIEW.md)。本轮调整购买英文、鼠标和键盘样式、拍卖引导链接、逐位倒计时及商城公共顶栏。其他板块详情未调整。
2. Freegment-W08-Username-R4.html 离线双端待业主确认。W08 26/26、应用和预览 TypeScript、公开文案及增量检查通过。Chromium 实际悬停、移出和焦点验证通过，三态 72 组、账户 48 组、导航 894 次尺寸检查均通过。验证模拟连接和退出、减弱动态、跨时分、过期、列表恢复及弹窗滚动和路由。
3. work/w08-existing-detail-and-order-compat，父提交 c973e7d5fc7920a8287863a1797757f7c9a1ae70，目标 feature/v4-consolidated 4022988b8f116687237df9c0865402b45283f503。精确 HEAD、门禁及自审见 [#103](https://github.com/jill0010/ton-marketplace/pull/103) 和 [#25](https://github.com/jill0010/ton-marketplace/issues/25)。
4. 四个外部说明地址核对公开页面和跳转目标。My Assets 和 Learn More 按仓库路由离线验收，未验证生产域名。资产页复用原页头和连接引导，持仓为只读示例。无 Bot、钱包或链上业务实测。R2/R3 业务门禁保留。
5. 等待业主检查双端 R4。未确认前不向其他三个板块推广。回退仅撤销 R4 增量、停用本次离线文件，保留 R3 及其他授权开发。
6. #89 HOLD。不合并、部署或改动 main、生产配置和数据库。不涉及真实认证、签名、咨询付费、交易、发奖、资金或授权激活。
7. 接管提示　开发 A 先读 AGENTS、台账、交接、设计记录及 #25/#103 最新评论，核对精确 SHA 和门禁。仅按业主明确反馈继续用户名和共用导航的局部工作。延续七项交接及既有授权边界。

## 2026-12-23 UTC+8 · W08 用户名 R3 · 开发 A

1. 业主已确认 R2 整体排版。本轮依照[八项反馈](STOREFRONT_DESIGN_REVIEW.md)调整同色辅助操作和返回、白色镂空购买图标、八语文案、鼠标悬停、资料纯文本、拍卖帮助和动态成交日期。其他板块不变。
2. Freegment-W08-Username-R3.html 仅离线模拟，桌面和手机三态待业主确认。W08 测试 25/25、应用和预览 TypeScript 及公开文案检查通过。浏览器检查八语含 RTL、三态、四种登录状态、文本点击边界、通知与列表返回。拍卖说明在 320、390、1280px 八语均可滚动、关闭及跳转原帮助页并返回。
3. work/w08-existing-detail-and-order-compat，父提交 92881df91b3f5a45d43217a188d368c6ab15e192，目标 feature/v4-consolidated 4022988b8f116687237df9c0865402b45283f503。精确 HEAD、门禁及开发 A 自审见 [#103](https://github.com/jill0010/ton-marketplace/pull/103) 与 [#25](https://github.com/jill0010/ton-marketplace/issues/25)。
4. Learn More 对应原 /support 帮助页。无真实域名访问、Bot 会话或主网交易验证。合约候选与模拟条款不代表实际竞拍开放。R2 的真实服务缺口仍保留。
5. 由业主复核八项效果，特别是悬停与触摸差异、英文长文和拍卖计算。确认前不适配号码、礼物及未上链资产。回退只撤 R3 增量并停用本版离线文件。
6. #89 保持 HOLD。无合并、部署、真实身份或钱包验证、签名、交易、发奖、资金及数据库操作。main、生产配置及其他已批准的隔离开发不变。
7. 接管提示　开发 A 先读 AGENTS、台账、交接、设计记录及 #25/#103 最新评论，核对精确提交和门禁。按业主对 R3 的双端反馈继续用户名局部调整，未确认不扩展。沿用七项交接和授权边界。

## 2026-12-23 UTC+8 · W08 收藏用户名 R2 · 开发 A

1. 在现有 [用户名母版](STOREFRONT_DESIGN_REVIEW.md) 内交付桌面、手机各三态。调整计时，补充未验证、过期、无历史、双历史、私密底价过滤、另一拍卖步长、已售联系与推广资格演示。修复详情回顶覆盖来源列表位置。
2. 离线模拟，待业主双端反馈。应用及预览 TypeScript、公开文案检查、W08 Node 测试 23/23 通过。Chromium 检查 320、390、1280px × 八语 × 三态，双端模拟购买、出价、议价、咨询、分享、订阅和返回。无真实服务验收。
3. 分支 work/w08-existing-detail-and-order-compat，父提交 f2813d7d42e77269c218905702a85b1b38b589c0，目标 feature/v4-consolidated 4022988b8f116687237df9c0865402b45283f503。精确提交、CI 与自审记录见 [#25](https://github.com/jill0010/ton-marketplace/issues/25) 和 [#103](https://github.com/jill0010/ton-marketplace/pull/103)。
4. 无真实价格源、链上记录或交易证明。未验证生产资格、后端重读、专属价格授权、Bot、推广归因、奖励和提现。保留此前 Auth 竞态记录。
5. 请业主检查 Freegment-W08-Username-R2.html 并按设备和状态给出保留、修改项。确认前不套用其他板块。回退只撤 R2 增量并停用对应预览。
6. #89 继续 HOLD，其他授权边界原样保留。无合并、部署、数据库操作、真实认证、签名、交易、收费、发奖或资金操作，不改 main、生产配置及历史账本。
7. 接管提示　开发 A 先读 AGENTS、台账、交接及设计记录，核对 #25 与 #103 最新 SHA、CI 和业主意见。仅跟进用户名双端评审，不阻塞其他已批准的隔离开发。

## 2026-12-23 UTC+8 · W08 用户名详情母版 · 开发 A

1. **完成范围**　OffchainMarketFrame + W08AssetDetail 仅接收同商品同版本用户名视图，复用分类、列表返回及付款确认，其他五类资产未套用。
2. **证据**　Freegment-W08-Username.html 双端三状态，320px 八语含 RTL，支持报价、账户、期限和参考价切换。拍卖用 nextAuctionBid。新增定向测试和原浏览器断言，规则证据见 [设计核对](STOREFRONT_DESIGN_REVIEW.md)。
3. **分支**　work/w08-existing-detail-and-order-compat 父提交 59a3a26e692d000f74f8eec172a0b51204c512c3，目标 feature/v4-consolidated 4022988b8f116687237df9c0865402b45283f503。最新 SHA、19 项门禁与自审见 [#103](https://github.com/jill0010/ton-marketplace/pull/103) 和 [#25](https://github.com/jill0010/ton-marketplace/issues/25)。
4. **缺口**　全部样本和弹窗均隔离，真实美元、历史、到期重读、智能议价及专属价、联系、推广、订阅尚未完成真实接入验收。保留原 Auth 退出竞态证据。
5. **验收与回退**　先收业主六种布局意见，批准后才适配其他资产。回退只撤本轮提交，保留上版及 W04/W08 工作。
6. **边界**　#89 HOLD，禁止自行合并、部署、迁移、签名、身份激活、收费、交易、发奖，不动 main、生产、资金和历史账本。
7. **接管**　开发 A 先读 AGENTS、设计核对和 #25/#103 最新记录，按反馈修改用户名。保留其他隔离业务进度与各自审批。

## 2026-12-23 UTC+8 · W08 双端语言顺序与首访匹配

1. 开发 A 复用 MarketFilters 中的 LanguageMenu 和 LanguageProvider，统一顺序 EN、RU、CN、ZH-TW、AR、ES、FR、JA。保留视觉、导航、交易与后台规则。
2. Freegment-W08-LanguageMenu.html 移除离线首访强制中文。首访匹配浏览器语言，无匹配显示英语。主动选择后优先读取原本机偏好。离线预览使用单独键。双端八项逐项验证，阿语 RTL 与中文刷新记忆通过。
3. work/w08-existing-detail-and-order-compat 基于 07bf82b960fe33093a807d70cb62f41a9acb7049，目标 feature/v4-consolidated 的 4022988b8f116687237df9c0865402b45283f503。最新 HEAD 与 CI 见 [#103](https://github.com/jill0010/ton-marketplace/pull/103) 和 [#25](https://github.com/jill0010/ton-marketplace/issues/25)。
4. 本机存储被禁时仅本页有效。未进行真实环境操作。原 Auth 退出竞态证据保留。
5. 业主按[反馈记录](STOREFRONT_DESIGN_REVIEW.md)确认双端顺序和切换。回退仅撤本次语言增量，停用本版预览。
6. 未定稿、合并、部署、迁移、签名、激活或交易。#89 HOLD。main、历史账本、生产和资金配置不变。
7. 接管请使用开发 A 查看 #25、#103 最新记录与精确 HEAD，按业主反馈继续。合并与实际环境操作须另批。

## 2026-12-23 UTC+8 · W08 手机四等分分类栏

1. 开发 A 仅调整原 HomePage 分类标签与 market-mobile.css 手机样式，保留按钮事件、顺序、默认热门、顶部和广告。
2. Freegment-W08-QuarterTabs.html 默认手机模式。浏览器验证八语言窄屏及常规宽度、四区边角点击。390px 中文每格 97.5 × 42px，蓝线 58.5px。768px 与桌面顶栏、分类和表格几何对照上一版一致。
3. work/w08-existing-detail-and-order-compat 基于 24370fb0f5bbdb5487bab142339474f3163b418d，目标 feature/v4-consolidated 的 4022988b8f116687237df9c0865402b45283f503。新 HEAD 和 CI 查 [#103](https://github.com/jill0010/ton-marketplace/pull/103) 与 [#25](https://github.com/jill0010/ton-marketplace/issues/25)。
4. 待业主真机确认。空间不足时英、西首项使用 Off-chain，俄语使用 Офчейн。旧 Auth SDK 退出竞态保留记录。
5. 按[预览记录](STOREFRONT_DESIGN_REVIEW.md)核对可读性和点击。若需回退仅撤此增量并停用本版。
6. 仅隔离开发，无定稿、合并、部署、迁移、权限、签名、交易或生产变更。#89 HOLD，历史迁移与备份边界不变。
7. 接管请核验 #25、#103 最新 SHA 与强制 CI，在业主反馈后只调整本次导航范围。

## 2026-12-23 UTC+8 · W08 买家 GRAM 展示与手机礼物

1. 开发 A 调整原商城三类列表，手机隐藏常规状态、桌面统一列宽。买家列表至付款确认仅展示 GRAM。手机礼物三列，系列搜索、计数和选择移到搜索框右侧下拉。
2. Freegment-W08-GRAM.html 为隔离预览。浏览器检查三类桌面表头与数据、320 / 390 像素卡片、系列过滤、即将结束和恢复热门、#0216 详情与禁用付款确认。仅验证显示。后台定价、实时转换、资格校验及交易流程未改。
3. work/w08-existing-detail-and-order-compat，基于 7c463ae3202711dfc458facafdb8bc9e3ca255dc，目标 feature/v4-consolidated 的 4022988b8f116687237df9c0865402b45283f503。精确新提交与 CI 以 [#103](https://github.com/jill0010/ton-marketplace/pull/103) 及 [#25](https://github.com/jill0010/ton-marketplace/issues/25) 最新回执为准。
4. 四件模拟礼物没有对应官方文件，保留原卡位及文字。真实数据需匹配官方素材和公开商品结束时间。历史 Auth SDK 偶发失败证据保留。
5. 请业主按[评审记录](STOREFRONT_DESIGN_REVIEW.md)核对并反馈。回退只撤本次界面增量及停用本版预览。
6. 尚未定稿或批准合并。#89 HOLD。不触及 main、生产、资金、历史账本、R3、实际部署、权限、签名或订单。
7. 接管请从 #25 与 #103 核验最新 HEAD 和 19 项门禁，在现有源码上按业主反馈调整。不得以素材缺失阻塞 W04/W08 或使用其他礼物代替。

## 2026-12-23 UTC+8 · W08 双端八语言与状态计时

1. 开发 A 在原顶栏复用商品筛选菜单，缩写 Premium，调整桌面礼物及手机四分类，保留广告、账户、推荐、筛选、六类详情与原业务标识。
2. Freegment-W08-Languages.html 支持桌面与手机交互。读取同一 MarketSnapshot 的 now 与 endsAt，倒计时与 Ending soon 共用有效性判断。样本仅在离线预览，未给官方商品添加期限。
3. work/w08-existing-detail-and-order-compat，候选 4022988b8f116687237df9c0865402b45283f503。新 HEAD、CI 与验收证据以 [#25](https://github.com/jill0010/ton-marketplace/issues/25) 和 [#103](https://github.com/jill0010/ton-marketplace/pull/103) 最新记录为准。
4. 待业主真机反馈。真实 W08 目录未全量提供销售结束时间。不得从订单、汇率、授权或其他时间字段推算。旧 Auth SDK 偶发竞态记录保留。
5. 按[评审记录](STOREFRONT_DESIGN_REVIEW.md)检查全语言导航、用户切换及计时对照。回退仅撤本次增量及停用本版预览。
6. 未批准定稿、合并、部署、迁移、权限、签名或资金操作。#89 HOLD，不改 main、生产、历史迁移账本，不建 R3。
7. 接管 A 读取 AGENTS、界面记录、#25、#103 和实时门禁。沿用原 Freegment，按业主反馈继续，界面确认、精确 HEAD 合并、真实环境分别审批。

## 2026-12-23 UTC+8 · W08 手机顶栏与账户四态

1. A 调整原 Layout 手机分支，等比缩小标志，恢复顶部三入口，抽屉加入平台组、语言与底部连接说明。保留原身份组件、钱包及 Telegram 菜单。
2. Freegment-W08-Accounts.html 为本轮离线评审文件。四态模拟与切换仅在预览中可用。浏览器实测四态、独立退出、八语言、关闭和遮罩。未定稿。
3. 分支 work/w08-existing-detail-and-order-compat，候选 4022988b8f116687237df9c0865402b45283f503。精确 HEAD 与新 CI 读回 [#25](https://github.com/jill0010/ton-marketplace/issues/25) 和 [#103](https://github.com/jill0010/ton-marketplace/pull/103)。
4. 待业主设备反馈。模拟不证明真实会话、推流或私人业务可用。历史 Auth SDK 退出竞态未认定已修复。
5. 对照[评审记录](STOREFRONT_DESIGN_REVIEW.md)验收四态、顶栏和底部安全区。桌面、广告、分类及六类详情保持不变。回退仅撤本轮改动并停用本版文件。
6. 无合并、部署、迁移、签名、权限激活或资金授权。#89 HOLD，main、生产和历史迁移账本不动，不新增 R3。
7. 接管 A 先读 AGENTS、界面记录和 #25/#103 最新交接，依业主反馈调整，视觉、合并与真实环境分别审批。

## 2026-12-22 UTC+8 · W08 手机端原商城增量 · 优先于下方旧稿

1. A 按三张参考图调整原 Layout、HomePage 和列表。两端移除列表订单及刷新，复用钱包菜单并接原订单路由。手机蓝下划线分类、右侧账户菜单和紧凑商品表，未改广告组件、调度或六类详情。
2. Freegment-W08-Mobile.html 仅离线模拟。浏览器实测 390px 菜单、订单、广告展开隐藏、分类宽度和详情；桌面订单入口可用。未定稿。
3. 候选 4022988b8f116687237df9c0865402b45283f503，任务分支 work/w08-existing-detail-and-order-compat。精确 SHA 和 CI 按 [#25](https://github.com/jill0010/ton-marketplace/issues/25) 及 [#103](https://github.com/jill0010/ton-marketplace/pull/103) 最新交接核验。
4. 真实推流、版本及会话接入仍待核实，模拟连接不代表真实身份。非订单个人业务页在离线文件保留路由提示。历史 SDK 退出竞态未认定修复。
5. 下一步核对[业主两端反馈](STOREFRONT_DESIGN_REVIEW.md)，保持 W04/W08 目录与历史订单兼容。回退限本轮增量与预览。
6. 不合并、不部署、不迁移、不签名、不激活或操作资金。#89 HOLD，不改 main、生产配置、历史账本，不重做历史验收。
7. 接管 A 读取 AGENTS、#25、#103、交接和界面记录。依据业主意见继续原商城，两端确认、精确 HEAD 合并、真实接入分别审批。

## 2026-12-22 UTC+8 · W08 未上链资产优先 · 本轮优先

1. A 复用 Layout、HomePage、OffchainHomeListings 和共用状态/排序组件。上下首页、四类顺序、三项类型筛选、Bot 禁购文案已调整。
2. Freegment-W08-Home.html 待业主确认。默认排序未勾选，重选热门恢复输入顺序。正式路由未切换，真实业务未开放。
3. 候选 4022988b8f116687237df9c0865402b45283f503，分支 work/w08-existing-detail-and-order-compat。最新 SHA 和 CI 见 [#103](https://github.com/jill0010/ton-marketplace/pull/103) 与 [#25](https://github.com/jill0010/ton-marketplace/issues/25)。
4. 推流未找到可直接调用的既有实现，未自设评分。拍卖、成交、截止时间和 Bot 交付均须真实依据。W04/W08 的真实授权目录、会话及历史订单接入仍待办。
5. 按业主意见复核桌面和手机，检查同页首页重置、详情返回保留、混合来源筛选和禁购。回退只撤该增量及预览文件。
6. 视觉、精确提交合并及实际环境分别审批。#89 HOLD。不改 main、生产、资金或迁移账本，不重做历史验收。
7. 接管 A 读取 AGENTS、[界面记录](STOREFRONT_DESIGN_REVIEW.md)、#25 和 #103，保留原商城框架与 W04/W08 业务成果。

## 2026-12-22 UTC+8 · W08 仅原商城筛选区 · 最新

1. A 在 HomePage 和 OffchainHomeListings 复用同一筛选栏。四类热门、状态、五种排序、号码含 4 选项及组合查询。已补[永久规范](../../AGENTS.md)及[预览反馈](STOREFRONT_DESIGN_REVIEW.md)。
2. Freegment-W08-Filters.html 仅离线模拟，实测桌面搜索叠加筛选、详情返回及 390px 英文换行和切类。原应用未传入模拟快照，未开放业务。
3. 候选 `4022988b8f116687237df9c0865402b45283f503`，分支 `work/w08-existing-detail-and-order-compat`。精确 SHA、门禁、复核记录以 [#103](https://github.com/jill0010/ton-marketplace/pull/103) 和 [#25](https://github.com/jill0010/ton-marketplace/issues/25) 最新记录为准。
4. 历史第十三项有推流方向与建议，现目录按时间或 ID 读取，未找到已接入的推荐服务。真实排序、拍卖、已售与截止事实待核实。不得自行定义算法。
5. 待业主两端反馈。真实接入须检验同一可信快照、跨页顺序、组合搜索和有效时限。回退仅撤本次增量并弃用该模拟文件。
6. 视觉定稿、精确 HEAD 合并和真实环境分别审批。#89 HOLD。无部署、迁移、激活、签名、资金或生产变更，不重复历史验收。
7. 接管 A 查 #25、#103、AGENTS 及界面记录。沿用原 Freegment 和六类共享详情，先处理业主意见并核对既有推流来源。

## 2026-12-22 UTC+8 · W04/W08 原商城源码接入 · 优先于下方 V1 记录

1. A 按业主纠正和 12 月 19 日计划，沿用原 Freegment 组件、导航及视觉。V1 仅历史参考。所有角色阅读 [AGENTS](../../AGENTS.md) 及 [界面记录](STOREFRONT_DESIGN_REVIEW.md)。
2. 原 Layout/HomePage、六类 OffchainMarketPage 共享展示、模拟付款确认和订单可离线预览。保留 #103 只读历史订单、用户名、金额校验成果。增补 W04 下架对 W08 目录可见性、保留库存与历史的事务用例。
3. 候选 `4022988b8f116687237df9c0865402b45283f503`，分支 `work/w08-existing-detail-and-order-compat`。#103 原 HEAD 不再申请合并，最新 SHA、CI 和交接见 [#25](https://github.com/jill0010/ton-marketplace/issues/25)。
4. 未接真实版本源、会话、旧订单全渠道和正式路由，Bot 仅展示。收藏礼物素材待补，原卡位文字保留。桌面与手机视觉待确认。
5. 下一步按业主具体意见复核，不改原样式。隔离推进 W04 授权及挂牌状态到 W08 目录和历史读取，继续核对真实业务接线条件。
6. #89 HOLD。无真实连接、部署、签名、迁移、激活、支付或资金配置修改。不得重复历史验收，不建 R3。回退限撤本 PR，丢弃模拟制品。
7. 接管 A 先查 #23、#25、#103 最新门禁，按原商城源码与业主决定继续。精确 HEAD 合并、视觉定稿及真实环境分别审批。

## 2026-12-22 UTC+8 · W08 商城 V1 交互预览暨只读集成

1. 角色 A，业主要求永久纳入[界面预览与设计确认](STOREFRONT_DESIGN_REVIEW.md)。首次交付首页、六类列表、分类搜索、排序收藏、商品详情、付款确认、我的订单与详情。桌面与窄屏同一交互稿，支持本地反馈与导出。
2. 视觉状态待业主审阅。沿用 #100/#101 公开模型和读取接口，新增独立只读事务适配、模拟路由和单文件构建。服务端依赖在构建时以模拟实现提供，浏览器无真实地址或交易能力。测试使用原 frontend 的隔离 Chrome、Node 和 TypeScript，失败只撤本 PR 代码并丢弃临时制品。
3. 候选 `feature/v4-consolidated` #101 合并 `f70bd65b9f25d0927c0151a91758aa6bcee2b2c3`，[合并后 19/19](https://github.com/jill0010/ton-marketplace/actions/runs/51061819364)。分支 `work/w08-owner-preview-v1`，PR、精确 HEAD、CI 和反馈见 [#25](https://github.com/jill0010/ton-marketplace/issues/25)。
4. 未连接真实数据库、授权版本源、身份和旧订单读取器。预览片段路由保持 /、/catalog、/product/:id 等约定，不改商城线上入口。真实页面切换、会话失效、分页、交易与 Bot 确权未开放。
5. 先请业主按页面、设备审阅，再依据反馈修订预览并复核；并行补可信读取器与旧商城兼容。技术验收不自动代表视觉确认。
6. 不部署、迁移、签名或激活，无新费用。#89 安全 HOLD。[签发责任及本机操作卡](W04_TRUSTED_SIGNER_MINIMUM_PLAN.md) 保持准备状态。
7. 接管提示：角色 A 核对 #25 与 #23 最新记录、候选与批准范围；V1 未定稿，保留业主确认依据，不重复历史验收。

## 2026-12-22 UTC+8 · W08 #25 目录与买家订单只读接口

1. 角色 A 基于已批准 #100 开发。私有 SQL 使用服务端明确放行的商品版本，复核 W04 当前挂牌、授权、确权和库存，排除 Bot、W07 占用和旧库存冲突。买家历史只读 W05/W06/W07 快照，按用户及已验证钱包双条件限定。商品改价、失效不重算历史金额。
2. 仅 DEV，未暴露 HTTP、授予权限或更改启动路由。沿用 #100 组件、客户 Product 和频道字段、W06 行情窗口、W07 路由及既有订单归属判定。服务端 catalog/detail/orders/order 只读，历史订单独立于预览。模拟时明确提供旧商品权威版本及定价条款，旧目录缺锚定信息不得默认为固定价。拍卖、Telegram 专属订单及不支持的旧格式仍走原路径。
3. `feature/v4-consolidated` #100 `20cfc347d6f0c1e634659e06248a433b73df441f` [候选 19/19](https://github.com/jill0010/ton-marketplace/actions/runs/51058291222)。分支 `work/w08-catalog-order-read-compat`，PR、精确 HEAD 与证据见 [#25](https://github.com/jill0010/ton-marketplace/issues/25)。
4. 缺生产级同一快照读取器、公开版本审批数据、真实会话与旧订单映射、分页和路由接入。查询依赖须由可信侧提供，浏览器不得指定发布清单、用户、行情、收款或路由。买家响应禁止共享缓存，身份切换立即丢弃。当前无可执行支付。
5. 测试见 tests/w08，复用隔离浏览器、原 CI 临时 PostgreSQL 及 Node。失败停合并，代码回滚仅撤本 PR，弃临时库，无云端回滚。
6. #89 独立安全 HOLD。已更新[业主操作卡](W04_TRUSTED_SIGNER_MINIMUM_PLAN.md)，未生成密钥或绑定。实际签发、部署、数据库、激活及资金仍需另批。
7. 接管角色 A 核对 #25 最新 PR、候选和授权，先验证可信依赖与旧客户兼容，再讨论实际接入。勿重复历史验收。

## 2026-12-22 UTC+8 · W08 #25 双来源统一展示（隔离）

1. 业主指定角色 A，沿用 [#25 接口差异盘点](https://github.com/jill0010/ton-marketplace/issues/25#issuecomment-7948429230)。共用六类列表、分类、搜索、排序、详情、付款确认与订单预览。复用商城语言、分类文案、排序、号码格式、GRAM 标识及定点价格算法。旧卡片依赖在线行情、旧路由和三种类型，暂不替换。客户定价商品与频道等公开字段归一，官方输入限上游批准公开的字段。销售来源不参与渲染。下架隐藏、不可用禁选，报价失效或版本变化阻止继续确认。
2. 仅测试入口挂载 UnifiedStorefront。传入服务端时钟、公开投影、W06 有效行情窗口和只读模拟预览，商品键与版本以外的金额、地址、预留、网络和期限均由上游提供。官方售价内扣，不叠加客户合约预留。支付恒禁用，无真实请求，订单预览不是历史订单。六类双来源均为合成，尤其 Bot 不构成真实确权或支持声明。
3. 基线 #99 `9d2843f3f4696621b2a50cee934c00e49c26c08f`，[合并后 19/19](https://github.com/jill0010/ton-marketplace/actions/runs/51054719855)。分支 `work/w08-unified-storefront-offline`，最新 PR、HEAD 与 CI 见 [#25](https://github.com/jill0010/ton-marketplace/issues/25)。另已初始化独立 Direct Upload 项目 w04-staging-admin.pages.dev，无 Git、零部署，尚不可登录。[签发保管及接入交接](https://github.com/jill0010/ton-marketplace/issues/23#issuecomment-7950638922)。
4. 尚须在可信侧实现公开目录资格、稳定版本键、真实报价/交易规则和订单查询适配，补齐新旧客户兼容，后续再受控接入现有商城路由。严禁把私表、客户端预览通过或 listed 当作交易许可。#89 独立安全 HOLD。
5. 既有 frontend 隔离 CI 运行 `bash tests/r5-revocation-candidate/run-browser-offline.sh w08`，断言桌面/窄屏同类布局、金额、地址、订单预览和拒绝路径。失败停合并，回退仅撤销本任务差异。无数据库或生产回滚。
6. 仅授权开发与隔离验证。合并另需业主批准精确 HEAD 和强制门禁。旧客户路由、main、历史迁移、生产、权限及资金配置不变。
7. 接管角色 A 先核 #25 实时状态、候选与 CI，再继续可信公开目录与订单读取，勿重复历史验收，勿上传 W04 页面或签发密钥。

## 2026-12-22 UTC+8 · W07 #26 隔离订单与收款核对

角色 A，基线 #98 合并 `d4043771035c8ac870b4fc83220936f678131879`，[push 19/19](https://github.com/jill0010/ton-marketplace/actions/runs/51052074902)。临时分支 `work/w07-official-order-reconciliation`，PR、CI 与授权实时以 [#26](https://github.com/jill0010/ton-marketplace/issues/26) 为准。

- 仅 DEV SQL 与服务器端适配器。按可信目录区分普通、官方及未知/冲突，普通客户路径原样保留。服务端产生不可预测的新 UUID，匹配已验证买家，使用 W04 商品、库存和版本锁及 W05/W06 同事务快照。独立收款地址始终来自受控版本，关联凭证为 W07: 加 UUID，金额为原始 GRAM 总额。每产品暂限一个保留订单，超时或错款不自动释放。后续须独立完成无到账历史核对与释放流程后才能安全重售。
- 两个受信读取器交付同一接收端交易和主链引用，复用 @ton/core 解码 BOC，逐项核对哈希、网络、账户、原生转账、正文、成功与入账。沿用既有 V4 两块深度作合成假设；来源标识不证明真实独立性。未接入实时 provider 或区块包含证明，适配器外层必须独立核实规范链包含性、交易完整性和来源，未核实不得投产。禁止公开调用内部 SQL 或信任客户端提供的 buyer、成功标志、汇率、来源和时间。仅接受保守的普通钱包交易形态，其他形态转复核。
- 以链上时间和订单半开区间判断，按交易哈希幂等。成功只原子写一笔 paid 并锁定 sold；晚付、错款、失败、二次付款、库存变更、凭证冲突及逾期进入私有复核视图；未成熟和数据源异常只返回等待/复核分类，无后台任务或通知。没有真实入账、交付或退款。当前不具备经营开放条件。
- 验证使用 node --experimental-strip-types --test tests/w07/*.test.mjs 与原 CI 一次性 PG python3 tests/w07/postgres-orders.test.py，失败时停止合并、丢弃测试库。未修改历史迁移、W04 部署包、客户路径或资金配置。#89 独立安全 HOLD。
- W04 管理端拟用 w04-staging-admin.pages.dev，查无同名项目、DNS NXDOMAIN，当前 Workers Free，纯静态 Pages 预计无新增托管费，实际分配待另批创建。可信签发仍按 [最简方案](W04_TRUSTED_SIGNER_MINIMUM_PLAN.md) 由业主拟保管加密密钥，独立核验后才能另批绑定。

## 2026-12-22 UTC+8 · W06 #22 仅隔离报价候选

角色 A，基线 #97 已合并 `5ead90a410c416189fc44c2ed3ea5c7d2461bc49`，[合并后 CI](https://github.com/jill0010/ton-marketplace/actions/runs/51049878738) 及 [W05 实时交接](https://github.com/jill0010/ton-marketplace/issues/21)。仅 `work/w06-official-gram-quotes`，PR 与审核实时状态见 [#22](https://github.com/jill0010/ton-marketplace/issues/22)。

- W04 可信在售商品记录进入 priceOfficial / priceOfficialBatch。固定 GRAM 使用原始纳单位，不依赖行情。USDT 微单位不变，复用 V4 quoteAnchorNano 向上取整至 1 纳 GRAM，批量最多 50 件，同一次行情同一时刻，缺失、超时或来源不匹配拒绝。未设全局锁价。单次报价取服务端订单截止、行情过期和最大新鲜度截止的最早值。合成测试时长和来源不构成生产决策。实际来源、最大年龄及单次报价策略待业主批准；现有 cachedV4Rate 可作候选输入，需由可信后端绑定来源，不接受前端指定。
- prepareOfficialQuote 返回待执行的参数化语句。仅 W07 在可信交易中调用。独立 DEV SQL w06-official-quotes.sql 校验 W04 最新版本、状态与授权确权、整数金额、W05 配置版本，报价与收款快照同事务。无新调用授权、路由、真实行情、钱包或部署。历史付款和全额退款基数取已确认的原单 GRAM 总额，不按新行情或净额重算。W07 仍须负责订单和买家绑定、库存锁、真实付款与到账、晚付及幂等核对；W11 负责实际退款。Bot 确权保持 HOLD。W08 仍需接入统一页面。
- 验证使用现有 CI Node 合成测试和一次性 PG W04/W05 夹具。失败时停止并丢弃测试库。未改真实环境、历史迁移、生产资金或 #89。不将 W05/W06 加入 W04 部署包。
- [W04 正式接入顺序](https://github.com/jill0010/ton-marketplace/issues/23#issuecomment-7949273559) 沿用。独立管理来源可拟用 w04-staging-admin.pages.dev（仅建议，未查可用性、未创建、未授权绑定），以实际确认 origin 和 /admin/products 为准。OFF 静态包不可通过修改后端开关开启，ON 须另批目标构建。证明页与管理端分离。可信签发按 [最简方案](W04_TRUSTED_SIGNER_MINIMUM_PLAN.md) 核验公钥和独立指纹，明确独立责任，未绑定前 HOLD。

## 2026-12-22 UTC+8 · W05 #21 收款配置与内扣首个隔离候选

角色 A，基线 #96 合并 `11d06aed8cd9dc115842e5d19a55e83e14d2f272`，[push CI](https://github.com/jill0010/ton-marketplace/actions/runs/51041553099) 19/19。#89 独立安全 HOLD。[W04 断点](https://github.com/jill0010/ton-marketplace/issues/23#issuecomment-7948494603) 与 [W08 接口盘点](https://github.com/jill0010/ton-marketplace/issues/25#issuecomment-7948429230) 已登记。当前分支 `work/w05-official-receipt-fees` ，实时 PR、CI 和授权见 [#21](https://github.com/jill0010/ton-marketplace/issues/21)。本段只描述实现，未预判合并或云端状态。

- 复用 W04 authorize、六类枚举、ton-address / ton-amount。supabase/operations/w05-official-receipts.sql 是独立 DEV SQL，不加入 W04 安装包。无种子、无调用授权、无公共路由、无自动转账。配置以 AAL2 根权限、预期版本和事务锁追加；初始 0 bps，轮换时未给费率则沿用，显式 0 可清零。适配器仅接受规范 basechain 原始地址或通过校验的非 test-only 友好地址。原始地址自身不带网络/钱包类型信息，真实归属、网络、钱包独立性及非托管合约身份须在真实配置前另核验。
- 费率精度暂取 1 bp，0–500 bps。售价为正整数纳 GRAM，手续费取整数商，余数留在净额。100 GRAM × 3% 时买家付 100，收款钱包收 100，内部费 3、净额 97。旧订单同参读取原快照，重用订单号改金额/版本拒绝，旧配置不可发新单。配置与快照仅用 READ COMMITTED 同事务，订单并发唯一冲突需由 W07 读取核对，不自动重付。当前仅内部查询构造器和私有数据库能力，W06 提供可信 GRAM 报价，W07 负责从官方商品、授权、库存与当前版本生成订单，在同一事务绑定 UUID 和快照，并核实到账。不能将参数直接交给浏览器，不能凭此开放 Bot 或付款。
- 验证复用现有 frontend / database-rls 工作流。node --experimental-strip-types --test tests/w05/*.test.mjs 与一次性合成 W04 库 python3 tests/w05/postgres-receipts.test.py。隔离失败时停止，丢弃测试库；不执行线上回退或历史迁移。
- Staging 最少配合仍为确认专用管理 HTTPS 来源、可信签发保管及独立执行/审核责任，公钥独立指纹核对，专属身份本人完成 MFA 和非资金钱包证明，指定合法测试资产和窗口。按 [既定顺序](W04_PUBLISHED_REVISION_READINESS.md#L15-L41) 另批身份与证明、原 10 ACL 下激活后验、四份前向增量、限定 LOGIN/TLS 与关闭部署、受限管理验收。无需提前配置收款钱包。

**唯一 GitHub 仓库：** `jill0010/ton-marketplace` · **唯一候选线：** `feature/v4-consolidated`。本文件是跨对话滚动断点与操作入口，不是第二套总计划、实时数据库或执行许可证。适用于任何 ChatGPT 对话、模型、账号及人工贡献者，不依赖对话历史。最后快照：2026-12-22（UTC+8）；实时事实需重读 GitHub。

**2026-12-22 W04 当前断点（真实 GitHub 核验）**：[#92](https://github.com/jill0010/ton-marketplace/pull/92) exact `9756bed0b2c17c0443997194b37fb04194046613` [PR CI 50975316396](https://github.com/jill0010/ton-marketplace/actions/runs/50975316396) 19/19，经业主精确许可合并；候选 `b9f003c38cc185e7fa1b9040f8244a66b38c0266` [push 51017155038](https://github.com/jill0010/ton-marketplace/actions/runs/51017155038) attempt1 19/19，main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5` 不变。现有后台离线候选已有列表、单/批草稿保存、编辑、正式挂牌、改价、下架的可信 API 接入。角色 A 领取新的 [#23 生命周期持久化切片](https://github.com/jill0010/ton-marketplace/issues/23#issuecomment-7944559488)，新增 forward SQL `supabase/operations/w04-official-published-lifecycle.sql` + 定向 disposable PG 回归，不修改历史操作 SQL 或迁移账本。独立 reviewer 按当前版本新授权（新 review refs，无固定天数），现有 proof role 复用原 scope，独立新 proof；root 仅 CAS 追加版本；保留原商品 ID、价格快照、授权/库存占用及已付款订单。续期不自动复牌；复牌要求另一个未使用的有效新授权及最新证明；原资产撤销/售出不允许 root 复活。新授权过期未消费可由 reviewer 显式撤销再批准，持久化前置失败则整事务回滚。HTTP 真实 provider 接入与管理后台 renew/relist 按钮尚未接入；本机无 PostgreSQL server/client，新增 Python 回归只能在 existing PR disposable PG CI 执行，不能称已通过；以 #23 最新精确 HEAD/CI 为准。未实际安装/激活/调用后端、未开放商品/资金。#89 独立安全 HOLD，无其组件；Bot 仍 HOLD，签发器可信公钥缺失、钱包证明不得部署或签名，其他审批边界不变。回退：未合并可关闭 PR；已合并仅受审候选 revert，真实安装前不执行 SQL；实际安装后的恢复/前像需单独审核授权，不删历史。

**2026-12-22 W04 最新候选断点：** [#93](https://github.com/jill0010/ton-marketplace/pull/93) exact `4cf0abcd5c091a3ada7dbe351ec981f9f64f072d` PR 51018791837 19/19 + PG 新7组，业主授权后 MERGED/actual `e006c100136802c8a3fa5f901be3f76741c103d4` [push 51020256666](https://github.com/jill0010/ton-marketplace/actions/runs/51020256666) 19/19 first attempt；main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5` 不变、#89 独立 HOLD。角色 A [#23 领取](https://github.com/jill0010/ton-marketplace/issues/23#issuecomment-7945071874) 开发 lifecycle API/UI：原 native root/CAS preflight → 既有 proof pool exact active/pending scope/provider → 最终独立原生授权/CAS/严格 ACK；独立 reviewer repo 用新授权 refs，root 不签发；新 proof-only router 只在从未应用新授权时允许原 grant 改价确权，不回落失效新 grant。现后台 renew/relist 按钮与状态/未知 COMMIT HOLD，原价格 ID/库存/旧单保留。定向本机 Node 52/52、TS strict PASS，PG 新路由只能由现有 disposable CI 验证。参阅 [最小 Staging 方案](W04_PUBLISHED_REVISION_READINESS.md)：原激活 exact 10 EXECUTE 先保持原许可、3 NOLOGIN 后验；再另批四个 forward SQL 原子增量（源 hash/最终 20 EXECUTE whitelist）、LOGIN/TLS、关闭态部署与限定五类非资金业务验收，每步独立授权。真实 Staging、签发器可信 pin、钱包 HTTPS/签名、身份激活、部署及真实验收仍 HOLD，Bot/公开交易/资金不开放；#89 不引入，不建 R3，不复跑历史验收。新 PR 实际 HEAD/CI 以 #23 实时评论为准，不能以快照代替。


**2026-12-22 W04 后续断点：** [#95](https://github.com/jill0010/ton-marketplace/pull/95) 已按业主 exact HEAD 合并，actual `b8d8e5ba5fcedb2b6ff19d6ab3b9fb0737083067` [push CI 51034550760](https://github.com/jill0010/ton-marketplace/actions/runs/51034550760) 19/19，PG17 增量四项专属 PASS；#89 仍独立 HOLD。业主确认正常客户与官方商品共用商城分类、搜索、排序、列表、详情、付款确认，不差异布局；官方后台权限/上传、独立钱包GRAM直收（固定 GRAM/实时USDT锚定）、费率、交付分离，普通客户原路径及旧单保护。角色 A 领取 [#23](https://github.com/jill0010/ton-marketplace/issues/23#issuecomment-7947651294) 最小 Staging 专用 /admin/products 构建（临时验收入口，最终接回现后台）：复用原 W04 UI/显式 native Auth/MFA/API，OFF仅HOLD，排除普通商城/Mini App/旧共享 auth/生产配置；本机合成构建四组及TS PASS，浏览器CI以新PR实际日志为准（本机实际二进制缺失）。[接入与统一集成验收合同](W04_PUBLISHED_REVISION_READINESS.md) · [业主拟任 signer 保管/独立核验方案](W04_TRUSTED_SIGNER_MINIMUM_PLAN.md)。无真实签发/迁移/权限/部署/交易，旧SQL/账本/资金/main不改；真实签发者/实际独立职责、正式Staging origin及真实操作均另批；本轮不阻塞普通业务、不重复历史实际验收。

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

**2026-12-22 W04 独立业务路线与管理接口续接（最新）。** Owner 批准单角色 A 普通隔离候选技术自审制度，B/C 未启用；真实独立安全审查仍保留：[决策 #7](https://github.com/jill0010/ton-marketplace/issues/7#issuecomment-7936926273)。#90 exact `3e7740135872cd82f46a551be7e2fcf2301f264e` PR [50865022588](https://github.com/jill0010/ton-marketplace/actions/runs/50865022588) attempt2 19/19（历史 frontend 失败及单次 retry 保留）→ merged `5be50c6e9ec0e9e89c338f71c0adb655ee27d9b4` [push 50971792860](https://github.com/jill0010/ton-marketplace/actions/runs/50971792860) 19/19；#91 同步新基线，无冲突、原4文件blob不变，owner明批新HEAD `8a79df75e8f73c7af6edcf6ef9315871414b12ac` [50972748543](https://github.com/jill0010/ton-marketplace/actions/runs/50972748543) 19/19 → merged `697edb53ee7d6026ccbb114eb25c82b63737e83b` [push 50973531496](https://github.com/jill0010/ton-marketplace/actions/runs/50973531496) 19/19。累计变化12业务/测试/交接文件，无#89 security code或commit，#89仍OPEN独立审核HOLD；main不变。A 领取 [W04 管理API桥接](https://github.com/jill0010/ton-marketplace/issues/23#issuecomment-7937341417)，复用原 private list/price/delist SQL + native repo/handler，读取已发布 draft 用当前 catalogue version，保留严格 ACK、CAS、同价 HTTP拒绝、未知提交暂停；现原生Auth后台增加草稿保存、列表、编辑、挂牌、改价、下架。**本次后续开发候选尚非实际部署**；本机定向Node 26/26（受影响旧16+管理10，含4新增）与局部TS PASS；新PR/CI/审批以实时#23。续期/复牌需独立授权历史、最新新授权的proof、current projection和库存CAS，Bot真实确权、签发器/#89、安全/实际权限/SQL部署/后端登录/业务及资金仍HOLD；不改历史SQL/生产/main、不建R3、不重做真实历史验收。

**2026-12-22 W04 独立 HTTPS proof hosting plan（最新，非部署）。** #87 exact HEAD `159a5bd33036cb4614b76719e639ee0af181e8f5` [PR CI 50848627062](https://github.com/jill0010/ton-marketplace/actions/runs/50848627062) 19/19 后经 owner 精确授权 MERGED，候选 `a54fdc7d299b83d4b1580c8a593ecbfff1071df5`，[push 50849637582](https://github.com/jill0010/ton-marketplace/actions/runs/50849637582) 19/19，main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5` 不变。owner 选择独立 Cloudflare Pages Direct Upload + 现有电脑 Tonkeeper 浏览器扩展（官方 registry jsBridgeKey tonkeeper；实际安装发布者/版本/真实 ton_proof 尚未核验）。[原 readiness 计划](W04_OFFICIAL_PRODUCT_CLOSED_INSTALL_READINESS.md#2026-12-22-w04-proof-capture-hosting-plan拟定未创建或部署) / [#23 真实领取和完整方案](https://github.com/jill0010/ton-marketplace/issues/23#issuecomment-7919694941)；本后续仅 docs PR，实际 hosting/project/placeholder/build/部署均 NOT RUN/HOLD。先审批独立项目/如必需惰性初始页、确认 canonical origin（排除原商城及所有 preview/alias）；再审核 signer/target public-only config、单 transport、精确制品 digest；另批独立静态上传并独立 HTTPS/manifest/hash/CSP/请求后验。公开静态页需有效签名挑战才允许 capture，不是私有后台；已有商城自动 PR preview 不是 proof host。无实际真实登录/MFA/钱包签名/权限写入，原限定实际激活许可 UNSIGNED_HOLD、30分钟维护窗尚未启动、未消费；保留 #86 exact SQL/私有 verifier/单次独立真实后验，backend LOGIN/TLS/部署/商品/资金另批。不建R3、不重做历史验收。最新实际 PR/CI 和新批准以 #23 实时记录为准。

**2026-12-21 W04 最小激活包（最新）。** #85 MERGED `740335ebba316afc3f7e88067a96a2c0bb05d639`，[push 50833305648](https://github.com/jill0010/ton-marketplace/actions/runs/50833305648) 19/19，[#23 真实只读预审](https://github.com/jill0010/ton-marketplace/issues/23#issuecomment-7917285755) 3 caller/10 EXECUTE/6 event exact、0 root config/member/invite/backend。owner 批准离线 W04-Official-Upload-Activation-Pack；原 verifier crypto 步骤和 P3 formal/live session/recent native TOTP/proved_wallet/target-bound root+W04 authorize 复用、一次性 intent/真 proof，单 PG17 审查事务生成唯一根成员＋3 NOLOGIN/backend 封闭直接 SET path，审计 identity sequence 事务性推进，拒绝重复、无持久 proof、无 public grant；失败全 rollback，已提交后的精确撤授权保留历史。私有依赖锁 audit 0、真实合成 TON 签名/目标门禁 4/4、PG17.12 新聚焦 8/8，旧两安装 review hash 不变。不声称实际签发/接通/激活；目标 proof 获取、原生登录、私有当前恢复前像/新独立许可、backend LOGIN/TLS、部署、5类上传均待批。详见 [原 readiness 激活包](W04_OFFICIAL_PRODUCT_CLOSED_INSTALL_READINESS.md#最新断点w04-official-upload-activation-pack2026-12-21离线未签发)；新 PR 精确 HEAD/CI/审批以实时 #23。main/生产资金/历史账本未变，未连 Staging，不重做 P3/P4/R2/W04、不建R3。

**2026-12-21 W04 实际最小闭合 PASS / 上传激活准备（最新）。** #84 merged `3573b6f61b09c5f38f2ab16e459e914e47aa0c7f`，[push 50809510796](https://github.com/jill0010/ton-marketplace/actions/runs/50809510796) 19/19，main 不变。owner 本机 22:54:17 UTC+8 单次真实 Staging 安装与独立只读后验 PASS，13表/26索引/5 guards/3 NOLOGIN/28函数/2 epoch，旧目录/业务/账本/原加密档保护、ACK，许可证已消费，证据 [#23](https://github.com/jill0010/ton-marketplace/issues/23#issuecomment-7916295428)。不重复恢复或历史验收。owner 批准 W04-Official-Upload-Activation-Readiness，发现历史固定 UID 后台阻塞目标新身份；仅 W04 flag true 的同一路径复用 panel/MFA、独立原生 session + 目标/origin/safe key 门禁，data-free check_access 复用原 P3 root 谓词，AAL2 独立服务端验证；旧 UID/旧业务不改、原安装 SQL 不改。新3组聚焦门禁及 TS PASS，实际新 PR/CI/合并以 #23 实时记录为准。最小激活/真实接入、三个专用 LOGIN、根成员/私有钱包控制证明、独立 reviewer、collection、provider、配置/部署及五类上传方案见 [原 W04 readiness](W04_OFFICIAL_PRODUCT_CLOSED_INSTALL_READINESS.md#最新断点w04-official-upload-activation-readiness2026-12-21)，实际权限/部署/数据/资金均另批；Bot/公开交易/checkout HOLD。未连接 Staging，不修改 main、生产资金、历史迁移账本。

**2026-12-21 W04 四依赖最小闭合（最新，下面为历史断点）。** #83 合并 `5a843c79716b1ac9b236c93ed2a94f95b95f00b8`，[候选 CI 50802899207](https://github.com/jill0010/ton-marketplace/actions/runs/50802899207) 19/19 attempt 1。前次只读目标证据：PG17、与 P4 同一绑定安装者/事件触发器、既有 products/P3/native 依赖满足，另四依赖表全部缺失；私有 namespace 状态未冻结。所有者批准 `W04-Minimal-Dependency-Closure` 离线，角色 A 在 [#23](https://github.com/jill0010/ton-marketplace/issues/23) 领取 `work/w04-minimal-dependency-closure`。复用七个固定源结构片段及原四 W04 SQL，生成显式依赖闭合 review（始终 ROLLBACK，SHA-256 `b248db976e03956f20a84e5bc136cef2190305b9f0cadd7a7dba08c35115f29c`），四新依赖 RLS/owner-only/全空，旧默认包不变。复用 PG17.12 fixture 合成 managed 权限隔离 9/9，默认 CI 加六组，不重做历史本机回归/P3/P4。不启用旧交易接口、collection seed、Bot/上传权限。R1/R2 和口令可用、无其他主动变更，但原恢复期限届满、没有现成 post-P4 恢复材料；下一步仅准备已验收 R2+必要 post-R2 增量的本机加密补充与隔离复现，真实捕获/恢复证据接受/安装/激活需独立批准，不建完整 R3。详见 [最小闭合与差量方案](W04_OFFICIAL_PRODUCT_CLOSED_INSTALL_READINESS.md#0-最新断点w04-minimal-dependency-closure2026-12-21)。精确新 PR CI/合并待 #23 最新记录；无 Staging 新连接、实际安装或资金操作，main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5`、历史迁移账本不变。

**2026-12-21 W04 最小闭合安装准备（最新）。** [#82](https://github.com/jill0010/ton-marketplace/pull/82) 所有者批准精确 HEAD `7685a492592b0ebcab0730f12c3dc70b5d8adaad`，[PR CI 50798079289](https://github.com/jill0010/ton-marketplace/actions/runs/50798079289) 19/19、clean，实际合并 `c543e4bb6b10c91e1a94bedfc2aad0460b00ac3b`；[push 50799632044](https://github.com/jill0010/ton-marketplace/actions/runs/50799632044) attempt1 17/19（既有 Auth SDK logout-race 意外 controller refresh 及汇总失败），所有者单独批准失败项一次重跑，attempt2 19/19，许可已消费。角色 A 在 [#23](https://github.com/jill0010/ton-marketplace/issues/23) 领取 `work/w04-minimal-closed-install-readiness`，复用 4 个 W04 已审 SQL、原闭合事务和 PostgreSQL 隔离 fixture，生成固定 hash、始终 ROLLBACK 的审查包＋最小前置/后验；新增聚焦 PG17.12 4/4（整体回滚、额外 ACL 失败回滚、合成提交独立后验、重装拒绝），现实 managed target 尚未查。五类真实单件/批次上传方案已准备，Bot HOLD；无新草稿、图片、预约、二次挂牌。真实安装有 4 个旧库存表触发器及 epoch 写入副作用，后续仅依独立目标差异/恢复/许可检验，不重做 P3/P4。原恢复期限 20:30 UTC+8 已到，不延长；无实际云端连接、权限激活、商品/资金写入、main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5` 或历史迁移变更。详见 [最小安装与五类验收](W04_OFFICIAL_PRODUCT_CLOSED_INSTALL_READINESS.md)；新 PR 精确 HEAD、CI、审批、真实操作单独许可见 #23，未审未合并。

**2026-12-21 W04 便捷录入与实际接入准备（最新，覆盖下方历史快照）。** [#81](https://github.com/jill0010/ton-marketplace/pull/81) 精确 HEAD `3c5204c2a4ac7c76981686f176e7332c749098d9` 经所有者批准，[PR CI 50793481624](https://github.com/jill0010/ton-marketplace/actions/runs/50793481624) 19/19，clean、规则 active strict，实际合并 `b5f99ba346c9dbe0b78508b36178fa450b786f03`，[push CI 50794841774](https://github.com/jill0010/ton-marketplace/actions/runs/50794841774) attempt1 19/19；main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5` 不变。A 领取 `work/w04-official-product-convenient-input`，与 C #24 协调；复用原单次上传，自动 root 门禁后精确只读 alias→canonical key（用户名/+888/公开频道群组来自已有审查；礼物来自确切已观察标识，缺失仅固定公开页明确 NFT 地址定位），最终 SQL 锁内比对 alias 与现时确权，混批失败整批回滚；无图、草稿、预约、二次发布，Bot HOLD。PG17.12 72 PASS 组，Node 61/61 (完整 W04 测试，包括 41 项运行/录入子集)，真实本机 TLS pg 双受限角色+合成 Auth/Telegram native alias lookup→mismatch zero→valid atomic batch PASS，聚焦 frontend TS、Deno route typecheck PASS；不等于真实环境验收。无新依赖、历史迁移或真实写入/设置/权限/生产资金；下一步精确 PR CI + owner 合并批准，然后仅在新的独立目标许可下做固定 W04 安装和闭合五类实际上传验收；不重做 P3/P4。详见 [集成方案](W04_OFFICIAL_PRODUCT_ADMIN_INTEGRATION_CANDIDATE.md)，[实时 #23](https://github.com/jill0010/ton-marketplace/issues/23)。

**2026-12-21 W04 后台单次上传运行接入（最新）。** 所有者批准 #80 HEAD `9b34cc9ac240a6e40c979dc81ef80213ed8e8781`，PR CI [50788029086](https://github.com/jill0010/ton-marketplace/actions/runs/50788029086) 19/19，合并 `a1d09dad16e5bc2b8bc6cfc05fdc9d65631b3b4a`，候选 [50789360919](https://github.com/jill0010/ton-marketplace/actions/runs/50789360919) 19/19 首次。A 领取 W04-Official-Product-Upload-Runtime，分支 work/w04-official-product-upload-runtime，#23/#24 协调唯一写者。补齐默认关闭的真实 Edge source + pin pg 8.23.1 TLS native pool、分离 upload/proof 登录、先鉴权再自动新鲜确权（现有私有授权、仅未挂牌 scope）后单业务原子事务；后台单按钮组件可用候选前端 build switch（默认原页；新模式无 legacy fallback），仅 canonical NFT/peer ID、定价与描述，五类候选、Bot HOLD。Node 33/33，隔离 PG17 67 组，真实 pg+loopback TLS+合成 Auth/provider 双件成败/重复/读回 PASS；本机聚焦 TS 和 Deno 类型检查 PASS，完整冻结 CI 待新精确 HEAD。实际 Staging 部署、私有凭据/角色及 reviewer grant、真实 provider、公开目录/checkout、支付/权限及资金仍 HOLD，P3/P4 不重验。无云端/生产/main/历史账本写入。方案 [W04](W04_OFFICIAL_PRODUCT_ADMIN_INTEGRATION_CANDIDATE.md)，#23/#24 最新交接为准。

**2026-12-21 W04 上传即原子挂牌纠偏（最新）。** 所有者明确批准仅修正现有 [#80](https://github.com/jill0010/ton-marketplace/pull/80)，不合并/不操作真实环境。#79 已合并 `adcd24dacb4213ae2abf6c5100b135ea900ee03d`，[候选 CI 50781379068](https://github.com/jill0010/ton-marketplace/actions/runs/50781379068) 19/19，main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5` 不变。角色 A 继续原分支 `work/w04-official-product-admin-integration`，取消未合并的人工图片/多图/媒体审核、独立申请、保存草稿、手动预约库存和二次挂牌；一个持久化事务复用 #77–79 可信确权/授权/库存/CAS，任何失败整批回滚；旧分步 SQL 调用权撤销，内部既有存储保留。用户名/+888 文本，群/频道/Bot 无头像，礼物仅核验对应 NFT 官方动画链接。后台契约固定为 upload_products/read_listings；五类合成候选，Bot 独立 HOLD（含 Bot 混合批整体失败）。本地 PG17.12 65 组、Node 27/27 PASS，复用 CI。不实际接通 native TLS pool/route、review/proof provider 或公开目录、资金/员工权限；C 在 #24 按纠偏契约接入，不改 C UI。详见 [集成方案](W04_OFFICIAL_PRODUCT_ADMIN_INTEGRATION_CANDIDATE.md)，精确 PR HEAD、CI、合并等待见 #23 最新交接。P3/P4 不重验，无生产、main、历史迁移或新增资源写入。

**2026-12-21 W04 正式挂牌及后台集成候选（最新）。** [#78](https://github.com/jill0010/ton-marketplace/pull/78) 精确 HEAD `e360f26b091eca686eb3f1c923c69a9ba65af6ad`，[PR CI 50776145826](https://github.com/jill0010/ton-marketplace/actions/runs/50776145826) 19/19、无冲突、scoped review 无重大问题，所有者批准后合并 `84515f10238338bf524dcb077af3386de377ee89`，[候选 CI 50777426089](https://github.com/jill0010/ton-marketplace/actions/runs/50777426089) 19/19，无重跑，main 仍 `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5`。角色 A [#23](https://github.com/jill0010/ton-marketplace/issues/23) 领取 `work/w04-official-product-publication`；保留待批准真实权限，复用 P3/原生 PG CAS/库存保护，加入独立销售授权、短时单次确权尝试、NFT 直接 getter 与 Telegram creator 观察、媒体准入、批量挂牌闭合目录、已挂牌防释放及后台 success 契约。隔离 PG17.12 48 组（新18）、Node 23 项（新8）PASS。五类候选合成验证；Bot 确权 HOLD（Bot Token / getMe 不足）；真实目标原生 driver、reviewer 准入、媒体、公开目录及 W05–W07 资金门禁均未放行。**无真实环境访问、安装、业务授权、真实商品发布、支付、main 或历史迁移改动；不重做 P3/P4。** [候选方案](W04_OFFICIAL_PRODUCT_PUBLICATION_CANDIDATE.md)，新 PR 精确 HEAD/CI/审批状态实时查 #23；不可预称合并。

**2026-12-21 W04 可信后端／商业保存／挂牌库存候选（最新）。** [#77](https://github.com/jill0010/ton-marketplace/pull/77) 所有者审批精确 HEAD `d0306932c24ae5cfd6aa889ce47ded301bde90e4`，[PR CI 50772643179](https://github.com/jill0010/ton-marketplace/actions/runs/50772643179) 19/19、无冲突、scoped review 无重大问题；已合并并读回 `cfca212c67a9ea7e4a73c3abf9f64c1e5c892b76`，[候选 CI 50773574010](https://github.com/jill0010/ton-marketplace/actions/runs/50773574010) 19/19，main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5` 不变。角色 A 在 [#23](https://github.com/jill0010/ton-marketplace/issues/23) 领取 `work/w04-official-product-admission`；复用 #77 原生 PG 事务及 P3 授权，新增可信 server-only HTTP handler（单/批商业保存、按键查询、私有库存预约/取消；不接受 client actor/证据/权限）、精确固定 GRAM/USDT 锚定单位、版本 CAS；新闭合 SQL 三表＋四 legacy AFTER guards＋epoch UPDATE 防 stale snapshot，测试普通冲突拒绝、无冲突通过、旧付单不变。隔离 PG17.12 新17组/合计30组 PASS，真实双连接/错误类型；Node 新8/8、仓储回归7/7 PASS。现有 CI 测试入口复用，无 CI 或历史迁移变更。**仅代码及合成数据库，不是实际目标原生 driver/Auth E2E，未注册公开路由、不签发真实证据、不实际发布或激活权限。** 既有目标写者/触发器副作用/角色依赖及必要性能核验、native driver/可信证据和媒体接入、最终持有转公开挂牌原子门禁/后台接入待完成。[方案](W04_OFFICIAL_PRODUCT_ADMISSION_CANDIDATE.md)；新 PR 精确 HEAD/CI/审批实时查 #23，不预称合并。P3/P4 已验收禁止重装，W03 业务权限仍 HOLD；无实际云端／账户／权限／main／历史账本／资金操作。

**2026-12-21 W04 真实仓储代码候选（最新）。** [#76](https://github.com/jill0010/ton-marketplace/pull/76) 精确 HEAD `bf7b8d4b87bf568930cd0706512d463498f52a0b`，[PR CI 50768740354](https://github.com/jill0010/ton-marketplace/actions/runs/50768740354) 19/19，所有者批准、无冲突且已合并 `f30bc5d15acd5e378ec948f7469d014457ae0d62`，[候选 push 50769762381](https://github.com/jill0010/ton-marketplace/actions/runs/50769762381) attempt 1 19/19，不重跑；main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5` 不变。P3/P4 已闭合安装并独立后验，[#19 验收](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7907337776)，不再重装/重验；W03 权限及业务激活仍 HOLD。角色 A [#23](https://github.com/jill0010/ton-marketplace/issues/23) 领取 `work/w04-official-draft-postgres`，复用 #76 不改变端口源码；新增仅闭合私有 PostgreSQL SQL、可信 Auth + 单原生事务 repo、六类单/批创建、旧草稿 CAS、证据/库存检查和唯一性，批次失败/未知 commit fail closed；真 PostgreSQL 17.12 合成 fixture 13 组 PASS（含真实并发两组），JS 新测试 7/7 PASS（替身连接）；不等于真实 Supabase Auth 或原生 driver 端到端、已部署、权益已签发或可发布。实际目标依赖、专属后端登录/角色、确权证据写入、挂牌共享库存与后台/API 接入均待独立许可/业务实现。详见[W04 仓储与最小集成方案](W04_OFFICIAL_DRAFT_POSTGRES_CANDIDATE.md)，此 PR 精确 HEAD/CI/未合并状态查 #23。无真实 Staging/生产访问、资金、main、历史迁移账本或权限变更。

**2026-12-21 P3/P4 真实闭合安装已验收（最新，覆盖下方历史快照）。** [#19 真实脱敏回执核验](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7907337776)：P3 12/12 已验收；P4 修正包 2 无登录角色、2 私有 schema、6 函数、3 索引、32 RLS 策略、109 列权限，实际前置、事务精确增量、ACK、独立新连接精确后验 PASS，未激活管理员、员工及 service_role 三业务 RPC。首次 HOLD 实际回滚无残留，旧及修正后单次许可均已消费，禁止重装。回执为所有者上传的脱敏事实，非独立签名；原包签名通过，不重复真实后验。原恢复限域截至北京时间 20:30（不得延长或声称完整恢复覆盖新身份与 DDL）。[#74](https://github.com/jill0010/ton-marketplace/pull/74) 和 [#75](https://github.com/jill0010/ton-marketplace/pull/75) 已合并，候选 `6d15c10cb9a272396aaf6eda5466bef0c907a144`，[push CI](https://github.com/jill0010/ton-marketplace/actions/runs/50763140129) 19/19 SUCCESS，main 未变。W03 仍 OPEN，任何真实权限激活、应用接入、部署与经营另行审批。W04 [#23](https://github.com/jill0010/ton-marketplace/issues/23) 按隔离代码推进官方商品事务保存端口（可信服务认证与授权、现有逐件证据/状态/库存/版本检查、全部 CAS 确认、失败回滚）；真实仓储适配、原子并发证明、HTTP 与发布/资金功能不在本 PR。以实时 Issue/PR/CI 为准。

**2026-12-21 P3 闭合已验收，P4 仅准备。** [#72](https://github.com/jill0010/ton-marketplace/pull/72) 合并至 `26d172f5d642c9e966bb025ea1ebe605fd0afe09`，[候选 CI](https://github.com/jill0010/ton-marketplace/actions/runs/50687662074) 19/19。按[现场脱敏回执与原包核验](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7895949654)，12 个授权函数闭合安装、ACK、独立新连接后验通过，两个 watcher 配置门禁通过，两个触发器函数未挂载。回执无独立签名，专属身份未激活，一次许可已消费。严禁重装。原 R2 限域恢复截止北京时间 2026-12-21 20:30，不能覆盖新身份及安装。按[原 P4 方案](W03_B3_MANAGED_COMPATIBILITY_CANDIDATE.md#p4-restricted-installation-readiness-after-p3-2026-12-21)隔离验证三个 RPC 不授予 service_role 的闭合状态。真实内部授权及安装、业务执行权限、根/员工激活各自待批。W03 仍 OPEN，[W04 隔离草稿 #73](https://github.com/jill0010/ton-marketplace/pull/73) 独立审查，未实际发布。实时进度查 #19、#23。

**2026-12-21 P3 目标专属闭合安装准备（保留历史快照）：** [#71](https://github.com/jill0010/ton-marketplace/pull/71) 合并 `f28b1bee115eef7c2a9b34204dde95171153306d`，[postpush 50684513404](https://github.com/jill0010/ton-marketplace/actions/runs/50684513404) 19/19，main 未变；[#19 R2 独立回执](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7895390082) 42/42 PASS，限定 +1普通user/+1 email identity/+0 session、前2+2后0+0时间戳、原R2与保护不变，旧/新追加许可已消费。新批准[安装准备](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7895412656)：9源文件及2原提取器 Git blob 与实际候选一致，12固定CREATE-only顺序、2native/12直接依赖、唯一未绑定占位、不可执行私有评审预览；[原方案 §10](W03_B3_STAGING_AUTHORIZATION_FORWARD_PLAN.md#10-target-bound-closed-install-readiness--unbound-review-candidate-2026-12-21-utc8)。不建立R3，不重做历史恢复/验收；原总截止北京时间20:30。真实P3仍HOLD：实际私下绑定、最小目标provenance/默认及有效ACL、6 event trigger行为/适用性、最终受限交易及新安装许可未完成；复用现有只读证据，仅补确实缺口，实际DDL/绑定/权限另行批准，独立闭合后验再P4。W04隔离可继续，真实发布HOLD；无云端访问/写入、登录、资金、历史账本或main改动。实时PR/CI以#19为准。

**2026-12-21 新身份恢复门禁准备（最新，保留历史快照）：** [#68](https://github.com/jill0010/ton-marketplace/pull/68) 合并 `79ac049eaaec20f4b976f3c5f7820e6318744393`，[postpush 50658860425](https://github.com/jill0010/ton-marketplace/actions/runs/50658860425) attempt1 19/19，main 未变；[所有者确认](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7891512158) 备份与独立口令仍可用、无其他主动变更，批准准备恢复门禁。旧capture/V3归档manifest、同密文与原离线回执匹配PASS，仍限域且早于普通身份。新最小用户/identity/session投影分类器纯离线，在已验收原恢复工具基础上准备：80合成测试PASS，本地原P3/P4测试PASS，先由受审PR及强制CI验证；不实际采集任何Auth行。只接受目标绑定的全新加密私有捕获、独立最小恢复/原结构和数据恢复、既有身份保留证据，实际捕获、账号创建和权限另批准；不是完整Auth DR。详见[原方案 §9](W03_B3_STAGING_AUTHORIZATION_FORWARD_PLAN.md#9-new-root-minimum-recovery-gate--offline-classifier-preparation-2026-12-21-utc8)，实际PR/CI以#19为准，P3/P4安装W04均HOLD。

**2026-12-21 P3 专属根身份准备（最新，保留历史快照）：** [#67](https://github.com/jill0010/ton-marketplace/pull/67) 合并 `a8600d23f2f967e05c1c9607a8276a55e72c1eb9`，[postpush 50653614769](https://github.com/jill0010/ton-marketplace/actions/runs/50653614769) 首次 19/19，main 未变。所有者新批准 [W03-P3-Target-Root-Identity-Readiness](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7891240299) 仅预审。真实只读两事务：19关系/18闭合、72有效表列拒绝/8私有schema拒绝、12 app无碰撞/2 native helper/5原生列、Auth新账号目标2表无启用非内部插入触发器；原候选语义及两组17类保护（含历史ledger）、探针缺失、1,570条七schema恢复结构按先前私有参考精确一致。47/47迁移Git blob不变，既有本地测试 PASS；6个event trigger仍启用且保护匹配，默认PUBLIC EXECUTE+3非owner项风险；实际创建/DDL/绑定/权限/业务 HOLD。原备份为限域逻辑恢复、早于普通账号、非完整Auth DR（截止 2026-12-21 20:30 UTC+8）；必须补齐本次身份范围恢复门禁。详见[原方案 §8](W03_B3_STAGING_AUTHORIZATION_FORWARD_PLAN.md#8-target-root-identity-readiness--protected-metadata-re-review-and-staged-identity-plan-2026-12-21-utc8)，专属普通Auth账号创建另批且由所有者操作，身份仅私下绑定，不提升既有测试账号、不复制源root；安装P3闭合12函数及独立验收后再分批激活/P4，W04等待真实验收。无真实写入、登录、权限、main/生产资金/历史账本修改。实时 #19 及此任务审核PR为准，不预称已合并。

**2026-12-21 最新更新（覆盖下方早期断点，保留历史）：** [#66](https://github.com/jill0010/ton-marketplace/pull/66) 已获所有者批准并合并 `78b97b6a335065da138daddcc91ffa1b01a42608`；[postpush 50651286943](https://github.com/jill0010/ton-marketplace/actions/runs/50651286943) attempt1 19/19 SUCCESS，未重跑；main 未变。新批准 Staging 最小只读预审（[授权/根方案](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7890496820)、[脱敏实际结果/领取](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7890572182)）：12 app全缺、2 native helper、19关系/18闭合、62最小列名、72约束零未验证，历史账本保护一致；P4 9/75/9/5/3 relation/column/PK/unique/FK目录条件及native lock权限匹配、六函数/两schema/两role/三index/八policy无冲突；默认函数ACL风险仍需逐函数收敛并独立复核。所有者决定未来另批创建专属Staging根管理员，真实绑定私下完成，不提升旧唯一普通测试身份、不复制源码root。当前真实P3/P4仍未安装/授权开启，目标物理/来源/ACL/恢复/根绑定和独立接受门禁未全部完成；不得把元数据或CI称为实际部署。读取[原方案 §7](W03_B3_STAGING_AUTHORIZATION_FORWARD_PLAN.md#7-target-bound-p3-review--p4-source-catalog-readiness-2026-12-21-utc8)与[managed preflight](W03_B3_MANAGED_COMPATIBILITY_CANDIDATE.md#target-catalog-only-preflight--2026-12-21)；本任务候选隔离P4检查PR实际状态以#19为准，待强制CI、所有者审批。不执行云端写入/根账号/权限/历史Ledger/资金/部署，W04等待W03真实独立验收。

**2026-12-21 更新（保留下方历史验收快照）：** [#64](https://github.com/jill0010/ton-marketplace/pull/64) 已合并 `8d705dab40d2f785722a8c69fa2e2cbe39da65d0`；[#65](https://github.com/jill0010/ton-marketplace/pull/65) 已合并 `82544c02279a0b86727f02bfea06316f98584539`，owner 特批原 PR CI 一次失败项重跑 19/19；合并后 [CI 50648782344](https://github.com/jill0010/ton-marketplace/actions/runs/50648782344) attempt1 17/19 FAIL（隔离真实浏览器 SDK logout race + 聚合），新授权一次失败项重跑 attempt2 19/19 SUCCESS，原失败保留、根因未证实且不再重跑。main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5` 未变。两次不同 run 的一次性许可均消费。P3/P4 首个员工/普通身份原生测试已合并，非真实云端验收。先前授权只读目录核验表明 12 app 函数全缺失、2 native helper/7 base/12 direct relation 存在，P4 三 RPC/两 managed helper/两受限角色缺失；真实权限、物理/来源/账本审核、目标绑定未因此完成。当前领取全缺失初始闭合候选证明（[实时 #19](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7890234645)、[原方案 §6](W03_B3_STAGING_AUTHORIZATION_FORWARD_PLAN.md#6-p3-all-absent-application-foundation--closed-initial-candidate-path)），不是四函数替换；此分支/PR 未经审核和合并批准不得视为候选已通过。W03 仍 OPEN，真实安装、根/员工绑定、权限、P4、业务、生产及资金全部 HOLD。不得重放已验收的探针、恢复或认证操作。后续实际 PR/CI/合并以 #19 实时记录为准。


| 项目 | 2026-12-20 经核验状态 |
| --- | --- |
| 候选 HEAD | `a359d98ff5d06fe57d4ad8f2ac915ffd3575f5cc`，[#63](https://github.com/jill0010/ton-marketplace/pull/63) 已按所有者批准合并；[push CI 50643517396](https://github.com/jill0010/ton-marketplace/actions/runs/50643517396) 19/19 SUCCESS（含聚合）；不是上线分支 |
| main | `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5`，读回未变，不允许直接修改 |
| W01 / W02 | [#18](https://github.com/jill0010/ton-marketplace/issues/18) 已关闭（#32/#33/#35 与原 17 分支冻结、45 migration 保留）；[#20](https://github.com/jill0010/ton-marketplace/issues/20) 已关闭（#34 候选隔离 CI/合并基线）；不意味实际发布、R6 全部范围或独立资金审核通过 |
| W03 / 角色 A | [#19 最新实际验收](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7889631508)，W03 整体仍 OPEN；#36–#63 已整合，原生 Auth/API 限域 PASS、已批准探针实际清理与独立后验 PASS。P3/P4 业务接口/权限开发下一任务，真实应用部署、根/员工激活、资金与独立门禁仍 HOLD。 |
| 当前业务任务 PR | #63 已合并且 push 19/19。本轮 `work/w03-b3-staging-api-auth-probe-cleanup-acceptance` 仅附加实际验收证据、台账断点与本交接；实际 PR/head/CI/合并状态以 [#19](https://github.com/jill0010/ton-marketplace/issues/19) 和 GitHub 为准，不预先声称合并或 CI。 |
| W03 真实环境断点 | [#62 原生 Auth/API](W03_B3_STAGING_NATIVE_AUTH_API_ISOLATION_ACCEPTANCE.md) 86/86、97 HTTP、10 native flags；[实际清理验收](W03_B3_STAGING_API_AUTH_PROBE_CLEANUP_READINESS.md#5-actual-cleanup-and-independent-acceptance--2026-12-20-2343-utc08) 所有者一次 COMMIT ACK、新连接后验，角色 A 独立原保护/历史 ledger、43/129、6 FK/12触发器、7 schema 1570 原指纹、探针/类型不存在 PASS；唯一测试账号保留、不重放。 |
| W08/B、W09/C | [#25](https://github.com/jill0010/ton-marketplace/issues/25)、[#24](https://github.com/jill0010/ton-marketplace/issues/24) OPEN，已记录 W01/W02 通过；可继续独占范围只读审查及模拟接口需求。实际编码分别等待 W04/W06/W07 与 W03/W04/W07 冻结接口，先查各 Issue 是否有新领取。 |
| 后续 W04–W14 | 未关闭，按 W 索引逐项核对依赖和对应 Issue；不是全部从零开始，复用已经验收的前端、Bot、后台、安全和运营成果。没有依据宣布未查模块全部完成；W13/W14、R6 未整合未验收路径及独立 R/S 资金安全门禁保留。 |
| 交接制度 | [PR #61](https://github.com/jill0010/ton-marketplace/pull/61) 已合并为正式制度；[ #7 原领取](https://github.com/jill0010/ton-marketplace/issues/7#issuecomment-7888104520) 保留。所有角色每轮交接按 AGENTS/本文件和实时 Issue 状态执行；不得把本轮待审核文件当已合并。 |

关键证据入口（保留原文，不复制证据）：
- [W01 冻结差异](W01_BASELINE_AUDIT_2026-12-19.md)、[main 整合](W01_B_MAIN_RECONCILIATION.md)、[R6 整合](W01_R6_INTEGRATION.md)；已结项与未验收范围见 #18。
- [W03 封闭基础安装独立验收](W03_B3_STAGING_CLOSED_FOUNDATION_INSTALL.md)、[回滚演练](W03_B3_STAGING_CLOSED_FOUNDATION_ROLLBACK_PROOF.md)、[真实恢复刷新](W03_B3_STAGING_RECOVERY_REFRESH.md) 与 [API/Auth 前置](W03_B3_STAGING_CLOSED_FOUNDATION_API_AUTH_VERIFICATION_PREFLIGHT.md)。合并 #59 的真实恢复证据有效窗口截止 2026-12-21 20:30 UTC+8；超时、范围变化或主动变更须重新审查，绝不是下一次写入许可。只有用户本机保管加密备份及独立口令，限域逻辑恢复并非完整平台灾难恢复。
- [PR #60](https://github.com/jill0010/ton-marketplace/pull/60) 独立真实探针安装验收已合并；[本轮原生 Auth/API 真实验收](W03_B3_STAGING_NATIVE_AUTH_API_ISOLATION_ACCEPTANCE.md) 与 [#19 实际验收](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7888938017) 记录 H0–H6 限域通过。失败安装 V1–V3、已消费 V4、会话 V1/V2 锁和私有证据保留，不公开。新会话没有私有证据不等于门禁通过，需在获授权安全渠道重新比对或请所有者提供脱敏回执。
- 强制规则 [29991571](https://github.com/jill0010/ton-marketplace/settings/rules/29991571) 本轮 API 核实 active、仅候选、strict、无 bypass、要求 PR 和 `V4 candidate required checks`，当前 [统一 CI](../../.github/workflows/v4-consolidated-ci.yml) 为 19 个实际检查（含聚合；以后以对应 SHA 实际结果为准）。平台未强制独立批准人数量不代表省略所有者批准或独立资金审查；不可降低门禁。

### 下一步（不是自动授权）

1. W03-B3-Staging-API-Auth-Probe-Cleanup 实际和独立后验已 PASS，限定许可已消费；当前仅验收文档 PR 待完整强制 CI 与独立所有者合并批准，不能重放清理或 Auth/API 86/86。保持唯一测试账号。
2. 下一阶段 P3/P4 按 [授权 forward plan](W03_B3_STAGING_AUTHORIZATION_FORWARD_PLAN.md) 对完整应用基础、12 app 函数及 2 native helper、4 个授权前向替换签名、P4 managed installer 和既有业务接口进行冻结源与依赖审查、隔离 DEV 合成验证和候选代码开发。只读/本地候选不能证明真实部署或身份绑定。P2 闭合表不等于应用访问开放。
3. 任何 hosted 执行、权限、根/员工绑定、会话、应用部署、迁移、资金、生产操作均需新的明确许可与实际门禁；未知前置 HOLD，保留 W03、W04–W14 依赖及独立 R/S 门禁。

## 3. 当前环境决策（2026-12-20 所有者最终确认）

- DEV：优先现有 ChatGPT 隔离执行器及 GitHub CI，一次性本地数据库/模拟器、合成账号及数据，复用既有工具；确有技术限制才请所有者操作本机。不可把本地测试称为真实云端验收。
- Staging：仅既有 `ton-marketplace-staging`，用于真实云端联调、测试身份/权限、安全验收和上线前验证；目标独立绑定、分离密钥/数据/钱包/Bot/外部服务，不复制生产敏感数据。实际部署版本、外部配置与隔离需专门证据，不能根据项目名推断。
- Production：仅正式运营，在明确生产批准、独立安全与资金门禁前不调用写操作、不修改资金配置。
- 不创建任何额外 Supabase 项目；确需独立云 DEV 才评估单独 Free 组织免费方案，先获得明确批准。付费项目、资源、升级均不得擅自创建。详见 [#20 环境决策](https://github.com/jill0010/ton-marketplace/issues/20#issuecomment-7886230463)。W02 JSON 为历史证据，不能当作现在的版本或密钥数据。

## 4. 已确认决策和授权纪律

业务基线来自现有 [一期经营边界](DEVELOPMENT_STATUS.md#第一期经营边界) 及各 W Issue，不另起规则：同类型六类官方/普通商品统一详情与付款确认，不显示直收/托管分类但保持付款实际地址、网络、币种金额准确；官方仅 GRAM 付款，共用独立官方收款钱包而非合约；固定 GRAM 或实时 USDT 锚定、官方独立费率 0–5% 默认 0%、售价内扣；根管理员授权员工实际交付后确认而非授予资金/退款批准权限；60 分钟提醒、100 分钟升级，按既有审批流程全额原路退实收 GRAM，不自动退款/复架。报价时效、异常细则等未定项只由明确决策补齐，不擅自推断。

已确认及消费授权：#61/#60/#62/#63 合并许可均已消费；V4 probe 安装许可、V2 Auth 会话许可、精确一次清理许可已消费、禁止重放。V1 Auth 会话 HOLD 零登录。清理窗口 2026-12-20 23:37:07 至 2026-12-21 00:32:07 UTC+8，回执 23:43:19；所有者确认同一已验收备份/独立口令与安静窗口，独立真实后验 PASS（[事件](https://github.com/jill0010/ton-marketplace/issues/19#issuecomment-7889631508)）。探针/固有类型不存在，唯一测试身份保留，旧锁保留；没有新活跃权限、用户/会话、配置、资金或部署授权。恢复证据截至 2026-12-21 20:30 UTC+8，限域且早于新增身份，并非完整 Auth DR。P3/P4 现仅隔离 DEV/候选代码与审查，任何新的真实环境写入、资金、签名、账户/权限/配置变更、PR 合并或资源创建均须独立明确所有者批准及技术门禁；不得直接写 main、生产资金配置或历史迁移账本。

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




## 7. 2026-12-22 追加接管断点 — W04 真实业务优先

实时以 [#23 任务领取](https://github.com/jill0010/ton-marketplace/issues/23#issuecomment-7921391885) 和相应 PR/CI 后续交接为准。#89 owner 条件合并批准已记录，[50860571004](https://github.com/jill0010/ton-marketplace/actions/runs/50860571004) 19/19，实际合并安全审查因无独立 review 拒绝；`b9bda629443051bea73ebd549c9bd1c0639acbf9` 候选与 main 不变。不能绕过，业务独立推进。owner 现确认改价追加版本、续期新授权+最新确权、下架保留库存/历史/已付订单、复牌重验。当前新业务分支独立补齐草稿保存/读回/原子首次挂牌，复用原四 SQL 及既有管理 handler/native repo；本机新 PostgreSQL 12 + HTTP 6 检查 PASS、既有 handler 16 兼容。详情见 [W04 readiness 追加章节](W04_OFFICIAL_PRODUCT_CLOSED_INSTALL_READINESS.md)；真实 Staging、权限/登录、后端、业务发布、资金 HOLD，Bot 实际独立确权 HOLD、published lifecycle DB 与管理列表/UI 待续。真实公钥 pin 未提供，不使用测试/任意 key，无 signer/部署/登录/实际权限写入。保留永久七项交接，main/生产资金/历史迁移/恢复不改、不建 R3、不重复历史实际验收。
