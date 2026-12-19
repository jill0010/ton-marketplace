# W03-B1 — 固定买家 HTTP 身份连续性与迟到响应防护（候选）
 
工作项 #19，角色 A；候选基线 `d8c67918d551a4f8b5c8444017ca576a91d508a3`（PR #36，最终 PR CI 50515919771 18/18；合并 tree 与验收 head 完全一致）。W03-A 原子只读回归仍保持；本批是 W03-B 首个可独立验收的提交，不代表 W03-B 或 W03 全部结项。

## 实现与范围

- 复用 R6-E 历史源 `0907a22c6ded1e7518b0bc235b141709c84b117e` 中两个实际 Mainnet 固定价买家 API handler factory 与原 Deno.serve 入口：订单状态只读、购买意图。原业务配置、chain version、订单元组与大整数、V3/S09 release、V4 control/checkout 关闭、签名、独立 finality 及不重复支付保护保留。未新增真实资金执行权限。
- 共享 `fixed-buyer-wallet.ts`：只接受原 bearer 对应的服务端 getUser/getClaims、匿名客户 actor UUID、Native session UUID、AAL、未过期 JWT、精确 canonical mainnet wallet UUID/地址与原始 proof verified_at（保留微秒）/expiry。无 legacy fallback；同一 HTTP 请求每次 observation 的 tuple 必须一致；补充可信时钟与 token expiry 的安全整数验证、expiry 纳入 tuple。
- 订单状态 found/not-found 之前再观察身份；不认同一钱包地址为自动拥有订单权限、不将只读结果当成付款最终性。购买意图在既有 release/quote、prior recovery、插入前以及插入成功后复查；如果等待中的意图写入后身份变化，则拒绝返回 intent/query ID；保留已写 row 供原有保守链上恢复，绝不自行删除或重试付款。对于 V4 不可把 intent 响应当作可支付开关。
- 这仍是多次观察的 HTTP fence：getUser/getClaims 与 canonical proof 并不原子锁定 auth.sessions、intent、order、receipt。W03-B2 需设计真实 native session 锁定和独立原子写契约，验证 revoked native session（即使 JWT 尚未过期）及与原子写竞态；W03-A 的只读 review object 不安装、不调用。原子性和资金真实性不应由 HTTP fence 代替。
- 当前仅 V3/V4 Mainnet 固定价相关 buyer APIs；普通商品类型、客户 UI/Mini App/后台/Bot、员工授权和官方商品付款/交付未改。E 其余前端调用者/页面作用域、V2/testnet、native channel/group、unsupported Bot/native gift 后续验收；B/C 仍只读。

## 来源与回归

| 路径 | R6-E 原 blob / 整合方式 |
| --- | --- |
| marketplace-v3-mainnet-order-status/index.ts | 8b186e50c858d7b86529bb4e2b9f8355a753a1ff 原样 |
| marketplace-v3-mainnet-order-status/handler.ts | ae54eb15d49e415636c3b5784c86e52514c7b8e1 原样 |
| marketplace-v3-mainnet-purchase-intent/index.ts | f5215c5cd1b468ec2dbfd167b180420b64df6c04 原样 |
| marketplace-v3-mainnet-purchase-intent/handler.ts | 9bed522e34171b6edd165ceb8df1556e3abb1adb 原样 |
| _shared/fixed-buyer-wallet.ts | 9a67b8bf8bc7d186689f3ebc83927814e971ffca + 补充 exact token expiry |
| _shared/fixed-buyer-http_test.ts | 1f95802b4ceecc27a24c926d514cfc28e49cd0f9 + 两项合成 HTTP 回归 |

现有 R6 offline job 使用冻结 D lock 缓存和 type-check 新 handler、status entrypoint，离线执行 12 个真实 handler fixture 测试；既有 V4 candidate workflow 已检查带正式 signer 的 purchase entrypoint，继续使用既有 candidate lock。源码 assertions 随实现移到 handler 而非删除；新验证两个正式入口接同一实际 handler。既有 V4 admin_reobserve 自 #36 基线已经存在，其旧静态模式列表仅列 3 项导致基线 44/45，按实际仅 root + legacyRootAccess + AAL2 + audit 的狭义路径增加断言，不变更 observer 实现或权限。

本地 Node 直接执行两份完整 source tests 46/46 成功；TypeScript parser 和 YAML 语法通过。真实 Deno type-check/fixture + 全部候选 CI 以本 PR Actions 为准；本地未运行 Deno。未运行任何真实服务、交易、签名或部署。若出错只撤销此 PR 路径；无生产 DB/配置回滚。独立审计、R6/R7–R9、8 NO_GO、12 physical not_run 不变，需后续付费/生产审批，不自动放行。

