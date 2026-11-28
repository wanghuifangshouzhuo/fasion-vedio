param([ValidateRange(1024, 65535)][int]$Port = 8765)

$ErrorActionPreference = 'Stop'
$url = "http://127.0.0.1:$Port/"
$python = (Get-Command python.exe).Source
$logFolder = Join-Path (Split-Path -Parent $PSScriptRoot) 'output/fashion-workbench'
New-Item -ItemType Directory -Path $logFolder -Force | Out-Null

function Test-Workbench {
    try {
        $status = curl.exe --noproxy '*' --max-time 2 --silent --fail "${url}api/config" | ConvertFrom-Json
        return $status.skill -eq 'fashion-video'
    }
    catch {
        return $false
    }
}

if (-not (Test-Workbench)) {
    $process = Start-Process -FilePath $python -ArgumentList @('-X', 'utf8', 'server.py', '--port', $Port) `
        -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $logFolder "server-$Port.stdout.log") `
        -RedirectStandardError (Join-Path $logFolder "server-$Port.stderr.log")

    for ($attempt = 0; $attempt -lt 18; $attempt++) {
        if (Test-Workbench) { break }
        if ($process.HasExited) { break }
        Start-Sleep -Milliseconds 300
    }
    if (-not (Test-Workbench)) { throw "Fashion Video could not start. Check $logFolder/server-$Port.stderr.log" }
}

Start-Process $url
