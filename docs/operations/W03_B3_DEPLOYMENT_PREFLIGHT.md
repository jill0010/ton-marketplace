# W03-B3-Deployment-Preflight — 托管数据库迁移权限兼容性预审

角色 A / Issue [#19](https://github.com/jill0010/ton-marketplace/issues/19)。2026-12-20。候选基线 `68febe570f855817043421657e269676efd634e8`，PR #41 已合并后 [push CI 50528068021](https://github.com/jill0010/ton-marketplace/actions/runs/50528068021) 19/19 成功；[native 测试 155908213272](https://github.com/jill0010/ton-marketplace/actions/runs/50528068021/job/155908213272) 记录本地安装主体失败回滚与管理员安装后 native Auth / RPC / HTTP 联调。

**此 PR 只定义公开代码基线的预审方法、兼容设计和验收条件，不披露任何实际云环境的项目标识、连接主体、ACL、数据库版本、结构、迁移历史、部署清单或诊断输出。** 托管安装尚未获得批准；W03 整体未结项。主分支、既有迁移文件、运行时接口、生产钱包/资金配置和放行门禁不改动。保留已有候选验收与 R6 门禁。

## 1. 只读预审方法

在另行确认隔离且授权的非生产项目上，操作者可以手动使用 [只读目录检查](W03_B3_DEPLOYMENT_PREFLIGHT_CATALOG.sql)。该脚本仅基于公开仓库中的目标角色、schema、表和函数，加上 PostgreSQL / Supabase 官方文档中的通用角色名称，执行 SELECT 系统目录；不读取用户、订单、JWT、密钥或连接字符串，不执行写入、授权或角色切换。不作为迁移或自动 CI 步骤。运行前验证目标并尽可能使用只读事务，禁止将实际输出提交到公开仓库；缺失对象不能视为通过。

请在受限的内部记录中核实：
- 实际安装主体、PostgreSQL 版本和角色创建规则；有效角色 membership 和 SET/INHERIT/ADMIN 选项。
- 原生 Auth schema/table/column 的有效权限、grant option、owner 与 RLS；行锁所需权限。
- 应用 schema/对象 owner、前置表与字段、主键约束和迁移历史的完整性；既有目标角色和函数是否冲突。
- 项目和凭据隔离、独立部署身份、测试回调以及云端 HTTP/RPC 验收计划。
- 未获得明示批准，不执行 staging 或 production 的迁移、权限变更或真实资金操作。

## 2. 公开源码与官方文档所揭示的潜在阻塞

| 编号 | 需验证项 | 影响 |
|---|---|---|
| D1 | 应用基础 schema、相关关系与迁移历史 | 现有 writer/reader 安装前置必须成立 |
| D2 | 受管 Auth schema 使用权限能否转授 | 自建角色直接使用 Auth 可能受平台限制 |
| D3 | Auth 表 SELECT/UPDATE(id) 转授及 owner policy 权限 | 行锁需要实际 UPDATE 权限，CREATEROLE 不能替代 grant option 或 table owner |
| D4 | PG17 自建角色与函数 owner 转移 | 角色创建默认 membership 不必然具备 SET，目标 owner 还需函数 schema CREATE；本地既有 CI 已包含受限主体安装失败证据 |
| D5 | 完整隔离 staging、迁移账本、API 联调 | 独立环境和完整物理验收是云安装前的必要条件 |

公开基线中的两个相关迁移：
- `supabase/migrations/20261220020000_w03_v3_atomic_unsigned_purchase_intent.sql`
- `supabase/migrations/20261220030000_w03_v3_atomic_order_status_snapshot.sql`

禁止把本地高权限夹具安装方式直接迁到托管云，禁止提升平台受管角色、接管 Auth ownership、关闭 RLS、扩大客户端 ACL、把完整业务 RPC 换成高权限 definer 或盲目执行 db push / migration repair。

## 3. 推荐路线（设计、尚未实现）

**优先：W03-B3-Managed-Compatibility，在独立任务分支和一次性 native Supabase runner 内实现并审查。** 依据 Supabase 官方 KB 的受管 Auth 访问建议，在受控应用 private schema 内验证极窄、由已获必要原生权限的安装主体拥有的 SECURITY DEFINER native admission helper。只有经隔离实验确认实际底层 SELECT/UPDATE(id) 权限，才可测试这个设计。高权限 owner 必须只用于最小 Auth 访问，绝不能拥有完整业务 RPC。

### 3.1 权限和原子性边界

- 两个逻辑 helper（各自仅供 writer/reader 调用）：固定有类型参数，精确匹配 actor UUID / native session UUID / AAL / token expiry；只读原生 auth.users、auth.sessions，返回 admission bool 与原生 not_after（为 NULL 的合法语义保留）。沿用 writer actor FOR NO KEY UPDATE、reader actor FOR SHARE，然后 exact session FOR SHARE；不使用 NOWAIT/SKIP LOCKED，不换成仅 JWT 或镜像身份，不在外部 HTTP 或另事务完成锁。锁一直持有到调用方外层事务提交/回滚；不执行实际 UPDATE/INSERT/DELETE、动态 SQL、链请求、签名或资金转账。要求固定 search_path='' 和 schema-qualified 名称、VOLATILE，严格输入/失败返回语义；锁后再检查 token expiry，随后沿原 actor → session → wallet → proof → intent → order/progress/receipt 锁顺序，保持原有每次最终校验与失败关闭。不得仅因为官方推荐应用 advisory lock 就替换真实 Auth 锁：GoTrue 的注销不保证获取应用锁，不能维持已验收的注销/reproof 原子性。
- helper 位于不暴露到 Data API 的应用 schema；与 owner/ACL 创建在同一事务，REVOKE PUBLIC/anon/authenticated/service_role/authenticator 等间接可调用入口，只允许相应 NOLOGIN / NOSUPERUSER / NOBYPASSRLS / NOINHERIT 专用主体的 USAGE+EXECUTE；保留互相隔离、可达性检查、防默认 ACL 泄漏。不能以 current_user 的值直接判断调用者（definer 内是 postgres）；入口能力仅来自精确 ACL、固定函数输入和外层已验收 service-only actor binding，不采信用户可编辑 metadata 或客户端声明。
- 业务 writer/reader 仍以各自权限执行，不直接拥有 auth schema 的 USAGE/表 SELECT/UPDATE，删除的是未来兼容版本对受管 Auth 对象的直接授权/策略依赖，而非旧文件或真实 Auth 策略；保留对应用 wallet/proof/catalog/intent/order/receipt 的列级权限、restrictive lock-only RLS、unsigned-only 插入、token/session 精确绑定、uint64 文本精度、历史命名空间和 finality fail-closed。任何额外权限/缺失权限（包括 grant 警告）均失败完整回滚。
- 单独解决 D4：在原生 PG17 受限 postgres 安装路径进行一次性、应用域范围角色 owner 转移设计。验证 PG17 创建角色时 bootstrap ADMIN-only membership 的实际状态；如需临时 SET/CREATE，仅限本次事务、仅新建两个 W03 NOLOGIN 角色、仅应用 schema，创建和转移后显式移除临时可 SET/INHERIT 的授权及 CREATE，核查实际 membership/ACL；不可假设删除 bootstrap-owned ADMIN membership 可行（PG17 对原始 grantor 有限制）。保留必要的可管理性不等于允许 application runtime 设置角色；不能移除或修改任何既有角色/权限，也不能把 postgres/admin 角色授给业务主体。若无法在无持久权限扩大下闭合，整个事务失败，不合并兼容实现。
- **迁移账本不能伪造**：旧 47 个迁移文件原样保留。新兼容实现需明确 legacy 原迁移只用于本地验收历史还是适用其真实物理环境，以及 managed-only 版本和原始版本在不同环境的作用范围、互斥安装、正/负前置和 rollback。原 migration history 缺失的云库不能靠追加一个“修复后续版本”跳过前面会失败的文件；先另行评审兼容安装包/明确前置与已应用版本映射。禁止改旧时间戳、标记未执行迁移已执行、repair 或无差别 push。若当前库已有同名角色/函数/索引或部分状态，停止审查而非采用或覆盖。
- 备选：由 Supabase 官方支持确认是否有平台认可、最小权限的原生 Auth 访问方式，另行验证并独立审批。若 helper 的锁行为、升级兼容或安全性不能通过实验，保留阻塞；不请求/冒用 provider superuser 密钥，不改平台托管 Auth 所有者或规则。

## 4. 后续验收门禁（不得以本文件/CI 成功替代）

| 阶段 | 通过条件 | 当前 |
|---|---|---|
| A 真实只读证据 | 目录探针在经授权的隔离项目成功，内部记录确认权限和依赖，无业务数据读取或云写入 | 须私下审阅记录 |
| B 受限安装验证 | Native PG17/GoTrue/PostgREST 一次性隔离 runner，以和目标托管环境权限等价的受限角色成功安装兼容版本；不依赖 superuser 完成实际安装（superuser 只可初始化测试镜像以匹配目标平台实际 ACL）。两版本角色转移/ACL 可验证，出错后角色/函数/索引/权限/行无残留；不存在多余 grant warnings；保持原 47 migrations CI evidence。 | NOT RUN |
| C Auth 原子化 | 真实 Auth 登录/注销，与 native Auth user/session rows 的真实锁竞争，writer/no-key-update、reader/share 分别测试；注销先赢则拒绝/无新增行，调用先赢则注销等待；token expiry during wait、session ID/AAL/actor 不匹配、同 wallet 不同 actor、同 expiry reproof、session 删除及 jwt stale、非匿名与跨历史命名空间；不得出现 TOCTOU 或隐式 fallback。 | NOT RUN（新路线） |
| D 最小权限与功能 | 新 helper 对 PUBLIC/anon/authenticated/service_role/authenticator 及错误专用角色均不可达，正确角色仅能调用固定函数；direct Auth schema/table/locking grants 不扩张，owner/super/BYPASSRLS/LOGIN/CREATEROLE/角色成员资格、search_path/default ACL、无动态 SQL/DDL/DML、无残留 CREATE/SET/INHERIT、应用 RLS restrictive update 阻断真实写操作；现有采购/订单/回执、并发 recovery、uint64、原子 snapshot、fail-closed、无其他行变更等 19 项候选 CI 补充同类 provider-restricted tests；实际原生 auth 路径压力与锁超时/死锁回归。 | NOT RUN（新路线） |
| E Staging 基础与隔离 | 明确完整 schema 底座来源、完整迁移物理/历史差异，独立测试数据与 project-scoped/部署身份、独立环境凭据/回调/功能绑定、无生产 key、address/signer、无真实链连接；经另行审批的明确 migration allowlist/版本映射及回滚清单，先对独立 disposable staging 做非资金测试。不得把部分历史视为完整候选基础。 | BLOCKED |
| F 云端物理安装/接口联调 | 独立批准后，仅隔离 staging：只读审查 owner/ACL 与全依赖列/约束/trigger/unique/FK/版本，按独立 reviewed plan 执行；验证迁移历史/最小 ACL 及实际 Edge gateway + 真正 purchase HTTP + reader RPC、签名/回执来源/运行时权限/隔离，不调用生产 pin 进行测试。实际云物理与独立安全审查另行执行。 | BLOCKED |
| G 生产放行 | W13/W14、现有 R6 8 NO_GO /12 physical not_run、独立责任主体、用户明确授权及可逆运行方案全部满足。 | NO-GO |

**回退边界：** 当前 PR 只有文档/目录查询，不含运行时或迁移变更，因此可以不合并或通过独立回退 PR 撤销，无云端回退动作。未来候选兼容安装必须入同一事务，失败即 rollback；已提交但未放行若需撤回，先冻结新交易接口/核对在途与回滚依赖，按独立批准的路径仅回退该版本自建对象，保留已验收原路径、交易历史和盘点，不能盲目 DROP CASCADE、不删除 real order/receipt、不更改 Auth managed objects。回退本身也需真实独立环境验证。

## 5. 官方参考（2026-12-20 核查）

- [Supabase hosted auth schema custom role permission limitations](https://supabase.com/kb/troubleshooting/permission-errors-when-granting-custom-roles-access-to-the-auth-schema-9e32e7)（2026-11-04 更新）：解释 Auth schema 使用权限不能转授，支持窄 definer 访问，并提醒锁 Auth rows 的潜在影响。
- [Supabase platform permissions](https://supabase.com/docs/guides/platform/permissions) / [roles and superuser restrictions](https://supabase.com/docs/guides/database/postgres/roles-superuser)：尊重受管组件所有者与平台超管隔离。
- [PG17 role attributes](https://www.postgresql.org/docs/17/role-attributes.html) / [ALTER FUNCTION](https://www.postgresql.org/docs/17/sql-alterfunction.html) / [GRANT](https://www.postgresql.org/docs/17/sql-grant.html)：默认创建者角色 membership、所有权切换和 grant option 约束。
- [PG17 row security](https://www.postgresql.org/docs/17/ddl-rowsecurity.html) / [privileges](https://www.postgresql.org/docs/17/ddl-priv.html)：table owner policy 权限和 locking SELECT 所需 UPDATE 权限。
- [Supabase managing environments](https://supabase.com/docs/guides/deployment/managing-environments) / [CLI v3 changelog](https://supabase.com/changelog/supabase-cli-v3)：真实独立项目与迁移历史管理；CLI v3 本地默认/hosted 确认不能代替本项目显式安全门禁。不启用自动部署。

此公开文档不包含真实环境执行记录，不能以文档合并替代任何云端物理验收或放行。
