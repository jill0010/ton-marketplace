# W04 可信签发者最简方案（待业主确认，不是签发许可）

## 1. 业主本人可否担任？

**可以作为拟定的项目许可证签发密钥持有人/签发者，前提是正式批准该信任根并维护实际独立责任。** 不需要增加 GitHub 或 ChatGPT 账号、付费 KMS 或新签发协议。此 Ed25519 密钥只签 W04 限定的一次性许可/投影，不是 TON 钱包私钥、根管理员密码或 Supabase 密钥。

业主能够安全保管密钥，不等于通过独立安全审核。角色 A 做公钥字节/指纹技术复核但不能自称独立审查 #89。签发者、实际执行者、独立验收/审核的分离要求不得由业主一人签给自己、执行后自验冒充满足；若业主还是既定实际执行者，须由业主明确安排符合原要求的独立签发/审核与执行责任主体，或保留真实激活 HOLD；不凭此文件改变原门禁。历史 permit-public.pem 已独立核验，但旧私钥未保留的记录不意味着新公钥自动可信。#89 独立安全审查继续 HOLD。

## 2. 本机生成与保存（以下为待批准的操作说明，本轮不运行）

在现有 Windows WSL Ubuntu 的 Linux 用户家目录（不在 Git 仓库、共享/同步目录或 /mnt/c）执行；先确认设备可信、磁盘加密与账户安全。使用现有 OpenSSL 3.x，不新增应用。不要把命令的口令改为参数、环境变量或文件；由本机交互输入独立高强度口令。安全地保存口令，与加密文件/备份分开。

```bash
(
set -euo pipefail
openssl version
umask 077
mkdir -m 700 "$HOME/w04-signer"
cd "$HOME/w04-signer"
test ! -e signer-private.encrypted.pem && test ! -e signer-public.pem
openssl genpkey -algorithm ED25519 | openssl pkcs8 -topk8 -v2 aes-256-cbc -iter 600000 -out signer-private.encrypted.pem
chmod 600 signer-private.encrypted.pem
openssl pkey -in signer-private.encrypted.pem -pubout -out signer-public.pem
openssl pkey -pubin -in signer-public.pem -outform DER | sha256sum
sha256sum signer-public.pem
)
```

未加密密钥只经本机进程管道直接进入 PKCS#8 加密，不打印、不写明文文件；600000 是本方案的加严迭代参数，不替代高强度独立口令。如目录已存在，停下检查文件，不覆盖旧密钥；可先只读检查 OpenSSL 版本，不实际生成密钥直到另批。加密私钥文件须为 ENCRYPTED PRIVATE KEY，不打印文件或私钥文本、不将私钥发送到聊天、GitHub、Cloudflare、Supabase 或任何服务。保留两份离线受保护加密副本（不同可靠介质，另处保管），口令单独安全保存；用每份加密备份在可信离线设备派生公钥到临时**公开**文件并比较相同 SPKI SHA-256，确认可恢复，不导出未加密私钥。若丢失或疑似泄露，立即 HOLD、单独批准新可信根与替换；非使用历史许可重放。

参考：[OpenSSL genpkey](https://docs.openssl.org/3.0/man1/openssl-genpkey/) · [OpenSSL PKCS#8](https://docs.openssl.org/3.0/man1/openssl-pkcs8/) · [OpenSSL pkey](https://docs.openssl.org/3.0/man1/openssl-pkey/)。

## 3. 最小独立指纹核验

- 业主提供 **仅公钥** signer-public.pem（可不是秘密）及独立可信渠道取得的 SPKI DER SHA256（另一个经认证渠道/持有者当面核对；不把与 PEM 同一消息内的自报 hash 叫独立身份认证）。
- A 使用现有 OpenSSL/Node crypto 对收到的 PEM 验证 Ed25519 类型，计算 PEM 文件 SHA256、标准 SPKI DER SHA256；人工独立核对后以同一 SPKI 提取原始32字节公钥并转为 canonical base64，供已有 proof capture config publicKey。不得使用测试公钥、旧公钥或任意新密钥冒充可信签发根。
- 独立责任人确认该公钥属于指定持有者、实际目标、允许范围及有效时间，业主另行明确批准新信任绑定（实际配置、制品 hash、许可签发与签名/部署分开批准）。不发送私钥、口令、助记词、OTP、原生 bearer 或真实签名挑战。
- 使用现有签发与验证方式；已签名精确许可、同一合法 private intent 的 8 字段 projection、原 verifier、正式目标验证及单次防重放不变。浏览器捕获仅检查签发 projection，不替代真实 TON Proof 密码学验证。#89 待独立安全审核，不复制、不绕过。

本轮结论：仅方案准备；未创建真实密钥、新信任绑定、签发、钱包操作、真实授权、部署或资金操作。实际签发者/独立责任安排未确认前仍 HOLD，普通商品开发并行。

## 4. 业主操作卡与独立责任（准备稿，尚未授权执行）

| 责任 | 拟定人员与交付物 | 何时停止 |
|---|---|---|
| 持钥和签发 | 业主本人拟保管。先确认可信电脑、磁盘加密、两份离线介质和独立口令保管位置。获准后按第 2 节操作，仅交付公钥 | 设备不可信、备份未验证、身份未核定，或需本人同时操作实际激活 |
| 技术复核 | 角色 A 复算公钥类型、PEM 与 SPKI 两种指纹，核对目标、版本与制品范围，提供差异记录 | 任一字节或指纹不符，不绑定。A 的开发自审不能解除 #89 |
| 实际执行 | 待业主指定与签发、验收分离的执行人，仅在另批的目标和一次性窗口执行，提交脱敏回执 | 无指定人员、授权不完整、目标或时限变化 |
| 独立安全审查与后验 | 待指定符合既有要求的独立责任人，核实签发人身份、独立渠道指纹、#89 审查结论及实际执行后的最小权限 | 未满足独立性或无证据，保持 HOLD。不得借用同一人多个会话替代 |

**业主当前仅需确认责任分配及设备准备情况。** 不必为准备工作新建账号。独立审查或执行人暂缺时，继续离线业务开发。生成、信任绑定、签发和真实执行分别审批。

获准生成后，逐份插入离线介质。先按第 2 节在可信设备上确认原始公钥的 SPKI DER SHA-256，再用以下命令从每份加密副本派生公钥指纹。输入的是本机文件路径和本机交互口令，不要把任何口令写入命令。只在管道全部成功后输出指纹。

```bash
(
  set -euo pipefail
  read -r -p '加密备份文件路径：' backup
  test -f "$backup"
  grep -qx -- '-----BEGIN ENCRYPTED PRIVATE KEY-----' "$backup"
  fingerprint="$(openssl pkey -in "$backup" -pubout -outform DER | sha256sum)"
  printf '%s\n' "${fingerprint%% *}"
)
```

两份恢复结果均须与原始指纹一致。备份恢复验证只证明能读取同一密钥。身份确认仍须通过已认证的另一渠道或当面将 64 位十六进制 SPKI 指纹逐位核对。单一聊天中的公钥和自报指纹无法完成此步骤。记录只保留公开指纹、核对日期、责任人和结果。无需上传任何加密副本。

管理端已分配 `w04-staging-admin.pages.dev`，仍零部署。独立证明入口为 `w04-staging-proof-capture.pages.dev`。两者用途分别核验，不允许以管理端来源签发钱包证明。不得将许可证密钥用于钱包、后端登录或支付。
