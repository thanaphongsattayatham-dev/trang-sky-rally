@echo off
cd /d "%~dp0"
echo Trang Sky Rally - 4G/5G
set "PORT=8767"
echo Open http://127.0.0.1:8767/tv.html and wait for "4G/5G ready".
echo Keep this window open while playing. Press Ctrl+C to stop.
node -e "fetch('http://127.0.0.1:8767/api/info').then(r=>r.json()).then(x=>process.exit(x.mobileMode?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 (
  start "" "http://127.0.0.1:8767/tv.html"
  exit /b 0
)
start "" /b node -e "setTimeout(()=>require('child_process').exec('start http://127.0.0.1:8767/tv.html'),1000)"
node server.js --mobile
if errorlevel 1 pause
