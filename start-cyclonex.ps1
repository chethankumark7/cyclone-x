$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$state=Join-Path $PSScriptRoot '.cx-runtime.json'
if(Test-Path $state){throw 'Run stop-cyclonex.ps1 to clear the previous session first.'}
function Find-CyclonePort([int]$port) {
  while($port -lt 65535){
    $probe=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,$port)
    try {$probe.Start();return $port} catch {$port++} finally {$probe.Stop()}
  }
  throw 'No loopback port available'
}
$web=Find-CyclonePort 3000
$api=Find-CyclonePort 8000
$env:BACKEND_URL="http://127.0.0.1:$api"
$env:CYCLONEX_CORS_ORIGINS="http://localhost:$web,http://127.0.0.1:$web"
$env:OMP_NUM_THREADS='2'
$env:MKL_NUM_THREADS='2'
$env:NEXT_TELEMETRY_DISABLED='1'
$python=Join-Path $PSScriptRoot 'backend\.venv\Scripts\python.exe'
if(!(Test-Path $python)){python -m venv backend\.venv; & $python -m pip install -r backend\requirements.txt; if($LASTEXITCODE){throw 'Python install failed'}}
Push-Location frontend
try {
 if(!(Test-Path node_modules\next)){npm.cmd ci; if($LASTEXITCODE){throw 'npm ci failed'}}
 if(!(Test-Path .next\BUILD_ID) -or $api -ne 8000 -or !(Select-String -SimpleMatch $env:BACKEND_URL .next\routes-manifest.json -Quiet)){npm.cmd run build; if($LASTEXITCODE){throw 'Build failed'}}
} finally {Pop-Location}
$services=@()
function Start-CycloneService($exe,$params,$dir,$name){
 $proc=Start-Process -WindowStyle Hidden -FilePath $exe -WorkingDirectory (Join-Path $PSScriptRoot $dir) -ArgumentList $params -PassThru -RedirectStandardError "$PSScriptRoot\.cx-$name.err" -RedirectStandardOutput "$PSScriptRoot\.cx-$name.log"
 $script:services+=@([pscustomobject]@{id=$proc.Id;stamp=$proc.StartTime.ToUniversalTime().Ticks.ToString();name=$proc.ProcessName})
 ConvertTo-Json -InputObject $script:services | Set-Content -LiteralPath $state
}
Start-CycloneService $python "-m uvicorn app.main:app --host 127.0.0.1 --port $api" backend api
Start-CycloneService (Get-Command node.exe).Source "node_modules/next/dist/bin/next start -H 127.0.0.1 -p $web" frontend web
foreach($url in @("http://localhost:$api/health","http://localhost:$api/docs","http://localhost:$web/","http://localhost:$web/api/py/health")){
 $ok=$false
 for($i=0;$i -lt 25;$i++){
  try{ $ok=(Invoke-WebRequest -UseBasicParsing $url -TimeoutSec 4).StatusCode -eq 200; if($ok){break} }catch{Start-Sleep -Seconds 1}
 }
 if(!$ok){throw "Failed $url. See .cx-*.err"}
 Write-Output "OK $url"
}
