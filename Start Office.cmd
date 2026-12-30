@echo off
title Office Kuli
cd /d "%~dp0"
start "" http://127.0.0.1:4317
node server.mjs
pause
