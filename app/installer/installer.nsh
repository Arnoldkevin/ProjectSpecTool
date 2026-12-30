; 在卸载旧版本之前，把旧安装目录里的 DemoProjects 移到用户数据目录。
; customCheckAppRunning 在关闭旧程序之后、uninstallOldVersion 之前执行。

!include "LogicLib.nsh"
!include "getProcessInfo.nsh"
Var pid

!macro pstRescueDemo SRC
  Push "${SRC}"
  Call pstRescueDemo
!macroend

!ifndef BUILD_UNINSTALLER
Function pstRescueDemo
  Exch $R0
  Push $R1
  Push $R2
  Push $R3
  Push $R4

  ${If} $R0 != ""
  ${AndIf} ${FileExists} "$R0\DemoProjects\*.*"
    StrCpy $R0 "$R0\DemoProjects"
    ; 始终写入当前用户的 AppData
    ReadEnvStr $R1 APPDATA
    StrCpy $R1 "$R1\项目规范助手"
    CreateDirectory "$R1"
    StrCpy $R2 "$R1\demo-projects-legacy"
    StrCpy $R3 0
    ${DoWhile} ${FileExists} "$R2\*.*"
      IntOp $R3 $R3 + 1
      StrCpy $R2 "$R1\demo-projects-legacy-$R3"
    ${Loop}

    ClearErrors
    Rename "$R0" "$R2"
    ${If} ${Errors}
      ; 跨盘时 Rename 会失败，改为复制。失败则中止安装，避免旧卸载程序删掉数据。
      CreateDirectory "$R2"
      nsExec::ExecToStack '"$SYSDIR\robocopy.exe" "$R0" "$R2" /E /COPY:DAT /DCOPY:T /R:2 /W:1 /NFL /NDL /NJH /NJS'
      Pop $R3
      Pop $R4
      ${If} $R3 == "error"
      ${OrIf} $R3 >= 8
        RMDir /r "$R2"
        MessageBox MB_OK|MB_ICONSTOP "无法备份示例项目目录：$R0$\r$\n安装已取消，请手动备份该目录后重试。" /SD IDOK
        SetErrorLevel 2
        Quit
      ${EndIf}
      RMDir /r "$R0"
    ${EndIf}

    ClearErrors
    FileOpen $R4 "$R2.origin" w
    ${IfNot} ${Errors}
      FileWriteUTF16LE /BOM $R4 "$R0"
      FileClose $R4
    ${EndIf}
    ClearErrors
  ${EndIf}

  Pop $R4
  Pop $R3
  Pop $R2
  Pop $R1
  Pop $R0
FunctionEnd
!endif

!macro customCheckAppRunning
  ; electron-builder 26 的 _CHECK_APP_RUNNING 依赖这一步，自定义宏里需要自己调用
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro _CHECK_APP_RUNNING
  !ifndef BUILD_UNINSTALLER
    ReadRegStr $R5 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
    !insertmacro pstRescueDemo "$R5"
    ReadRegStr $R5 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
    !insertmacro pstRescueDemo "$R5"
    !insertmacro pstRescueDemo "$INSTDIR"
  !endif
!macroend
