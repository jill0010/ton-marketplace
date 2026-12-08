# 统一 V4 Ads 开发结案及生产预安装证据 — 2026-12-08

状态：开发及 CI 已通过，生产数据库和 Edge Functions 已安装；VPS 观察、真实资金验收及公开放行未完成。不得将本记录视为生产放行授权。

## GitHub 证据

- 867d76830dbcd79261c3f82ec3bda05a79d2fe21：固定广告位预订、扣费、展示，用户确认成功。
- 68e312e71507225c3e79c7671fb3f384f498045c：充值余额钱包签名转移，用户确认成功。
- 223719a280fca8bcfc4d28da902a330099a75d32：主网充值订单及原始交易核验，用户确认成功。
- 80ac2e2785008bd18182e75a37d81b36f564b414：CPC 初次 CI 失败；6c6e95fa301277b568730bc0c18600e45b3c1a88 修复 PostgreSQL 启动竞争后暴露 SQL 语法问题；80d34e335823f3004ca9de21f0bcd4117f40f80d 修复 CASE 表达式，[Frontend Build #48033420512](https://github.com/jill0010/ton-marketplace/actions/runs/48033420512) 成功。
- d9b6817607c2a47f2b4dea2810c9d02b347fcceb：原子化安装、重复安装拒绝、业务回归。[Frontend Build #48034147180](https://github.com/jill0010/ton-marketplace/actions/runs/48034147180) 成功（归档时再次查询）。
- 98e4acdd044ca34023d035f19301d09f1e8e4378：管理员同意复用原手续费钱包，独立 Ads 账本。

## 生产证据

项目 qmvvlkierfiogituccbo。已执行 install_unified_v4_ads_disabled 安装事务。2026-12-08 10:33 UTC 后通过 Supabase 连接直接复查：
```json
{"tables":16,"rls_tables":16,"public_table_grants":0,"public_rpc_grants":0,"accounts":0,"ledger":0,"deposits":0,"enabled":false,"desktop_cpc_nano":0,"mobile_cpc_nano":0,"fixed_daily_nano":0,"observer_ready":false}
```
函数列表独立复查：v4-ads-finality ACTIVE v1、v4-ads ACTIVE v1，两者 verify_jwt=false（函数内分别执行独立 proof token 校验与相应的认证/授权检查）。用户 VPS CLI 输出：8 项 Secrets set 成功；v4-ads-finality 2026-12-08 10:24:02 UTC、v4-ads 10:24:14 UTC 部署成功；所有 Ads 业务开关设置 false，收款地址配置为 0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7。Secret 值未读取，仅依据用户部署输出记录配置结果。

## VPS 与未完成事项

用户提供的终端输出：
```text
V4 OBSERVER NOT ACTIVE
LoadState=not-found
ActiveState=inactive
SubState=dead
UnitFileState=
ConditionResult=no
```
观察服务未安装；此前配置命令提前退出，未建立 Ads observer 心跳。V4 运行代码的旧 Marketplace 0:cc3972b1... 与统一候选 0:1236fb54... 不一致，需统一生产绑定后部署。不得使用旧地址盲目启动。
余项并入统一 V4 生产集成：配置独立 proof token 与 viewer key、接入观察服务、验证心跳、受控真实充值及签名转移、固定/CPC 扣费、管理员和多语言界面实际验收。钱包兼容性、迟到/异常充值处理及防刷有效性尚无生产证据。保持真实充值、计费和公开放行关闭；未执行实际资金交易。已归档不等于所有业务已上线。

参见 [安装与放行文档](V4_ADS_PRODUCTION_INSTALL.md)。
