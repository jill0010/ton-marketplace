# Run locally from contracts/marketplace; never put wallet secrets in GitHub Actions.
$ErrorActionPreference = "Stop"
Set-Location (Resolve-Path (Join-Path $PSScriptRoot ".."))
$env:V3_MAINNET_DEPLOYER_ADDRESS = "UQC51Xiy-okgW170o0wlY-Ykb1Zh4HkXQIlcItQFISnVAx1-"
$env:PLATFORM_TREASURY_ADDRESS = "UQATKVTTzg0hlcAd1gBQlvB6JrTMRigfJwd2hsykaSUD17vC"
$required = @("V3_VALIDATOR_0_PUBLIC_KEY","V3_VALIDATOR_1_PUBLIC_KEY","V3_VALIDATOR_2_PUBLIC_KEY")
foreach ($name in $required) {
  $value = [Environment]::GetEnvironmentVariable($name, "Process")
  if ([string]::IsNullOrWhiteSpace($value) -or $value -notmatch '^[0-9]+$') {
    throw "$name missing or invalid. Derive three distinct validator public keys locally before deployment."
  }
}
if ((@($required | ForEach-Object { [Environment]::GetEnvironmentVariable($_, "Process") } | Select-Object -Unique)).Count -ne 3) {
  throw "Validator public keys must be distinct."
}
$nonce = [Environment]::GetEnvironmentVariable("V3_MAINNET_DEPLOYMENT_NONCE", "Process")
if ([string]::IsNullOrWhiteSpace($nonce) -or $nonce -notmatch '^[0-9]+$') {
  throw "V3_MAINNET_DEPLOYMENT_NONCE must be explicitly set to the nonce in the successful offline StateInit release artifact."
}
$nonceNumber = [System.Numerics.BigInteger]::Parse($nonce)
if ($nonceNumber -le [System.Numerics.BigInteger]::Zero -or $nonceNumber -ge [System.Numerics.BigInteger]::Parse("9223372036854775807")) {
  throw "V3_MAINNET_DEPLOYMENT_NONCE is outside the allowed positive int64 range."
}
if (-not (Get-Command acton -ErrorAction SilentlyContinue)) { throw "Acton CLI not installed." }
# Pin the release to the completed, read-only F04 candidate (run 47267299893).
# This checks the exact public StateInit inputs and code before ANY wallet prompt.
if ($nonce -ne "20261204") {
  throw "Deployment nonce differs from the verified S09 F04 candidate; stop and regenerate release evidence."
}
& acton build
if ($LASTEXITCODE -ne 0) { throw "Production contract build failed; deployment prohibited." }
$offlineState = (& acton script scripts/s08-f04-stateinit-offline.tolk | Out-String)
if ($LASTEXITCODE -ne 0) { throw "Offline StateInit generation failed; deployment prohibited." }
$offlineHashes = (& acton script scripts/s08-f04-code-hashes.tolk | Out-String)
if ($LASTEXITCODE -ne 0) { throw "Offline code hash generation failed; deployment prohibited." }
$expectedState = [ordered]@{
  "F04_NETWORK_GLOBAL_ID" = "-239"
  "F04_THRESHOLD" = "3"
  "F04_MARKETPLACE_ADDRESS" = "kQC9chsygXr4YaiUPxBns3uvdBY1lP4eB0Zmp-IYHSaM-KSN"
  "F04_ESCROW_ADDRESS" = "kQBct_bRwO4FW5ZDLuDoxvWMqjG95fxG-LAzkPI_tDqZvDIm"
  "F04_VERIFIER_ADDRESS" = "kQBvoIfWSPGFbISEmxNjjm6qANKi__DyQLsleSfYnnTwiHxC"
  "F04_COORDINATOR_ADDRESS" = "kQA9cJDiE1zSJUt25RAYPpzXALxtnHFSzwKN3kwtwJBRLhxg"
  "F04_MARKETPLACE_STATEINIT_HASH" = "56822347941003988064377720934967431589654160363520844506875107012277278372301"
  "F04_ESCROW_STATEINIT_HASH" = "49768246675767815221161304595277379274519564416722188156287046922546993245842"
  "F04_VERIFIER_STATEINIT_HASH" = "84651079558735984346368824106147997597989915800928439325905480429170172027704"
  "F04_COORDINATOR_STATEINIT_HASH" = "97416839266701238270428771017003463216968249620369135756033836880457577241109"
  "F04_RELEASE_GATE" = "NO_GO"
}
$expectedHashes = [ordered]@{
  "F04_MARKETPLACE_CODE_HASH" = "26627352222305905159086835524661221931333597152472415367313533650397962669720"
  "F04_ESCROW_CODE_HASH" = "81598614757632845067695927561143533301816638303328283688424659201933137039160"
  "F04_COORDINATOR_CODE_HASH" = "44220659510891585772478722253445660487247566930339294759940906561629100657154"
  "F04_VAULT_CODE_HASH" = "107625309043853252011306698445185137821770107715334319494179553030855435418703"
  "F04_VERIFIER_CODE_HASH" = "48554242493581306809943871609685410612388248846918929602271324865431812983630"
}
foreach ($entry in $expectedState.GetEnumerator()) {
  $pattern = "(?m)^" + [regex]::Escape($entry.Key + ": " + $entry.Value) + "\s*$"
  if ($offlineState -notmatch $pattern) { throw "Candidate StateInit mismatch: $($entry.Key). Mainnet deployment prohibited." }
}
foreach ($entry in $expectedHashes.GetEnumerator()) {
  $pattern = "(?m)^" + [regex]::Escape($entry.Key + ": " + $entry.Value) + "\s*$"
  if ($offlineHashes -notmatch $pattern) { throw "Candidate bytecode mismatch: $($entry.Key). Mainnet deployment prohibited." }
}
Write-Host "Verified S09 offline release candidate, nonce 20261204 and all four StateInit addresses. No transaction sent."
# F04 printed kQ... test-only friendly encodings; these are not deployable mainnet
# addresses. Match raw account identities on-chain after explicit authorization.
Write-Host "MAINNET -239; deployer $env:V3_MAINNET_DEPLOYER_ADDRESS; treasury $env:PLATFORM_TREASURY_ADDRESS"
Write-Host "This will send REAL mainnet deployment transactions and incur TON fees."
$approval = Read-Host 'Type DEPLOY MAINNET to start TonConnect signing'
if ($approval -cne 'DEPLOY MAINNET') { throw "Deployment cancelled; no deployment command started." }
# Pass the verified account identities to the actual deployment script.
$env:V3_EXPECTED_MARKETPLACE_ADDRESS = $expectedState["F04_MARKETPLACE_ADDRESS"]
$env:V3_EXPECTED_ESCROW_ADDRESS = $expectedState["F04_ESCROW_ADDRESS"]
$env:V3_EXPECTED_VERIFIER_ADDRESS = $expectedState["F04_VERIFIER_ADDRESS"]
$env:V3_EXPECTED_COORDINATOR_ADDRESS = $expectedState["F04_COORDINATOR_ADDRESS"]
$env:V3_MAINNET_DEPLOY_APPROVED = "true"
acton script scripts/deploy-v3-mainnet.tolk --net mainnet --tonconnect
if ($LASTEXITCODE -ne 0) { throw "Deployment script failed (exit $LASTEXITCODE). Inspect on-chain state before retrying." }
