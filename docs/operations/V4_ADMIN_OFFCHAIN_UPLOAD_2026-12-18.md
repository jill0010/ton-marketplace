# V4 管理员未上链资产上传 — 受控登记候选
2026-12-18。本人提供两张后台截图：收藏用户名显示「已核对 TON 链上 NFT 资料」、地址/所有者/Collection/Index，真实用户名只读识别通过；+888 列表展示一条现有人工交付出售中商品，不仅凭截图认定为新挂牌或正数版本。礼物识别及 SMART-ACCESS 正数挂牌版本/六项实机仍待独立实证。

新增商品中心「未上链资产上传」标签及原频道管理入口，支持频道、公开群组、Bot 的 @用户名或公开 t.me 链接、可选登记名称及拟售价（GRAM，仅草稿参考）、分类搜索分页、撤销保留审计。同名活跃草稿仅一条；提交请求幂等，撤销不影响正式资产。独立私有登记表不是另一个商品市场或确权台账；相同用户名/类型的原台账记录仅作为同名提示，不能证明当前权属。管理员可跳转现有官网所有者确权和正式频道与群组管理；无需 NFT 图片、链地址，不收集 Bot Token。Bot 无当前所有权及安全交付证明，不得以用户名代替所有权、不得擅自公开挂牌。

服务端使用现有 V4 私有管理员 root 与敏感签名门禁，公开 RPC 为 invoker，私有实现狭义 security definer 且先检查 root。私有表 RLS、无 anon/authenticated/service_role 直接权限；不写 products、v4_offchain_channels、交易、托管、价格策略或 release 门禁。三种资产均为管理员登记草稿，正式频道/群组延续原所有者验证、稳定 chat ID 与挂牌流程，Bot 正式确权/交付后续单独验收；不新增 V4 阶段，不假称正式 Bot 交易已开发。P3.7/R4/R5 与真实资金交易关闭策略维持。

CI: 新 TS 专项测试，独立 group_install PostgreSQL 在既有统一 root gate 夹具后执行 SQL 增量和根权限、签名、非根隔离、三类登记、重复、请求冲突、撤销审计、原资产台账不变、交易门禁回归。生产部署须全部适用 GitHub Actions 成功后仅安装该增量；根管理员实机输入真实资产并验证重复、撤销及非根拒绝，不伪造或自动发布商品。SMART-ACCESS 原顺序与资格保持，Main Mini App 不擅自放行。

## 生产增量及 CI 复核（2026-12-18；根管理员实机未结项）

- 089d3bc7a16da581d4bca39527f844fedce966e3 的全部 push Actions：Frontend Build [50261848807](https://github.com/jill0010/ton-marketplace/actions/runs/50261848807)（155022243741）、Contracts [50261848778](https://github.com/jill0010/ton-marketplace/actions/runs/50261848778)（155022243904、155022244395、155022244533、155024642996）、NFT auction isolated candidate [50261848736](https://github.com/jill0010/ton-marketplace/actions/runs/50261848736)（155022242893、155022370753、155022370830）均 completed/success（3/3 workflows，8/8 jobs）；Frontend Build 实际日志含 group_install 安装新增 SQL、执行新增 SQL 回归以及 admin-offchain-upload.test.mjs，生产构建成功。不需修复或重跑。
- 生产 qmvvlkierfiogituccbo 原 canonical 表及 require_admin、require_operator_step、v4_ops_legacy_root_access 门禁存在；增量前 intake 表不存在，群组交易 false。仅按已通过 CI 的 SQL blob 07933eeb92f778143c11386e2ddce19b2e6584ec 原文安装 migration 20261218091030 / v4_offchain_admin_upload（北京时间 2026-12-18 17:10:30），迁移成功并读回记录。私有登记表 RLS=true、初始记录0，anon/authenticated/service_role 无任一直接表权限；三公开 RPC invoker、三私有实现 definer，均固定空 search_path，只有 authenticated 可执行并受原实时根及敏感签名门禁限制。主键、唯一活跃用户名及最近记录索引齐全。安全 Advisor 新表提示 RLS 无 policy（有意保持默认拒绝，不增设宽松 policy；参见 https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy），不宣称全项目无既有 Advisor 问题。未伪造登录、根签名、登记记录、挂牌或订单。
- 真实浏览器打开 https://freegment.com/admin/offchain-upload 返回 Freegment 管理员授权界面，未签名会话显示「此业务需要管理员授权」及 Connect TON，主 HTML 引用 /assets/main-BgfR_1eq.js；未取得 Cloudflare 部署 SHA/生产 JS 正文哈希，未进入根操作表单，不能凭匿名页面断言已完成签名后生产前端实机。根管理员需从商品中心刷新后选择「未上链资产上传」，按真实自有公开频道、群组、Bot 验证三类草稿；验证刷新、分类搜索、重复拒绝、撤销审计及已有非根账户不可访问/读取/保存；不输入 Bot Token、不输入私钥、不公开挂牌。若没有合适非根账户，记录未实测，不擅自创建员工。原正式频道与群组台账衔接及官网确权入口仅导航，仍须实际所有者核验。Bot 只登记待确权，不支持正式挂牌、交付。
- SMART-ACCESS 同步只读复核（按 launch RPC 实际版本、互斥拍卖与公开市场金额条件）：已核验固定价 NFT=1，版本0=1，正数合格挂牌=0，mode=root、public_share_enabled=true、deep_link_enabled=false。用户名截图只证明链上只读核验，不证明正数挂牌；管理员未上链登记不具备 NFT 精准链接资格。保持 Main Mini App 未配置的最后已知证据，不生成公开链接或改变开关；实际合格 NFT/配置与根试点实机仍待独立证据。不将本次草稿登记视为 SMART-ACCESS 完成。
- 仅新增独立私有登记增量，未修改生产现有商品、原频道/群组资产、订单、结算、交易放行开关、Edge、VPS、Secrets、BotFather 或并行代码；部署后群组交易仍 false。真实付款、成交、交付及自动退款关闭策略不变，P3.7/R4/R5 保留。等待根本人实机确认并只读核对脱敏记录后方结束该登记批次。

## 六项本人实机验收及受控登记批次结项（2026-12-18）
- 根管理员本人明确确认六项实机全部通过（频道、群组、Bot 登记、持续读取、重复/撤销、权限隔离）。57f2ef1e79baa22abee44fed1e39cb6e91d6e38e 为原生产证据文档单文件提交，结项前分支 HEAD 与之相同。089d3bc 的全部 push Actions 再核对 3/3 成功，前次已独立核查 8/8 Jobs。
- 生产脱敏独立读取：三类登记各1，均 active，总计3，三类各1 distinct creator；3条撤销字段一致，当前已撤销记录0。能够佐证三类持久登记，不能独立佐证本人报告的撤销操作（目前没有已撤销后台记录）、具体搜索、重复或非根设备动作。上述后者依本人实机确认和原隔离 CI 结项，不伪造生产撤销记录或账号。
- 新业务规则由本人明确提出：管理员授权经营/人工交付与普通客户所有权验证应独立，管理员无需以本人钱包/Telegram 所有者身份完成客户确权。管理员仍应依法拥有销售授权并明确承担人工交付责任；不可将未验证资料标记为已核验所有权、仿造 ID、取消客户权限隔离、越权处置他人资产或开启资金/交付路径。现有登记成功不等同于对外挂牌；本次登记批次按其原受控范围结项，后续新增独立人工发布候选，不自动公开这三条草稿。
- SMART-ACCESS 再核对：同原严格 launch 条件合格正数挂牌0、已核验固定价1（旧 v0），root、deep_link_enabled=false，群组交易=false。生产 listed manual 商品19（礼物无链地址16，资料标记 verified 的用户名2、号码1；后三项均仅大小写宽松原始地址匹配，均不符合严格小写 raw 格式），manual_listing_versions 行0、products 没有非内部触发器。此为实际挂牌版本缺口，不可通过修改旧版本/降低地址与版本要求解决。应独立修复真实管理员新挂牌准入及版本产生、确认实际资料和授权，禁止伪造旧记录；保持 Main Mini App 配置及公开放行待证据。不改变既有 P3.7/R4/R5、TON-only 以及付款、成交、交付、自动退款关闭策略。
