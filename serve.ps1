param(
  [int]$Port = 8080,
  [switch]$Lan
)

# Serve 越读 locally. Double-clicking index.html works too; a local server is
# needed for PWA installation / service-worker caching and for opening it on a
# phone in the same Wi-Fi network.

$ErrorActionPreference = "Stop"
$root = [System.IO.Path]::GetFullPath($PSScriptRoot)

function Show-Addresses {
  if ($Lan) {
    Write-Host "手机访问地址（电脑和手机连同一个 Wi-Fi）："
    Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
      Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" } |
      ForEach-Object { Write-Host "  http://$($_.IPAddress):$Port/" }
    Write-Host "如果 Windows 防火墙弹窗，请勾选「专用网络」并允许。"
  } else {
    Write-Host "越读 → http://localhost:$Port/"
  }
}

$python = Get-Command python -ErrorAction SilentlyContinue
if (-not $python) {
  $py = Get-Command py -ErrorAction SilentlyContinue
  if ($py) { $python = $py }
}
if ($python) {
  $bind = if ($Lan) { "0.0.0.0" } else { "127.0.0.1" }
  Show-Addresses
  & $python.Source -m http.server $Port --bind $bind --directory $root
  exit $LASTEXITCODE
}

$mime = @{
  ".html" = "text/html; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".js"   = "text/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".webmanifest" = "application/manifest+json"
  ".svg"  = "image/svg+xml"
  ".png"  = "image/png"
  ".mp3"  = "audio/mpeg"
  ".txt"  = "text/plain; charset=utf-8"
}

$prefix = if ($Lan) { "http://+:$Port/" } else { "http://localhost:$Port/" }
$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add($prefix)
try {
  $listener.Start()
} catch {
  Write-Host "无法启动局域网服务器。请安装 Python 后重试："
  Write-Host "  https://www.python.org/downloads/"
  Write-Host "或使用 -Lan 以外的本机模式。"
  throw
}
Show-Addresses
Write-Host "(Ctrl+C 停止)"

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  $res = $ctx.Response
  try {
    $path = [Uri]::UnescapeDataString($ctx.Request.Url.LocalPath).TrimStart("/")
    if ([string]::IsNullOrWhiteSpace($path)) { $path = "index.html" }
    $full = [System.IO.Path]::GetFullPath((Join-Path $root $path))
    if (-not $full.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $full -PathType Leaf)) {
      $res.StatusCode = 404
      $bytes = [Text.Encoding]::UTF8.GetBytes("Not found")
      $res.OutputStream.Write($bytes, 0, $bytes.Length)
      continue
    }
    $ext = [System.IO.Path]::GetExtension($full).ToLowerInvariant()
    $res.ContentType = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { "application/octet-stream" }
    $res.Headers["Cache-Control"] = "no-cache"
    $bytes = [System.IO.File]::ReadAllBytes($full)
    $res.ContentLength64 = $bytes.Length
    $res.OutputStream.Write($bytes, 0, $bytes.Length)
  } catch {
    $res.StatusCode = 500
  } finally {
    $res.OutputStream.Close()
  }
}
