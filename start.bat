@echo off
echo Starting Kaira ERP...
start "KAIRA Backend :5000" cmd /k "cd /d %~dp0backend && npm run dev"
timeout /t 3 /nobreak >nul
start "KAIRA Frontend :5173" cmd /k "cd /d %~dp0client && npm run dev"
timeout /t 4 /nobreak >nul
start http://localhost:5173
