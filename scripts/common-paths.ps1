# 共享路径解析：工程内路径一律相对脚本位置推导，机器级覆盖走环境变量，不写死盘符。
# 用法（各脚本顶部）： . (Join-Path $PSScriptRoot 'common-paths.ps1')

function Get-ProjectRoot {
    param([string]$ScriptRoot)
    return (Split-Path -Parent $ScriptRoot)
}

# android-app/local.properties 是工程内唯一的 SDK 位置事实源（已 gitignore，随机器走）
function Get-AndroidSdkFromLocalProperties {
    param([string]$ProjectRoot)
    $lp = Join-Path (Join-Path $ProjectRoot 'android-app') 'local.properties'
    if (-not (Test-Path $lp)) { return $null }
    $line = Get-Content -Path $lp -Encoding UTF8 |
        Where-Object { $_ -match '^\s*sdk\.dir\s*=' } |
        Select-Object -First 1
    if (-not $line) { return $null }
    # .properties 转义：\\ -> \ ，\: -> :
    return ((($line -split '=', 2)[1]).Trim() -replace '\\\\', '\' -replace '\\:', ':')
}

# Android 环境根目录：其下平铺 sdk / jdk17 / gradle-8.9
function Resolve-AndroidRoot {
    param([string]$ProjectRoot, [string]$Override)
    if ($Override) { return $Override }
    if ($env:ANDROID_ROOT) { return $env:ANDROID_ROOT }
    $sdk = Get-AndroidSdkFromLocalProperties $ProjectRoot
    if ($sdk) { return (Split-Path -Parent $sdk) }
    foreach ($v in @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT)) {
        if ($v) { return (Split-Path -Parent $v) }
    }
    throw ("无法确定 Android 环境根目录：请设置 ANDROID_ROOT，或用 -AndroidRoot 指定（其下应有 sdk\platform-tools\adb.exe）。工程根：{0}" -f $ProjectRoot)
}

# Node 环境根目录：工具链属于机器环境，绝不落在工作空间内。
# 解析顺序：显式 -Override → NODE_ROOT 环境变量 → config.local.json 的 runtime.node_root
# （与 java_home / gradle 同一套机器级覆盖机制）。三处都未配置时直接报错，
# 而不是把 80MB 的 Node 下载进 release\toolchain —— 那样工作空间会随构建变大，
# 也违背「工具链公共目录共用」的既定约定（GRADLE_USER_HOME / npm_config_cache 同理）。
function Resolve-NodeRoot {
    param([string]$ProjectRoot, [string]$Override)
    if ($Override) { return $Override }
    if ($env:NODE_ROOT) { return $env:NODE_ROOT }
    $localCfg = Join-Path $ProjectRoot 'scripts\config.local.json'
    if (Test-Path $localCfg) {
        try {
            $nodeRoot = (Get-Content -Raw -Encoding UTF8 $localCfg | ConvertFrom-Json).runtime.node_root
            if ($nodeRoot) { return [System.Environment]::ExpandEnvironmentVariables($nodeRoot) }
        } catch { }
    }
    throw ("无法确定 Node 工具链目录：请在 scripts\config.local.json 的 runtime.node_root 指定" +
        "（例：D:\code\Data_node\node，与其他项目共用），或设置 NODE_ROOT 环境变量。" +
        "不要把工具链放进工程目录。工程根：{0}" -f $ProjectRoot)
}
