@echo off
chcp 65001 >nul
start "" powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "D:\Tools\ProjectSpecTool\ProjectSpecTool.ps1"
