# Freegment V4 Ads 生产验收归档 — 2026-12-15

## 结论与范围

截至 2026-12-15 11:21 UTC 后的生产只读复核，广告翻译生成及受控自动发布、八语种 PC 实际展示、后台中文与原文对照、PC 固定位置、单一手机固定横幅、真实手机钱包 CPC、独立每日有效曝光上限、实际双广告轮播均取得验收证据。此归档不等同于全部 Ads 功能及全站所有 UI 文案已验收。Google 验证码问题仍待处理。

## 版本与回归

- 9b4ce13：Cloudflare 免费翻译 Worker；三工作流通过，生产限额函数安装。
- 6ea5f12：受控低风险自动发布；三工作流通过，生产 Ads Edge V59。
- e958b3c：198 项补充八语种 UI 文案、静默核验、RTL 品牌、手机单横幅、调度及数据库回归；Frontend Build 与 NFT auction isolated candidate 成功；Ads Edge V60 ACTIVE，部署文件逐一比对一致。
- 990a3d9：管理员轮播间隔数字输入修复；Frontend Build 与 NFT auction isolated candidate 成功。

## 数据库独立证据

广告 A：Discover beautiful gifts，0fa9017a-1ca9-482d-b893-f21aebbb7c51。
广告 B：Freegment NFT Marketplace，ab5e03b7-ab83-4d71-bf35-baf5d09715dd。

### 翻译
生产 translation_policy: enabled=true, auto_publish=true, revision=2。
广告 A 自动发布译文 8 条；自动发布审计 8 条。此前八语种实际客户端截图与管理员中文/英文原文截图均已由对话核验。Cloudflare 免费套餐受控核验通过；用户 VPS 日志证实真实翻译请求；六条日志合计约 9.5634 neurons，不代表全部消耗。自动发布仅限现有经过验证的低风险原译文组合，未知语义仍需人工审核。

### 真实 CPC
历史桌面匿名单笔（广告 B）：凭证及扣费 ID cb9bb96f-43b0-45b1-8a2a-c95ee708e6f5，desktop/L1/zh，guest=true，visible=true，clicked=true，1000000 nanoTON（0.001 TON）。
本次手机钱包单笔（广告 A）：凭证及扣费 ID 9b4182b7-4c66-4b72-9c8d-6a04e24c0334，mobile/mobile/en，wallet_verified=true；issued 2026-12-15 11:04:38.148858 UTC，visible 11:04:41.874459 UTC，clicked 11:05:08.956407 UTC，charged 1000000 nanoTON（0.001 TON）。当日手机统计 impressions=1, valid_clicks=1, invalid_clicks=0, spend_nano=1000000。初始累计及每日预算各 0.001 TON，扣费后 next_mobile_price=0, delivery_available=false, remaining_candidates=0。

### 独立曝光上限
2026-12-15 11:17 UTC 后首次复核：A 累计及每日预算各 0.002 TON，累计及当日消耗 0.001 TON，仍有 0.001 TON 预算，mobile_price=desktop_price=1000000 nanoTON，今日有效曝光=1，cap=1，delivery_available=false；B mobile_price=1000000，delivery_available=true。证明曝光上限可在预算充足时独立阻止候选进入实际投放（此前已部署 V60 对 delivery_available 非 true 的候选作排除）。生产 ads_confirm_view 同时按 campaign 行锁核验跨设备/语言 UTC 合计曝光。无人工生成凭证，无新增扣费。未单独在生产制造第二个超限曝光；CI 事务回归覆盖跨语言设备拒绝、手机钱包/匿名点击和重复扣费。

### 调度审计及最终状态
UTC 审计：A 10:53:03.894989 与 11:16:38.071435，R2/30秒/上限1；B 11:17:02.306871，自动/30秒/不限；A 11:19:14.278228，R2/30秒/上限2。
最终 A/B 均 approved、cpc_enabled=true、anonymous_cpc_enabled=false，每日/累计预算各 0.002 TON，累计扣费各 1 笔、0.001 TON，手机单价授权各 0.001 TON，当前中文 mobile_price 各 0.001 TON，delivery_available=true。A 今日曝光1，B 今日曝光0，联合轮播期间没有新增扣费。

## 真实浏览器人工验收（与数据库证据区分）
用户于 2026-12-15 11:21:57 UTC 确认四项全部成功，交互清单四项均勾选：
1. 手机端始终仅一个广告横幅。
2. A/B 自动交替展示。
3. 切换间隔不少于30秒。
4. 横幅位置固定，无需手动滑动。

此前 11:01 UTC PC/手机截图证实右侧广告及手机底部单横幅、无技术计费提示；R2 具体位置由数据库配置佐证（空广告位不占视觉高度）。八种语言截图证实实际译文切换。实际间隔来自人工观察，未记录独立逐帧计时或浏览器自动化轨迹。截图保存在原对话，本提交仅归档脱敏文字证据，不复制钱包、客户身份、密钥或原始截图。

## 验收后操作与未覆盖范围
两条测试广告仍有投放资格、各剩余 0.001 TON 累计预算；需由广告主在 Ads 页面停止测试投放，避免后续有效点击。未擅自修改生产费率、预算、授权或调度。本次档案不是全量本地化证明，也不是所有反作弊场景、生产手机匿名扣费、并发压力或即时撤回的全覆盖证明。后续 Google 验证码遗留问题处理后，再按既有 V4 主线归档 Ads 整体状态。
