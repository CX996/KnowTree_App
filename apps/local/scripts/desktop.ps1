# 知树桌面版构建/开发脚本（GNU 工具链，工具链与缓存均在 E 盘）。
param(
    [ValidateSet('build', 'dev')]
    [string]$Mode = 'build'
)

$ErrorActionPreference = 'Stop'

# 本机用户级代理指向未运行的 127.0.0.1:7890，会让 cargo / pnpm 拉取依赖时卡住。
foreach ($name in 'HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy') {
    $value = [Environment]::GetEnvironmentVariable($name)
    if ($value -and $value -match '^https?://(127\.0\.0\.1|localhost):7890/?$') {
        Set-Item -Path "Env:$name" -Value ''
    }
}

$devTools = 'E:\DevTools'
$msysBin = Join-Path $devTools 'msys64\mingw64\bin'
$cargoBin = Join-Path $devTools 'cargo\bin'

if (-not (Test-Path (Join-Path $cargoBin 'cargo.exe'))) {
    throw "未找到 cargo：$cargoBin"
}
if (-not (Test-Path (Join-Path $msysBin 'gcc.exe'))) {
    throw "未找到 MinGW gcc：$msysBin"
}

$env:RUSTUP_HOME = Join-Path $devTools 'rustup'
$env:CARGO_HOME = Join-Path $devTools 'cargo'
$env:RUSTUP_TOOLCHAIN = 'stable-x86_64-pc-windows-gnu'
$env:PATH = "$msysBin;$cargoBin;$env:PATH"

$appDir = Split-Path -Parent $PSScriptRoot
Set-Location $appDir

$manifest = Join-Path $appDir 'src-tauri\Cargo.toml'
# cargo metadata 输出 UTF-8；Windows PowerShell 5.1 默认按 ANSI 解码，
# 中文路径会让 JSON 里的反斜杠错位，导致 ConvertFrom-Json 失败。
$previousEncoding = [Console]::OutputEncoding
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
    $metadata = cargo metadata --no-deps --format-version 1 --manifest-path $manifest | ConvertFrom-Json
}
finally {
    [Console]::OutputEncoding = $previousEncoding
}
$targetDir = $metadata.target_directory

# GNU 构建动态链接 WebView2Loader.dll，必须与 exe 放在同一目录。
function Copy-WebView2Loader([string]$Destination) {
    $loader = Get-ChildItem (Join-Path $env:CARGO_HOME 'registry\src') -Recurse -Filter 'WebView2Loader.dll' -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -match 'webview2-com-sys[^\\]*\\x64\\WebView2Loader\.dll$' } |
        Select-Object -First 1
    if (-not $loader) {
        throw '找不到 WebView2Loader.dll（webview2-com-sys 缓存缺失）'
    }
    New-Item -ItemType Directory -Force $Destination | Out-Null
    Copy-Item $loader.FullName $Destination -Force
}

if ($Mode -eq 'dev') {
    Copy-WebView2Loader (Join-Path $targetDir 'debug')
    corepack pnpm desktop:dev
    exit $LASTEXITCODE
}

corepack pnpm desktop:build
if ($LASTEXITCODE -ne 0) {
    throw "desktop:build 失败（退出码 $LASTEXITCODE）"
}
Copy-WebView2Loader (Join-Path $targetDir 'release')

"桌面版已生成：$(Join-Path $targetDir 'release\knowtree-local.exe')"
