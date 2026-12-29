# SABYOR Platform Core على Windows (تجربة داخلية). لا يرسل أي سر لأي جهة؛ المفتاح يبقى في ملف على حاسوبك فقط.
# التشغيل: PowerShell عادي (بلا صلاحيات مدير):  powershell -ExecutionPolicy Bypass -File .\start-core.ps1
$ErrorActionPreference = "Stop"
$Root = "C:\sabyor-core"; $NodeVer = "22.12.0"; $Ref = "platform-core"; $ApiHost = "core.sabyor.com"; $Port = 8787
New-Item -ItemType Directory -Force -Path $Root | Out-Null; Set-Location $Root

# 1) Node محمول مع تحقق SHA256
$nodeDir = Join-Path $Root "node"
if (-not (Test-Path "$nodeDir\node.exe")) {
  $zip = "node-v$NodeVer-win-x64.zip"; $base = "https://nodejs.org/dist/v$NodeVer"
  Write-Host ">> تنزيل Node $NodeVer"
  Invoke-WebRequest "$base/$zip" -OutFile $zip
  $sums = (Invoke-WebRequest "$base/SHASUMS256.txt" -UseBasicParsing).Content
  $line = ($sums -split "`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ -like "* $zip" } | Select-Object -First 1)
  $want = ($line -split "\s+")[0].ToLower(); $got = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
  if ($want -ne $got) { throw "SHA256 غير مطابق لملف Node" }
  if (Test-Path $nodeDir) { Remove-Item $nodeDir -Recurse -Force }
  Expand-Archive $zip -DestinationPath $Root -Force; Rename-Item "node-v$NodeVer-win-x64" "node"; Remove-Item $zip
}
$node = "$nodeDir\node.exe"; & $node -v

# 2) الشيفرة (المستودع علني؛ تُستبدل كل مرة، والبيانات في data\ لا تُمس)
Write-Host ">> تنزيل الشيفرة ($Ref)"
$z = "app.zip"; Invoke-WebRequest "https://github.com/saberbalbouzi-ui/sabyor/archive/refs/heads/$Ref.zip" -OutFile $z
if (Test-Path "$Root\app") { Remove-Item "$Root\app" -Recurse -Force }
Expand-Archive $z -DestinationPath "$Root\_x" -Force; Move-Item (Get-ChildItem "$Root\_x" | Select-Object -First 1).FullName "$Root\app"; Remove-Item "$Root\_x" -Recurse -Force; Remove-Item $z

# 3) ملف الإعداد (يُنشأ مرة واحدة؛ المفتاح بإدخال مخفي)
$envFile = "$Root\core.env"
if (-not (Test-Path $envFile)) {
  Write-Host ">> الصق مفتاح الخدمة (secret) لمشروع SABYOR: Supabase ← المشروع qsbhblhzhjbyufnzqhqo ← Settings ← API Keys ← secret"
  $sec = Read-Host "EDGE_KEY" -AsSecureString
  $key = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
  if (-not $key -or $key.Length -lt 20) { throw "مفتاح غير صالح" }
  @(
    "SUPABASE_URL=https://qsbhblhzhjbyufnzqhqo.supabase.co",
    "EDGE_URL=https://qsbhblhzhjbyufnzqhqo.supabase.co",
    "EDGE_CONFIRM=qsbhblhzhjbyufnzqhqo",
    "EDGE_KEY=$key",
    "CORE_API_HOSTS=$ApiHost",
    "CORE_CORS_ORIGINS=https://sabyor.com",
    "CORE_PLATFORM_DOMAIN=sabyor.com",
    "CORE_DEFAULT_PLAN=pro",
    "AI_PROVIDER=local"
  ) | Set-Content -Encoding ASCII $envFile
  icacls $envFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
}
Get-Content $envFile | ForEach-Object { if ($_ -match "^([A-Z_]+)=(.*)$") { [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], "Process") } }
[Environment]::SetEnvironmentVariable("CORE_DATA_DIR", "$Root\data", "Process"); [Environment]::SetEnvironmentVariable("HOST", "127.0.0.1", "Process"); [Environment]::SetEnvironmentVariable("PORT", "$Port", "Process")

# 4) تشغيل Core (نافذة مخفية) + فحص ذاتي
Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $node } | Stop-Process -Force
$p = Start-Process -FilePath $node -ArgumentList "$Root\app\platform\core\bin\serve.mjs" -RedirectStandardOutput "$Root\core.log" -RedirectStandardError "$Root\core.err.log" -WindowStyle Hidden -PassThru
Start-Sleep -Seconds 6
$code = curl.exe -s -o NUL -w "%{http_code}" -H "Host: $ApiHost" "http://127.0.0.1:$Port/v1/projects"
if ($code -ne "401") { Write-Host "فشل الفحص الذاتي (HTTP $code). السجل:"; Get-Content "$Root\core.err.log" -Tail 25; Get-Content "$Root\core.log" -Tail 10; exit 1 }
Write-Host ">> Core يعمل محلياً (الفحص الذاتي 401 كما هو متوقع بلا رمز)"

# 5) cloudflared + النفق (يفتح المتصفح مرة لتسجيل الدخول واختيار نطاق sabyor.com)
$cf = "$Root\cloudflared.exe"
if (-not (Test-Path $cf)) { Invoke-WebRequest "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -OutFile $cf }
if (-not (Test-Path "$env:USERPROFILE\.cloudflared\cert.pem")) { & $cf tunnel login }
$exists = (& $cf tunnel list 2>$null) -match "sabyor-core"
if (-not $exists) { & $cf tunnel create sabyor-core }
& $cf tunnel route dns -f sabyor-core $ApiHost
Write-Host ">> النفق يعمل. اترك هذه النافذة مفتوحة. العنوان: https://$ApiHost  (أخبر Claude: النفق جاهز)"
& $cf tunnel run --url "http://127.0.0.1:$Port" sabyor-core
