@echo off
chcp 65001 >nul
set "TOOL_DIR=%~dp0"
if exist "%TOOL_DIR%项目规范助手.exe" (
    start "" "%TOOL_DIR%项目规范助手.exe" %*
) else (
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%TOOL_DIR%ProjectSpecTool.ps1" %*
)
