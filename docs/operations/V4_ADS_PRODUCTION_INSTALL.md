# 统一 V4 Ads 生产安装与放行

此入口只用于首次安装，不替代 V4 合约部署或商城主网放行。使用通过 CI 的同一提交；不修改 NFT 托管、结算、预留金和议价账户。禁止把测试 SQL 或 fixture 执行到生产。

## 安装（不开放资金业务）

1. 从通过 CI 的 V4 版本运行 `bash supabase/operations/prepare-v4-ads-install.sh > /tmp/v4-ads-install.sql`。在确认项目 qmvvlkierfiogituccbo 后，将生成文件完整提交给生产 SQL Editor 一次执行，或者由维护人员通过已验证的生产 PostgreSQL 连接使用 psql -X -v ON_ERROR_STOP=1 -f /tmp/v4-ads-install.sql。不要逐段运行。已存在任何 ads_ 对象时停止，不删除或覆盖账本；核对现存版本。
2. 核对安装结果：16 张 Ads 表启用 RLS；anon/authenticated 无表写读或函数执行权限；ads_billing_settings id=1 disabled，三个费率均为 0；账户、账本、充值表为空。安装事务已内置断言。
3. 部署前先检查现有 Ads secrets（名称即可，不能输出值）。首次安装，在 Supabase Edge Function Secrets 将 V4_ADS_STAGED_ENABLED、V4_ADS_FIXED_ENABLED、V4_ADS_TRANSFER_ENABLED、V4_ADS_DEPOSIT_ACCEPT_NEW、V4_ADS_DEPOSIT_HISTORY_ENABLED、V4_ADS_CPC_ENABLED、V4_ADS_RATE_ADMIN_ENABLED 全部设置 false。若已有任何 Ads 生产业务或历史余额，停止首次安装流程，不能覆盖运行中的配置。
4. 在仓库根目录，用现有 Supabase CLI 验证当前项目与 functions deploy --help，逐个部署 v4-ads-finality 和 v4-ads（仅这两个函数）。沿用 supabase/config.toml 的认证配置；finality 依赖独立 proof token，不允许浏览器 Origin。确认无 token 请求返回 403，未放行 Ads 请求不返回可付款报价。没有部署成功则不进入下一步。

## V4 VPS 观察服务接入

复用 ton-v4-mainnet-observer.service，不使用 V3 签名器，不导入钱包助记词，不创建新常驻服务。仅在 V4 observer 已安装、运行身份、Node24、Lite Client 主网配置与原有 V4 订单观察已验证后操作。
- 独立生成随机 proof token（至少 48 字符，推荐 32 随机字节的 hex）；在 Supabase 设置 V4_ADS_PROOF_TOKEN，同时仅保存于 /etc/ton-v4-mainnet-observer/ads-proof.token。文件 root:ton-v4-mainnet-observer 0640，目录 0750。禁止写入仓库、终端日志、网页或聊天。
- 另独立生成 V4_ADS_VIEWER_KEY（至少 48 字符）；只保存于 Supabase secrets。
- 在现有 V4 observer runtime.env 中追加 V4_ADS_PROOF_TOKEN_FILE=/etc/ton-v4-mainnet-observer/ads-proof.token 与 V4_ADS_DEPOSIT_OBSERVER_ENABLED=true。保留现有订单配置，核对无重复键、用户可读取 token、V3_MAINNET_SUPABASE_ANON_KEY、V3_MAINNET_LITE_CLIENT_BINARY、V3_MAINNET_LITE_CLIENT_CONFIG 均已正确配置。维护窗口重启已有 V4 observer。不要重启 V3 或修改签名器。
- 日志 adsDeposits 必须显示 errors=0、maySign=false、mayBroadcast=false，空队列时 finalized=0；数据库 select public.ads_deposit_ready() 应为 true。这里只验证连通性，不代表真实交易最终性已经验收。

## 放行与业务验收

2026-12-08 管理员确认 Ads 复用原平台手续费收款钱包（不是 NFT 托管合约、Reserve Vault 或客户钱包）。S09 主网部署记录与统一 V4 部署脚本的 treasury 地址经友好地址 CRC 校验及 raw 归一化一致：`UQATKVTTzg0hlcAd1gBQlvB6JrTMRigfJwd2hsykaSUD17vC`。生产 Edge Function secret `V4_ADS_TREASURY_RAW=0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7`。开放充值前仍需确认钱包主网已激活及管理员控制权；不要将助记词或私钥放入此系统。共用地址不等于共用账本：只有匹配 Ads 订单、付款钱包、金额、唯一 v4-ads-deposit 备注和最终性证明的入账才增加广告余额，普通手续费不得记作充值。管理员应独立核对广告未消耗余额与平台收入。配置地址不代表允许新充值，V4_ADS_DEPOSIT_ACCEPT_NEW 继续默认 false。管理员通过后台确认费率和启用状态，禁止默认代定价格。
先确认实际发布域名为 ton-marketplace-cvj.pages.dev（当前签名域绑定）；如需其他域名先更新代码与钱包签名验证。真实钱包签名兼容性、迟到付款及异常充值核对仍需验收，不能仅凭 CI 认定生产资金闭环。
按已批准的受控验收范围，依次启用所需开关（STAGED、HISTORY、RATE_ADMIN、DEPOSIT_ACCEPT_NEW、TRANSFER、FIXED、CPC）；这些开关是全局，不是单钱包 allowlist，必须在受控访问环境完成首次验收。公开前验证：
- 一笔明确授权的充值，实际付款者、金额、唯一备注和链上交易匹配，只到账一次；超时/重复交易不自动重复记账。迟到或异常付款须保留交易凭证并人工核查，不要求用户盲目重付。
- 使用实际钱包完成一次余额转移，不能转移优惠券或赠送余额。
- 固定广告语言与位置、预约冲突、费用和账本相符；CPC 合格曝光、有效点击、预算、费率上限和账本相符。未验证钱包仍可浏览广告，但不触发 CPC 扣款。
- 管理员优惠券、赠送余额、真实充值地址导出及停投；客户语言与数据隔离。
紧急暂停时优先关闭新充值、转移、固定及 CPC 开关并关闭数据库计费；保留充值历史、账本、原始凭证及已付款订单观察服务。不要删除表或凭证。已付款待核验仍须处理。
