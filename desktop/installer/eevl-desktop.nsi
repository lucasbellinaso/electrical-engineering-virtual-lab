; Windows installer of EEVL Desktop (D6). A thin wrapper around the signed release and its own installer:
; the release folder (runtime, packages, signed index and SHA256SUMS) is unpacked to a temporary folder and
; desktop/scripts/eevl-install.mjs, run by the Node inside the runtime, checks every file of it against the signatures
; with the keys of %ProgramData%\EEVL\trust before anything is installed. The keys are never in this installer:
; the IT staff puts the institution's public key there first (docs/EEVL-DESKTOP-D6.md). Then the installer adds the
; Start menu shortcut, the file associations (.evlm and .evlib open in FastSim) and the entry to uninstall.
; Silent, per machine: eevl-desktop-setup.exe /S [/D=C:\Program Files\EEVL]
; Built by desktop/scripts/build-installer.mjs (makensis, with RELEASE, VERSION and OUTFILE defined).
Unicode true
!ifndef RELEASE
  !error "RELEASE (the signed release folder with the Windows runtime) is required"
!endif
!define PRODUCT "EEVL Desktop"
!define RUNTIME "runtime-win32-x64"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\EEVL Desktop"

Name "${PRODUCT} ${VERSION}"
OutFile "${OUTFILE}"
InstallDir "$PROGRAMFILES64\EEVL"
RequestExecutionLevel admin
!ifdef FAST
  SetCompressor zlib   ; the tests: quicker to build, same contents
!else
  SetCompressor /SOLID lzma
!endif
ShowInstDetails show
ShowUninstDetails show

Page directory
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles

Section "EEVL Desktop"
  SetShellVarContext all   ; $APPDATA is then %ProgramData%
  ; The keys of the administrators: without them nothing can be checked, so nothing is installed.
  IfFileExists "$APPDATA\EEVL\trust\*.pem" +3 0
    MessageBox MB_ICONSTOP "No trusted key in $APPDATA\EEVL\trust. Install the public key of the institution there first (see docs/EEVL-DESKTOP-D6.md)." /SD IDOK
    Abort "No trusted key"
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\release"
  File /r "${RELEASE}\*"
  SetOutPath "$INSTDIR"
  ; The installer of the release checks the whole folder (signed SHA256SUMS: nothing changed, nothing added) and installs
  ; runtime and packages in one transaction (desktop/src/store.mjs).
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", t "1")i'
  nsExec::ExecToLog '"$PLUGINSDIR\release\packages\${RUNTIME}\eevl-desktop.exe" "$PLUGINSDIR\release\packages\${RUNTIME}\resources\app\scripts\eevl-install.mjs" install --from "$PLUGINSDIR\release" --to "$INSTDIR"'
  Pop $0
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", i 0)i'
  StrCmp $0 "0" +3 0
    MessageBox MB_ICONSTOP "The release could not be installed (code $0). Nothing was changed; the details are above." /SD IDOK
    Abort "Installation failed"
  RMDir /r "$PLUGINSDIR\release"

  WriteUninstaller "$INSTDIR\uninstall.exe"
  CreateShortcut "$SMPROGRAMS\${PRODUCT}.lnk" "$INSTDIR\runtime\eevl-desktop.exe"
  ; Models and libraries open in FastSim (desktop/src/host-rules.mjs FILE_TYPES).
  WriteRegStr HKLM "Software\Classes\.evlm" "" "EEVL.Model"
  WriteRegStr HKLM "Software\Classes\.evlib" "" "EEVL.Library"
  WriteRegStr HKLM "Software\Classes\EEVL.Model" "" "EEVL model"
  WriteRegStr HKLM "Software\Classes\EEVL.Model\shell\open\command" "" '"$INSTDIR\runtime\eevl-desktop.exe" "%1"'
  WriteRegStr HKLM "Software\Classes\EEVL.Library" "" "EEVL library"
  WriteRegStr HKLM "Software\Classes\EEVL.Library\shell\open\command" "" '"$INSTDIR\runtime\eevl-desktop.exe" "%1"'
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayName" "${PRODUCT}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "Publisher" "EEVL"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\runtime\eevl-desktop.exe"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKLM "${UNINSTALL_KEY}" "QuietUninstallString" '"$INSTDIR\uninstall.exe" /S'
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoRepair" 1
SectionEnd

; Uninstalling removes the program and the installed packages, never the projects or the users' data (they are in each
; user's profile), nor the administrators' keys and policy.
Section "Uninstall"
  SetShellVarContext all
  Delete "$SMPROGRAMS\${PRODUCT}.lnk"
  DeleteRegKey HKLM "Software\Classes\EEVL.Model"
  DeleteRegKey HKLM "Software\Classes\EEVL.Library"
  ReadRegStr $0 HKLM "Software\Classes\.evlm" ""
  StrCmp $0 "EEVL.Model" 0 +2
    DeleteRegKey HKLM "Software\Classes\.evlm"
  ReadRegStr $0 HKLM "Software\Classes\.evlib" ""
  StrCmp $0 "EEVL.Library" 0 +2
    DeleteRegKey HKLM "Software\Classes\.evlib"
  DeleteRegKey HKLM "${UNINSTALL_KEY}"
  RMDir /r "$INSTDIR\runtime"
  RMDir /r "$INSTDIR\runtime.prev"
  RMDir /r "$INSTDIR\store"
  Delete "$INSTDIR\install.lock"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
