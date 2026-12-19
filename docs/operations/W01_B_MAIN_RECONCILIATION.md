# W01-B — main 有效运营成果逐项整合

状态：角色 A 实际整合，提交候选 PR 待审核。关联 [#18](https://github.com/jill0010/ton-marketplace/issues/18)，前置审查 [#32](https://github.com/jill0010/ton-marketplace/pull/32)（独立 PR，不自动合并）。本次不宣告 W01 完成或上线。

## 冻结输入、范围和方法

- PR 基线 `feature/v4-consolidated@13cacab18aea140f672714a2dfee3b5b9a64f190`，其对原 V4 只有 AGENTS.md 和 DEVELOPMENT_STATUS.md 两份协作文档增量。
- V4 业务基准 `4d9f496f15821e6bc50c2400d597eaa4d43db569`；main `3bfa64f5dd8f4ffce400fe6188e905b19e67fee5`；共同祖先 `2baec5e3ac4079b6416945bca7dfe1ac850ae077`。
- 逐路径比较完整树的 blob/mode，并核验双方差异文本的 Git blob SHA，结合旧运营证据及当前 V4 业务/安全边界裁定。源侧变化 63 路径：30 双方相同、30 双方不同、3 main 单侧变化。V4 另有 1072 路径单侧变化，本批一律保留。此计数不等于功能数量。
- 结论：2 实际吸收（一个 CI 文件、一份历史证据）、30 已相同、30 保留 V4、1 重复素材不另引入。另新增本裁定文档。没有业务、SQL、合约或生产配置变更，禁止全量 merge/cherry-pick main。

## 逐项裁定（63/63）

SHA 为固定输入的 blob 前缀，不是提交 SHA；— 表示该侧不存在。

| main 源侧变化路径 | main blob | 原 V4 blob | 裁定 | 原因 |
|---|---|---|---|---|
| `.github/workflows/channel-escrow-testnet-fixture.yml` | `4c428e057515` | `07bcfd10c6e0` | 保留 V4 | main 是仅登记、无交易的占位 workflow；V4 保存完整 testnet fixture 与验收逻辑。保留既有文件，不执行 workflow；W02 单独审查工作流触发器。 |
| `.github/workflows/gram-payment-functions.yml` | `1faea9ea01f0` | `0e668d4a239b` | 吸收 | 直接采用 main blob；仅增加现有 receipt-credit_test.ts 的离线 Deno 测试命令，触发器和权限不变。 |
| `docs/operations/V4_ADS_PRODUCTION_EVIDENCE_2026-12-09.md` | `3df7935cd40f` | `—` | 吸收 | 逐字保留 main 历史 Ads 运营记录，仅作历史证据，不代表本候选已验收。 |
| `docs/operations/V4_ADS_WALLET_LAUNCH_FIX_2026-12-09.md` | `ad1b36d18ceb` | `ad1b36d18ceb` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `index.html` | `888d99f3ecd2` | `0328ed151588` | 保留 V4 | V4 保留 Freegment 正式域名、加载占位、准确文案；main 的 Pages 预览 URL 和全站 0% 宣传不可覆盖官方费率规则。 |
| `public/Freegment：你的资产，你的自由.png` | `405dfde444ec` | `—` | 去重 | main 同名宣传图内容与 V4 的 public/freegment-preview.png blob 完全相同；保留规范路径。 |
| `public/favicon.svg` | `7701e9960af4` | `7701e9960af4` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `public/freegment-preview.png` | `405dfde444ec` | `405dfde444ec` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `public/premium-gift-preview.webp` | `daf283cb2a40` | `daf283cb2a40` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `public/premium-gifts/gift12.tgs` | `3fb5c0790729` | `3fb5c0790729` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `public/premium-gifts/gift3.tgs` | `42bfb3cbcddd` | `42bfb3cbcddd` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `public/premium-gifts/gift6.tgs` | `be7a58735478` | `be7a58735478` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `public/premium-gifts/half-year.png` | `a8070a625635` | `a8070a625635` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `public/premium-gifts/quarter.png` | `0707ab5c56ca` | `0707ab5c56ca` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `public/premium-gifts/year.png` | `0bb1900cfcad` | `0bb1900cfcad` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `public/usdc-logo.svg` | `d460dcb19603` | `d460dcb19603` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `public/usdt-logo.svg` | `b01360232261` | `b01360232261` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `public/usdt-ton-logo.svg` | `f7a2c47bf987` | `f7a2c47bf987` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `public/usdt-trx-logo.svg` | `f4909d365bba` | `f4909d365bba` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `src/App.tsx` | `23f335a15baf` | `55aedc9ee719` | 保留 V4 | V4 已有路由懒加载/错误边界、统一 AdminCenter、Mini App、NFT/链下市场；main 旧路由不覆盖。 |
| `src/components/AdMedia.tsx` | `77ca8d449c1a` | `77ca8d449c1a` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `src/components/AdminRoute.tsx` | `57951f602077` | `11d8978305f7` | 保留 V4 | V4 使用新的管理员路由/工作空间与权限门禁；不恢复 main 的单一硬编码管理员 UID。 |
| `src/components/AdsAdminMfa.tsx` | `3da50eb07460` | `44b43c98f251` | 保留 V4 | V4 按后台会话范围调用 MFA；不退回旧共享 auth 访问方式。 |
| `src/components/AdsDisplay.tsx` | `8390a59bd37d` | `e3176b5de0e9` | 保留 V4 | V4 保留广告排程、本地化、移动端、访客展示及失败清空；main 旧可用性 context 不替换新的发布布局。历史公开展示/导航门禁须 W02/W08 复核（见下）。 |
| `src/components/ConnectTelegramButton.tsx` | `553a75a7c0a4` | `577d8312dce9` | 保留 V4 | V4 保留双向文字和小屏适配、用户名入口；main 的旧频道订单独立菜单不覆盖；已有 /channels/orders 路由，入口复核留给 W08。 |
| `src/components/ConnectTonButton.tsx` | `c309d7d58ade` | `9c3eb07cd58f` | 保留 V4 | V4 顶栏只显示已核验钱包，DNS 双向确认；退出先清本地身份，当前 marketplace controller 明确不呈现 SDK 原始错误。main 菜单内原始错误反馈不移植。 |
| `src/components/FragmentConnectStyle.tsx` | `33817359fa31` | `33817359fa31` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `src/components/Layout.tsx` | `8fbf8b66b7a0` | `6810f4229c7f` | 保留 V4 | V4 AnimatedBrand 已抽取；新公共布局、响应式/RTL、移动广告及邀请入口保留。旧首页广告可用性布局不整段回退。 |
| `src/components/PremiumGiftAnimation.css` | `3950ad6a77db` | `3950ad6a77db` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `src/components/PremiumGiftAnimation.tsx` | `00608ccc849c` | `00608ccc849c` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `src/components/UsdtNetworkMark.tsx` | `84498d73c313` | `84498d73c313` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `src/hooks/useVerifiedTonWallet.ts` | `cc0b2e4e1e6a` | `f01e1aff8e9c` | 保留 V4 | V4 集中 provider、管理员隔离与 marketplace 一次扫码一次服务端核验；main 旧 hook 不回退。 |
| `src/index.css` | `6138c2a98183` | `9150daed8808` | 保留 V4 | V4 多语种页面换行、表单与弹窗约束增量保留。 |
| `src/lib/ads-copy.ts` | `935c0064970a` | `935c0064970a` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `src/lib/ads-media.ts` | `e460b84355b8` | `e460b84355b8` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `src/lib/ads.ts` | `da9c7cb75988` | `0ff029c1e2e5` | 保留 V4 | V4 Ads 访客传输、错误规范及扩展模型保留；不回到旧直接调用。 |
| `src/lib/offchain-market.ts` | `d64032757b71` | `0c6f246d62f3` | 保留 V4 | V4 扩展资产目录、购买意图和发布限制；main 旧频道目录接口不覆盖。 |
| `src/lib/premiumTonPayment.ts` | `0b0001aea0c7` | `0b0001aea0c7` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `src/lib/supabase.ts` | `74273909e79e` | `bea598990116` | 保留 V4 | V4 ensureAnonymousSession 现有并发/世代保护保留；不退回旧无保护方法。 |
| `src/lib/telegram-login.ts` | `58165e1cf305` | `eb93dd2909f6` | 保留 V4 | V4 Telegram 资产和登录接口扩充；main 旧频道类型不替换。 |
| `src/main.tsx` | `5c1b8dcb1161` | `db346e9d6a1e` | 保留 V4 | V4 启动与动态路由恢复机制保留；main 旧入口不覆盖。 |
| `src/pages/ActiveSessionsPage.tsx` | `e2a6ada2c929` | `e2a6ada2c929` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `src/pages/AdsAdminPage.tsx` | `78942e29a09f` | `362a53070a50` | 保留 V4 | V4 后台广告管理与新会话/钱包门禁及更多审核功能保留。 |
| `src/pages/AdsPage.tsx` | `1342a31d82de` | `aee4f0ff1424` | 保留 V4 | V4 广告客户界面、资金风险及本地化等现有演进保留；不恢复旧页面。 |
| `src/pages/HomePage.tsx` | `3ea26321801a` | `0e5bfd7c2a73` | 保留 V4 | V4 六类目录演进、公共目录及 Ads 新呈现保留；main 旧首页不覆盖。 |
| `src/pages/OffchainAssetsPage.tsx` | `bcc976d99d5e` | `922b5f90dad4` | 保留 V4 | V4 数据更新、防竞态及扩展资产能力保留；不恢复旧频道资产页。 |
| `src/pages/OffchainMarketPage.tsx` | `80eeace51aa5` | `20a6c018f6c2` | 保留 V4 | V4 目录与支付候选/门禁保持；main 旧预订界面不覆盖。 |
| `src/pages/OffchainOrdersPage.tsx` | `924087fc5874` | `d52f6229a4f7` | 保留 V4 | V4 链下订单候选、状态和异常流程保留；不采用旧 pilot 顺序。 |
| `src/pages/OffchainRecipientPage.tsx` | `23f62573ca6c` | `34807240c312` | 保留 V4 | 唯一差异是回到频道市场链接；V4 已指向统一目录 /?category=offchain。 |
| `src/pages/PremiumHistoryPage.tsx` | `b5b9eb26d619` | `b5b9eb26d619` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `src/pages/PremiumOrdersAdminPage.tsx` | `95d1bcb72ea6` | `45060029b80f` | 保留 V4 | V4 管理员钱包确认、读重试、会员退款/交付与中文后台语义保留；main 旧 useLanguage 和缺失确认不覆盖。 |
| `src/pages/PremiumPage.tsx` | `1dcc235499b8` | `5f056bc81f21` | 保留 V4 | V4 已收敛新会员业务可选网络；main 恢复 TRX/ETH 不符合现有门禁。旧业务历史不改。 |
| `src/pages/TelegramLoginPage.tsx` | `c9a32796b526` | `518ac35ae1a6` | 保留 V4 | V4 Telegram 登录状态及页面恢复新增逻辑保留。 |
| `supabase/functions/create-gram-premium-order/index.ts` | `6c8ef85b633d` | `63a4484b460a` | 保留 V4 | V4 已同时允许原 Pages 域和正式 Freegment 域；不收窄 CORS。 |
| `supabase/functions/ton-proof-status/index.ts` | `ff1b7e1a6987` | `a9a07bd416b7` | 保留 V4 | V4 REST 钱包状态已有正式 Freegment 域；不收窄 CORS。 |
| `supabase/functions/v4-premium-customer-orders/index.ts` | `b290292497d1` | `7e69f7c0df0a` | 保留 V4 | V4 已同时允许原 Pages 域和正式 Freegment 域；不收窄 CORS。 |
| `supabase/functions/verify-gram-premium-payment/index.ts` | `935bc325f272` | `fb1b7ffb31ce` | 保留 V4 | V4 已同时允许原 Pages 域和正式 Freegment 域；不收窄 CORS. |
| `supabase/functions/verify-gram-premium-payment/receipt-credit.ts` | `20dbf4efb8fb` | `20dbf4efb8fb` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `supabase/functions/verify-gram-premium-payment/receipt-credit_test.ts` | `868041302378` | `868041302378` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `supabase/migrations/20261208194632_fix_premium_admin_transition_status_ambiguity.sql` | `1f470b8492f4` | `1f470b8492f4` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `supabase/migrations/20261208195621_premium_single_delivery_confirmation.sql` | `8e476eb36d6a` | `8e476eb36d6a` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `supabase/migrations/20261208201436_premium_stablecoin_canonical_wallet_session.sql` | `c07338090e81` | `c07338090e81` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |
| `supabase/migrations/20261208205933_premium_hide_cancelled_gram_checkout.sql` | `2e2944f1d30d` | `2e2944f1d30d` | 已有相同 | 双方 blob SHA、文件模式一致，继续保留。 |

## 实际移植与证据

1. `.github/workflows/gram-payment-functions.yml`：主线文件 blob `1faea9ea01f0547315e5355c5e0b562e69fdfd59`。CI 新增 `deno test supabase/functions/verify-gram-premium-payment/receipt-credit_test.ts`；测试与被测纯函数在 main/V4 已完全相同。无需复制运行时代码，无需链上或数据库连接。
2. [Ads 2026-12-09 运营证据](V4_ADS_PRODUCTION_EVIDENCE_2026-12-09.md)：main 原文 blob `3df7935cd40f841c490bb9dda5e537d3f0541255`，指向旧版本、旧构建与人工提供的环境读回；不重新验证生产，不把当时的状态当作现状。原文记录显示账务/外部审核未放行、观察器未准备、浏览器专项验证未完成。当前 V4 的 Ads 发布布局已演进；旧 main 首页对广告可用性的条件布局与现有布局有差异，且旧记录声称入口条件显示、冻结 main 实际仍有直接 Ads 链接。保留 V4，不把界面可见等同于广告计费或资金放行；留待 W02/W08 在隔离环境复核显示失败/空结果、入口状态、移动端与服务端实际门禁，若需补改另列 PR。
3. 宣传图：`public/Freegment：你的资产，你的自由.png` 与现有 `public/freegment-preview.png` 的 blob 同为 `405dfde444ec234cae6ca4665b378f183fcca43f`，保持后者。旧 main 页面元数据也引用后者，保留 V4 正式域名与不误导的费率文案。

## 真实验证及缺口

- 在隔离临时目录取回现有纯函数及测试原文，`git hash-object receipt-credit.ts receipt-credit_test.ts` 得到 `20dbf4efb8fb76a2617f31945073614184cb3dab`、`868041302378601ed1d8bf60c21d6f718fd71e22`，与两源一致。
- Node v24.24.0 本地兼容运行（非 Deno 原生）：`node --input-type=module -e 'import {test} from "node:test"; globalThis.Deno={test}; await import("./receipt-credit_test.ts");'`，3/3 PASS（完整入账、首次零费入账、错误费用/退回/不完整入账/状态改变/余额不足等拒绝）。仅纯逻辑，无真实转账或网络请求。
- `git hash-object workflow-before.yml workflow-after.yml` 匹配原 V4/main 的 workflow blob；Python PyYAML BaseLoader 解析两份 YAML，移除新增单条测试命令后对象完全相等，且 contents: read 权限不变。
- 完整 git clone 的 HTTPS 证书验证旧环境失败，未绕过。本地没有 Deno、依赖安装或完整 checkout；未执行 Deno 原生检查、全量构建、数据库迁移、E2E 或任何 testnet/mainnet 交易、部署。PR 的实际 Actions 结果需单独读取，未通过前不能宣称完整验收完成。
- 既有 R5 45 份 manifest 迁移、R6 E 部分完成及 NO_GO、原 S01–S10 接受证据与限制不变；W01 后续按 #18 更新候选重算 R6 D/E，W02 完成无资金副作用的候选 CI；#15 与旧 #4/#6 独立审查。B/C 仍只读，待 W01/W02 与对应接口冻结后编码。

## 回退与安全边界

本 PR 只添加历史证据与裁定文档，并增加一条离线 CI 命令。回退方式为拒绝 PR 或仅 revert 本 PR，不能回退其他候选提交。无状态迁移、无生产资金变更，无钱包、费率、合约、生产部署、支付放行、签名或 feature flag 修改。未手动触发任何工作流。原 main/旧 refs 须读回保持原 SHA；PR 仅向 `feature/v4-consolidated`，不得向 main。角色 A 负责记录及交接，不用同账号 review 代替独立验收。
