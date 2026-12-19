# W03-B2 — V3 固定价买家无签名付款意图的原子写入候选

- 主责 A；W03 #19；基线 `11dceec24bdf848c629ab3f3cead5850cf5fedfa`（PR #37，合并前及合并后 18 项门禁通过）。
- 范围：沿用 W03-A 只读事务和 W03-B1 真实 HTTP 候选；本次是**隔离数据库审查候选**，不将 SQL 放入迁移路径，不修改 HTTP handler、不连接生产、不部署、不放行。旧 S09 原始表和 R6 已验收成果保持不变。

## 原子写入边界

仅在已完成可信服务端 JWT 签名/claims、钱包证明及 V3 release/链上 getter/挂牌核验的调用方之后，使用同一个 READ COMMITTED 事务检查匿名 actor、精确原生 session ID 与 AAL、JWT 和 session 时效、canonical wallet ID/地址/网络、精确 proof revision（含微秒）/expiry，及完整 catalog 快照；不信任浏览器自报。严格限制 V3 主网固定价 escrow username/number/gift、TON 存储币种、原有 reserve、uint64 product ID、精确 nano 价格及 query ID。拒绝其他 chain version、V4、拍卖、人工/官方商品、非原生币与自买；地址采用 canonical raw 或有效主网 friendly CRC。

锁顺序：actor NO KEY UPDATE → session SHARE → wallet identity NO KEY UPDATE → proof SHARE → catalog SHARE → 最近匹配 intent SHARE（不锁 order、不读写 receipt）。actor 与 canonical wallet 串行化同 actor/同钱包，保护最近 10 分钟（既有 B1 窗口）的同 catalog 或同 marketplace+chain product 重复意图；唯一可恢复 prior 必须精确相同且仍 prepared、未绑定、未观察、deadline 有效；其他 prior 或多笔均无 ID 地拒绝。新建/恢复前检查 wall clock，actor 或 wallet 最近新建数量达 5 则不增加新意图。不同独立买家不商业预留挂牌。新 query ID 冲突拒绝；若 INSERT 等待唯一索引锁后已过期，子事务回滚该行，绝不清除历史意图。相反，合法写事务先于撤销提交，保留原无签名行，后续失效凭证不能恢复它。此方案不是跨库、链上或无限期去重，也不证明任何一笔付款；没有改变历史定价或运营规则。

## ACL 与隔离

`w03_buyer_write_review.prepare_unsigned` 为固定空 search_path 的 SECURITY DEFINER，拥有者为 NOLOGIN / NOBYPASSRLS / NOINHERIT 最小列权限角色；锁所需 UPDATE 仅指定列且 RLS WITH CHECK(false)。仅能 INSERT prepared 未绑定、未观察行，无 UPDATE 状态、DELETE、订单/收据 ACL；service_role 可执行入口，anon/authenticated 不得调用，地址 helper 不公开。全部结果 maySign=false, mayBroadcast=false，拒绝结果无意图/订单/外部标识。只在 CI 的本地 disposable clone `w03_buyer_write_<12hex>` 安装，Python 环境护栏限候选 PR/push 及固定 loopback PostgreSQL service，抛弃继承的 libpq override；最后销毁 clone 和临时角色。保留 W03-A 的原始测试及 rollback 行为。

## 验收指令

候选必跑工作流 `wallet-identity-audit.yml` 已有 canonical-wallet DB job 新增：
`python3 tests/r5-revocation-candidate/w03-fixed-buyer-atomic-write.py`
- SQL ACL / 真实负向写操作；精确地址、session、AAL、token、proof revision/expiry、身份、快照、价格、deadline；不允许 stale REPEATABLE READ。
- 原生 logout/AAL 变化/微秒 reproof/商品变更先提交；凭证在 catalog 锁等待中失效；唯一索引 INSERT 等待期间过期并回滚。
- 真正双连接通过 pg_blocking_pids 确认阻塞，不靠睡眠假定并发；并发同 actor 恢复同一行、同 wallet 跨 actor 不回传他人 ID、独立买家不互相预留、近期限流/恢复、目录别名、撤销反向时序、钱包切换；历史订单未 verified、收据未变、observed intent 未变。

CI 运行链接/实际结果和审查在 PR、Issue #19 上按最终 head 记录；本文不凭空宣称通过。

## 后续阻断

1. 必须验证实际 Supabase auth/session 与 catalog 列、类型、精度、ACL/RLS、FK、触发器、索引和实际撤销/锁顺序一致；本候选使用原迁移 + 合成 auth/catalog，不证明生产物理一致。
2. 实际 API 仍为 B1 分步路径（现存 service_role 可直接写表），须经 schema 审查、正式版本化迁移和严格受控服务入口接线并实测真实集成后才可主张端到端原子写入；不得把候选函数、合成 session 数据或角色直接部署。补充链上 catalog 别名/历史保留、跨路径限流、超时与锁冲突策略复核。
3. W03-A 的原子状态读接线、V4 签名路径及 B3/后续按 #19 领取；签名/广播/支付/退款/结算/最终性、生产权限和经营放行均不在此 PR。根管理员与员工交付权限尚未整体验收。已有 8 NO_GO、12 项实际物理 not_run 状态不变；同账号 review 不代表独立审核。
4. 回退：未部署，独立 PR 不合并或候选上经审查 revert；无需数据库/资金回滚。

