$ErrorActionPreference='Stop'
$state=Join-Path $PSScriptRoot '.cx-runtime.json'
if(!(Test-Path -LiteralPath $state)){return}
foreach($item in (Get-Content -Raw -LiteralPath $state | ConvertFrom-Json)){
 $proc=Get-Process -Id $item.id -ErrorAction SilentlyContinue
 if(!$proc){continue}
 if($proc.StartTime.ToUniversalTime().Ticks.ToString() -ne $item.stamp -or $proc.ProcessName -ne $item.name){continue}
 $cmd=(Get-CimInstance Win32_Process -Filter "ProcessId=$($proc.Id)").CommandLine
 if($cmd -notmatch 'uvicorn app\.main:app --host 127\.0\.0\.1|node_modules/next/dist/bin/next start -H 127\.0\.0\.1'){throw "Unexpected command for $($proc.Id)"}
 taskkill.exe /PID $proc.Id /T /F
 if($LASTEXITCODE){throw 'Shutdown failed'}
}
Remove-Item -LiteralPath $state
