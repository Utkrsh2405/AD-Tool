# Starts the portable PostgreSQL and Redis (no administrator needed), then the app.
$ErrorActionPreference = "Stop"
$rt = Join-Path $env:USERPROFILE "ad-tool-runtime"
Set-Location (Split-Path $PSScriptRoot -Parent)
$node = Get-ChildItem $rt -Directory -Filter "node-*" | Select-Object -First 1
$env:PATH = "$($node.FullName);$env:PATH"
$pg = Join-Path $rt "pgsql\bin"
$data = Join-Path $rt "pg-data"
if (-not (Test-Path (Join-Path $data "PG_VERSION"))) {
  $pw = Join-Path $rt "pw.tmp"
  "adpilot" | Set-Content $pw -Encoding ascii
  & "$pg\initdb.exe" -D $data -U adpilot -A scram-sha-256 --pwfile=$pw -E UTF8
  Remove-Item $pw
}
& "$pg\pg_isready.exe" -h 127.0.0.1 -p 5432 -q
if ($LASTEXITCODE -ne 0) {
  Start-Process "$pg\pg_ctl.exe" -ArgumentList "start -D `"$data`" -l `"$rt\pg.log`" -o `"-h 127.0.0.1 -p 5432`"" -WindowStyle Hidden
  do { Start-Sleep 1; & "$pg\pg_isready.exe" -h 127.0.0.1 -p 5432 -q } while ($LASTEXITCODE -ne 0)
}
$env:PGPASSWORD = "adpilot"
if (-not (& "$pg\psql.exe" -h 127.0.0.1 -U adpilot -d postgres -tAc "select 1 from pg_database where datname='adpilot'")) {
  & "$pg\createdb.exe" -h 127.0.0.1 -U adpilot adpilot
}
if (-not (Get-NetTCPConnection -LocalPort 6379 -State Listen -ErrorAction SilentlyContinue)) {
  $redis = Get-ChildItem "$rt\redis" -Recurse -Filter redis-server.exe | Select-Object -First 1
  New-Item -ItemType Directory -Force "$rt\redis-data" | Out-Null
  Start-Process $redis.FullName -ArgumentList "--bind 127.0.0.1 --port 6379 --appendonly yes" -WorkingDirectory "$rt\redis-data" -WindowStyle Hidden
}
npm run setup
if ($LASTEXITCODE -ne 0) { exit 1 }
npm run dev -- -H 127.0.0.1
