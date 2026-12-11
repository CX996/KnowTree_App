# 构建并打包免安装 ZIP：knowtree-local.exe + WebView2Loader.dll + 使用说明
# 用法（在 apps/local 下）：
#   powershell -ExecutionPolicy Bypass -File scripts/package.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/package.ps1 -SkipBuild
param(
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'

$localDir = Split-Path -Parent $PSScriptRoot
$repoRoot = Split-Path -Parent (Split-Path -Parent $localDir)
$releaseDir = 'E:\DevTools\cargo-target\release'
$exePath = Join-Path $releaseDir 'knowtree-local.exe'
$dllPath = Join-Path $releaseDir 'WebView2Loader.dll'

if (-not $SkipBuild) {
    Push-Location $localDir
    try {
        corepack pnpm desktop:build:gnu
        if ($LASTEXITCODE -ne 0) { throw '桌面版构建失败' }
    }
    finally {
        Pop-Location
    }
}

foreach ($file in @($exePath, $dllPath)) {
    if (-not (Test-Path $file)) { throw "缺少构建产物：$file" }
}

$packageJson = Get-Content (Join-Path $localDir 'package.json') -Raw -Encoding utf8 | ConvertFrom-Json
$version = $packageJson.version
$name = "KnowTree-$version-win-x64"
$artifactsDir = Join-Path $repoRoot 'artifacts'
$stageDir = Join-Path $artifactsDir $name
$zipPath = Join-Path $artifactsDir "$name.zip"

if (Test-Path $stageDir) { Remove-Item $stageDir -Recurse -Force }
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
New-Item -ItemType Directory -Path $stageDir -Force | Out-Null

Copy-Item $exePath (Join-Path $stageDir 'knowtree-local.exe')
Copy-Item $dllPath (Join-Path $stageDir 'WebView2Loader.dll')

$usage = @"
知树 $version · 免安装版

使用方法
1. 解压整个文件夹到固定目录（例如 D:\KnowTree\）。
2. 双击 knowtree-local.exe 运行；WebView2Loader.dll 必须和 exe 放在一起。
3. 数据默认保存在 %APPDATA%\com.knowtree.local\knowtree.sqlite3。
   可在“设置 → 数据与备份”更改数据目录并导出备份。

升级方法
1. 在“设置 → 关于”填写内网更新清单地址（latest.json），点“检查更新”。
2. 有新版本时，用默认浏览器下载更新包。
3. 退出知树（托盘 → 退出），备份旧目录和数据目录。
4. 解压新包，覆盖 exe 和 dll；数据库不会被覆盖。

说明
- 本版本不自动安装更新，也不会静默上传任何数据。
- 升级前请保留旧版本目录，并备份数据目录。
"@
Set-Content -Path (Join-Path $stageDir '使用说明.txt') -Value $usage -Encoding utf8

Compress-Archive -Path $stageDir -DestinationPath $zipPath -CompressionLevel Optimal
$sha256 = (Get-FileHash $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()

Write-Output "已生成：$zipPath"
Write-Output "SHA-256：$sha256"
Write-Output ''
Write-Output '把安装包和校验值一起放到内网；latest.json 的 url 指向该 ZIP，sha256 填上面的值。'
