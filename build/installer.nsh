!ifndef BUILD_UNINSTALLER
!ifdef APP_64
Var qurirecordUpdateNonce
Var qurirecordUpdateParent
Var qurirecordUpdateStage
Var qurirecordUpdateBackup
Var qurirecordUpdateSignal
Var qurirecordUpdateProcess

!macro customHeader
  VIAddVersionKey /LANG=1033 "QuriRecordUpdateProtocol" "QuriRecordStagedUpdate-3a187918d4f640939a87aa5bf14fe2da"

Function QuriRecordStageUpdate
  SetSilent silent

  # Validate the nonce before using it to name any file or directory.
  StrLen $0 $qurirecordUpdateNonce
  System::Call 'shlwapi::StrSpnW(w "$qurirecordUpdateNonce", w "0123456789abcdef") i.r1'
  ${If} $0 != 32
  ${OrIf} $1 != 32
    SetErrorLevel 2
    Quit
  ${EndIf}
  ${StdUtils.GetParameter} $qurirecordUpdateParent "qurirecord-parent" "0"
  ${StdUtils.GetParameter} $R6 "qurirecord-install-dir" ""
  ReadRegStr $R7 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
  ReadRegStr $R8 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${If} $R6 == ""
    SetErrorLevel 2
    Quit
  ${ElseIf} $R6 == $R7
    # Machine-wide staging must inherit the security of Program Files. Never
    # consume prepared files from a user-writable cache in an elevated process.
    ${GetParent} "$R7" $R9
    ${If} $R9 != "$PROGRAMFILES64"
      SetErrorLevel 81
      Quit
    ${EndIf}
    ${IfNot} ${UAC_IsAdmin}
      !insertmacro UAC_RunElevated
      ${If} $0 == 0
      ${AndIf} $1 == 1
        SetErrorLevel $2
      ${Else}
        SetErrorLevel $0
      ${EndIf}
      Quit
    ${EndIf}
    SetShellVarContext all
  ${ElseIf} $R6 == $R8
    SetShellVarContext current
  ${Else}
    SetErrorLevel 81
    Quit
  ${EndIf}

  StrCpy $INSTDIR $R6
  System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR") i.r0'
  IntOp $1 $0 & 0x400
  ${If} $0 == -1
  ${OrIf} $1 != 0
  ${OrIfNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    SetErrorLevel 81
    Quit
  ${EndIf}

  System::Call 'kernel32::OpenProcess(i 0x100000, i 0, i $qurirecordUpdateParent) p.s'
  Pop $qurirecordUpdateProcess
  ${If} $qurirecordUpdateProcess == 0
    SetErrorLevel 2
    Quit
  ${EndIf}
  StrCpy $qurirecordUpdateStage "$INSTDIR.qurirecord-next-$qurirecordUpdateNonce"
  StrCpy $qurirecordUpdateBackup "$INSTDIR.qurirecord-previous-$qurirecordUpdateNonce"
  StrCpy $qurirecordUpdateSignal "$EXEDIR\qurirecord-update-$qurirecordUpdateNonce"
  System::Call 'kernel32::GetFileAttributesW(w "$qurirecordUpdateStage") i.r0'
  ${If} $0 != -1
    SetErrorLevel 2
    Quit
  ${EndIf}

  InitPluginsDir
  ClearErrors
  CreateDirectory "$qurirecordUpdateStage"
  IfErrors qurirecordStageFailed
  SetOutPath "$qurirecordUpdateStage"
  !ifdef COMPRESS
    SetCompress off
  !endif
  File /oname=$PLUGINSDIR\app-64.${COMPRESSION_METHOD} "${APP_64}"
  !ifdef COMPRESS
    SetCompress "${COMPRESS}"
  !endif
  ClearErrors
  Nsis7z::Extract "$PLUGINSDIR\app-64.${COMPRESSION_METHOD}"
  IfErrors qurirecordStageFailed
  File "/oname=${UNINSTALL_FILENAME}" "${UNINSTALLER_OUT_FILE}"
  IfErrors qurirecordStageFailed
  IfFileExists "$qurirecordUpdateStage\${APP_EXECUTABLE_FILENAME}" 0 qurirecordStageFailed
  IfFileExists "$qurirecordUpdateStage\resources\app.asar" 0 qurirecordStageFailed

  SetOutPath "$TEMP"
  IfFileExists "$qurirecordUpdateSignal.cancel" qurirecordStageFailed
  ClearErrors
  FileOpen $0 "$qurirecordUpdateStage\.qurirecord-ready" w
  IfErrors qurirecordStageFailed
  FileClose $0

  # The app authorizes activation after rechecking its restart guard. The
  # installer itself waits for the original process to release its files.
  qurirecordWaitForActivation:
    IfFileExists "$qurirecordUpdateSignal.cancel" qurirecordStageFailed
    IfFileExists "$qurirecordUpdateSignal.activate" qurirecordWaitForExit
    System::Call 'kernel32::WaitForSingleObject(p $qurirecordUpdateProcess, i 250) i.r0'
    StrCmp $0 258 qurirecordWaitForActivation
    IfFileExists "$qurirecordUpdateSignal.cancel" qurirecordStageFailed
    IfFileExists "$qurirecordUpdateSignal.activate" qurirecordWaitForExit qurirecordStageFailed

  qurirecordWaitForExit:
    System::Call 'kernel32::WaitForSingleObject(p $qurirecordUpdateProcess, i 15000) i.r0'
    StrCmp $0 0 0 qurirecordStageFailed
    System::Call 'kernel32::CloseHandle(p $qurirecordUpdateProcess)'
    Delete "$qurirecordUpdateStage\.qurirecord-ready"

    StrCpy $2 0
  qurirecordMoveOld:
    ClearErrors
    Rename "$INSTDIR" "$qurirecordUpdateBackup"
    IfErrors 0 qurirecordActivate
    IntOp $2 $2 + 1
    IntCmp $2 32 qurirecordReopenOld 0 qurirecordReopenOld
    Sleep 250
    Goto qurirecordMoveOld

  qurirecordActivate:
    ClearErrors
    Rename "$qurirecordUpdateStage" "$INSTDIR"
    IfErrors qurirecordRollBack
    WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" DisplayVersion "${VERSION}"
    !ifdef ESTIMATED_SIZE
      WriteRegDWORD SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" EstimatedSize ${ESTIMATED_SIZE}
    !endif
    ${StdUtils.ExecShellAsUser} $0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "open" "--updated"
    SetShellVarContext current
    ${GetParent} "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}" $0
    CreateDirectory "$0"
    System::Call 'kernel32::CopyFileW(w "$EXEPATH", w "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}", i 0)i'
    RMDir /r "$qurirecordUpdateBackup"
    !insertmacro quitSuccess

  qurirecordRollBack:
    ClearErrors
    Rename "$qurirecordUpdateBackup" "$INSTDIR"
    IfErrors qurirecordStageFailed

  qurirecordReopenOld:
    ${StdUtils.ExecShellAsUser} $0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "open" ""

  qurirecordStageFailed:
    SetOutPath "$TEMP"
    RMDir /r "$qurirecordUpdateStage"
    SetErrorLevel 2
    Quit
FunctionEnd
!macroend
!endif
!endif

!macro customInit
  !ifndef BUILD_UNINSTALLER
    !ifdef APP_64
      ${StdUtils.GetParameter} $qurirecordUpdateNonce "qurirecord-stage" ""
      ${If} $qurirecordUpdateNonce != ""
        Call QuriRecordStageUpdate
      ${EndIf}
    !endif

    # Earlier QuriRecord updaters pass --updated without the /S switch.
    ${if} ${isUpdated}
      SetSilent silent
    ${endif}
  !endif
!macroend
