# Freegment 正式域名兼容与切换（2026-12-14）

状态：源码准备，未完成生产验收。用户已提供 Cloudflare DNS Active、Pages 自定义域 freegment.com Active/SSL enabled、正式首页可访问及生产分支 feature/v4-unified 的截图。生产部署截图为 1f26c33；本次源码基线 203f32e2d31e8fd5fa9bf8f7c16025ccef5a6a52。旧站 https://ton-marketplace-cvj.pages.dev 继续保留，不强制重定向，不将所有预览子域当成正式域。

## 兼容顺序
1. 增加正式根域的精确浏览器来源白名单，保留既有来源、JWT、钱包签名、权限、MFA、金额和资金放行逻辑。客户与运营 TON Proof 对正式根域验证 freegment.com，旧域及原有本地开发验证规则保持不变。新域验证需要钱包使用正式域 manifest；现阶段不修改前端已引用的旧 manifest。新文件 /freegment-tonconnect-manifest.json 先准备，不启用。
2. 在 Telegram @BotFather 对现有用于 OIDC 的 Bot（核实实际 V4_TELEGRAM_CLIENT_ID 所属 Bot）Login Widget/Web Login 的 Allowed URLs 中新增 https://freegment.com 和 https://freegment.com/telegram-login，保留旧 origin 和 /telegram-login；不重置 Client Secret。客户及运营 OIDC 仅从已明确允许的 origin 构造同源回调，原 PKCE、nonce、state、会话和权限验证不变。浏览器不同源存储隔离，用户可能须重新登录、验证钱包。
3. Supabase Auth URL Configuration 核对 Site URL 及具体实际使用的回调，尤其管理员密码恢复；先保留旧地址并补新地址，验证后再将默认 Site URL 切到新域。不得添加任意域通配符或改变 JWT verification。按实际生产部署配置逐个部署本次变更的活跃 Edge Functions，先确认旧域兼容及新域 CORS 预检（包括拒绝无关域名）。仓库提交/Pages 构建不等于 Edge 部署。勿把测试网函数、内部签名函数或未授权资金开关当作此次部署范围。
4. 后端兼容验收及 Telegram Allowed URLs 就绪后再按正式站/旧站选择各自 manifest，验证 manifest 可公开 GET、图标可访问、TON Proof 域名匹配及跨域不匹配拒绝；保留旧 manifest、旧链接与原预览规则。不得仅改 manifest 导致既有钱包验证失败。恢复正式 OG 分享信息与实际可用品牌封面，更新 README、商品/邀请/Bot/VPS 公开链接；不改历史证据里的旧域。
5. Ads 源码中 ADS_SIGN_DOMAIN 的独立签名门禁仍保留，须单独核对原签名协议及签名域、前端和生产配置，不能通过删除检查完成切换。固定域特殊处理的接口和其他未审计的历史端点仍需核对实际是否在用。拍卖 v4-nft-auctions 源码已允许新域；正式首页出现 Auction service unavailable，尚未证实是部署版本、网关/CORS 或业务服务原因；先使用只读诊断，不创建拍卖、不发送资金。
6. www.freegment.com 后续配置 301 到根域，保留路径和 query/ref；先不强制旧 pages.dev 跳转。分别验证两域首页、目录、钱包、Telegram、管理员登录、订单/历史、Premium、Ads、NFT 上架/拍卖只读及推广归因。真实资金测试按原放行流程，不重复已结案交易。

## 边界
本次仅源代码兼容与新 manifest 准备，不部署 Edge Functions、不改生产 secrets/Auth 设置、不动数据库/合约、不开放资金权限。原分支自动部署需注意：现有前端 manifest 引用保留，待后端就绪再切换。尚未运行 CI/真实浏览器验收；后续按实际结果归档。
