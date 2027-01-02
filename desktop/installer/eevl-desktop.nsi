; Windows installer of EEVL Desktop (D6). A thin wrapper around the signed release and its own installer:
; the release folder (runtime, packages, signed index and SHA256SUMS) is unpacked to a temporary folder and
; desktop/scripts/eevl-install.mjs, run by the Node inside the runtime, checks every file of it against the signatures
; with the keys of %ProgramData%\EEVL\trust before anything is installed. That check does not authenticate this .exe
; itself, which runs with administrator rights before it: the .exe is checked first, outside, against the signed list of
; its release (docs/EEVL-DESKTOP-D6-RELEASE.md). The keys are never in this installer: the IT staff puts the
; institution's public key there first. Then the installer adds the Start menu shortcut, the file associations (.evlm and
; .evlib open in FastSim; /NOASSOC leaves them out, and an association another program owns is kept) and the entry to
; uninstall. Silent, per machine: eevl-desktop-setup-win32-x64.exe /S [/NOASSOC] [/D=C:\Program Files\EEVL]
; Built by desktop/scripts/build-installer.mjs (makensis, with RELEASE, VERSION, OUTFILE and ARCH defined). ARCH arm64
; (D9): the ARM64 runtime, installed only on an ARM64 Windows; the x64 one also runs there, under Windows' emulation.
Unicode true
!ifndef RELEASE
  !error "RELEASE (the signed release folder with the Windows runtime) is required"
!endif
!include "FileFunc.nsh"
!include "x64.nsh"
!ifndef ARCH
  !define ARCH "x64"
!endif
!define PRODUCT "EEVL Desktop"
!define RUNTIME "runtime-win32-${ARCH}"
!if "${ARCH}" == "arm64"
  !define OTHER_ARCH "x64"
!else
  !define OTHER_ARCH "arm64"
!endif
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

; An association: the extension's default program if no other program owns it, otherwise only "Open with".
!macro ASSOCIATE EXT PROGID DESCRIPTION
  WriteRegStr HKLM "Software\Classes\${PROGID}" "" "${DESCRIPTION}"
  WriteRegStr HKLM "Software\Classes\${PROGID}\shell\open\command" "" '"$INSTDIR\runtime\eevl-desktop.exe" "%1"'
  WriteRegStr HKLM "Software\Classes\${EXT}\OpenWithProgids" "${PROGID}" ""
  ReadRegStr $1 HKLM "Software\Classes\${EXT}" ""
  StrCmp $1 "" 0 +2
    WriteRegStr HKLM "Software\Classes\${EXT}" "" "${PROGID}"
!macroend
; Only what this installer wrote goes: another program's association and the extension's other entries stay.
!macro UNASSOCIATE EXT PROGID
  DeleteRegKey HKLM "Software\Classes\${PROGID}"
  DeleteRegValue HKLM "Software\Classes\${EXT}\OpenWithProgids" "${PROGID}"
  DeleteRegKey /ifempty HKLM "Software\Classes\${EXT}\OpenWithProgids"
  ReadRegStr $1 HKLM "Software\Classes\${EXT}" ""
  StrCmp $1 "${PROGID}" 0 +2
    DeleteRegValue HKLM "Software\Classes\${EXT}" ""
  DeleteRegKey /ifempty HKLM "Software\Classes\${EXT}"
!macroend

Section "EEVL Desktop"
  SetShellVarContext all   ; $APPDATA is then %ProgramData%
  !if "${ARCH}" == "arm64"
    ${IfNot} ${IsNativeARM64}
      MessageBox MB_ICONSTOP "This installer is for Windows on ARM64. Use eevl-desktop-setup-win32-x64.exe on this computer." /SD IDOK
      Abort "Not an ARM64 Windows"
    ${EndIf}
  !else
    ${IfNot} ${RunningX64}
      MessageBox MB_ICONSTOP "EEVL Desktop needs a 64-bit Windows." /SD IDOK
      Abort "Not a 64-bit Windows"
    ${EndIf}
  !endif
  SetRegView 64            ; the installer is a 32-bit program: without this, HKLM\Software goes to WOW6432Node
  ; One architecture per computer: changing between x64 and ARM64 is uninstalling one and installing the other. The
  ; uninstall entry names the architecture (every released installer writes it: none was released before D9).
  ReadRegStr $1 HKLM "${UNINSTALL_KEY}" "Architecture"
  StrCmp $1 "${OTHER_ARCH}" 0 archOk
    MessageBox MB_ICONSTOP "EEVL Desktop for ${OTHER_ARCH} is installed on this computer. Uninstall it first, then install this one (${ARCH})." /SD IDOK
    Abort "EEVL Desktop for another architecture is installed"
  archOk:
  ; The keys of the administrators: without them nothing can be checked, so nothing is installed.
  IfFileExists "$APPDATA\EEVL\trust\*.pem" +3 0
    MessageBox MB_ICONSTOP "No trusted key in $APPDATA\EEVL\trust. Install the public key of the institution there first (see docs/EEVL-DESKTOP-D6-RELEASE.md)." /SD IDOK
    Abort "No trusted key"
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\release"
  File /r "${RELEASE}\*"
  SetOutPath "$INSTDIR"
  ; The installer of the release checks the whole folder (signed SHA256SUMS: nothing changed, nothing added) and installs
  ; runtime and packages in one transaction (desktop/src/store.mjs). With EEVL open, the runtime cannot be replaced: the
  ; transaction is undone and nothing changes.
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", t "1")i'
  nsExec::ExecToLog '"$PLUGINSDIR\release\packages\${RUNTIME}\eevl-desktop.exe" "$PLUGINSDIR\release\packages\${RUNTIME}\resources\app\scripts\eevl-install.mjs" install --from "$PLUGINSDIR\release" --to "$INSTDIR"'
  Pop $0
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", i 0)i'
  StrCmp $0 "0" +3 0
    MessageBox MB_ICONSTOP "The release could not be installed (code $0); if EEVL Desktop is open, close it and try again. Nothing was changed; the details are above." /SD IDOK
    Abort "Installation failed"
  RMDir /r "$PLUGINSDIR\release"

  WriteUninstaller "$INSTDIR\uninstall.exe"
  CreateShortcut "$SMPROGRAMS\${PRODUCT}.lnk" "$INSTDIR\runtime\eevl-desktop.exe"
  ; Models and libraries open in FastSim (desktop/src/host-rules.mjs FILE_TYPES), unless the IT staff chose /NOASSOC.
  ${GetParameters} $2
  ClearErrors
  ${GetOptions} $2 "/NOASSOC" $3
  IfErrors 0 skipAssociations
    !insertmacro ASSOCIATE ".evlm" "EEVL.Model" "EEVL model"
    !insertmacro ASSOCIATE ".evlib" "EEVL.Library" "EEVL library"
  skipAssociations:
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayName" "${PRODUCT}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "Publisher" "EEVL"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\runtime\eevl-desktop.exe"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "Architecture" "${ARCH}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKLM "${UNINSTALL_KEY}" "QuietUninstallString" '"$INSTDIR\uninstall.exe" /S'
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoRepair" 1
SectionEnd

; Uninstalling removes the program and the installed packages, never the projects or the users' data (they are in each
; user's profile), nor the administrators' keys and policy. It is refused while EEVL is open or an installation runs: the
; release's installer first marks the installation as being removed (removing.json: from then on no EEVL opens it and
; nothing installs in it) and removes the store, under the installation's lock (eevl-install remove). The registry
; entries and the marker go only once every file is gone; otherwise they stay, and uninstalling again resumes.
Section "Uninstall"
  SetShellVarContext all
  SetRegView 64
  IfFileExists "$INSTDIR\runtime\eevl-desktop.exe" 0 noRuntime
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", t "1")i'
  nsExec::ExecToLog '"$INSTDIR\runtime\eevl-desktop.exe" "$INSTDIR\runtime\resources\app\scripts\eevl-install.mjs" remove --to "$INSTDIR"'
  Pop $0
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", i 0)i'
  StrCmp $0 "0" removeFiles 0
    MessageBox MB_ICONSTOP "EEVL Desktop could not be uninstalled (code $0): close every EEVL window and try again. Nothing was removed." /SD IDOK
    Abort "EEVL Desktop is open"
  ; No runtime left: a removal that stopped half way (its marker is there), or a damaged installation. Nothing opens it
  ; from its runtime, so the rest goes here, under the same protocol as eevl-install remove: the removal marker first
  ; (an installation that takes the lock after it refuses, and no runtime opens the store), then the lock is looked at
  ; (an installation that took it before the marker is still running: stop, and take back a marker written here).
  noRuntime:
  StrCpy $2 ""
  IfFileExists "$INSTDIR\removing.json" markerThere 0
    ClearErrors
    FileOpen $1 "$INSTDIR\removing.json" w
    IfErrors 0 +3
      MessageBox MB_ICONSTOP "EEVL Desktop could not be uninstalled: $INSTDIR cannot be written." /SD IDOK
      Abort "Cannot write the removal marker"
    FileWrite $1 '{"by":"uninstaller"}'
    FileClose $1
    StrCpy $2 "written"
  markerThere:
  IfFileExists "$INSTDIR\install.lock" 0 lockFree
    StrCmp $2 "written" 0 +2
      Delete "$INSTDIR\removing.json"
    MessageBox MB_ICONSTOP "An installation of EEVL Desktop is running in $INSTDIR. Try again when it ends." /SD IDOK
    Abort "An installation is running"
  lockFree:
  ; A previous runtime that still runs holds its folder, and Windows refuses to rename it: then nothing is removed.
  IfFileExists "$INSTDIR\runtime.prev\*.*" 0 prevGone
    ClearErrors
    Rename "$INSTDIR\runtime.prev" "$INSTDIR\.removing-runtime.prev"
    IfErrors 0 prevGone
      MessageBox MB_ICONSTOP "EEVL Desktop could not be uninstalled: a previous version of EEVL is open. Close every EEVL window and try again." /SD IDOK
      Abort "A previous runtime is open"
  prevGone:
  RMDir /r "$INSTDIR\store"
  removeFiles:
  ; The runtime ran eevl-install remove a moment ago: Windows can keep its .exe locked for a while after the process ends
  ; (an antivirus scan; on ARM64 the x64 emulation), so the folder is tried again for up to 10 s.
  StrCpy $5 0
  runtimeLoop:
    ClearErrors
    RMDir /r "$INSTDIR\runtime"
    IfFileExists "$INSTDIR\runtime\*.*" 0 runtimeGone
    IntOp $5 $5 + 1
    IntCmp $5 20 runtimeGone 0 runtimeGone
    Sleep 500
    Goto runtimeLoop
  runtimeGone:
  ; What eevl-install remove or the step above set aside to delete (.removing-*), if a deletion stopped half way.
  FindFirst $3 $4 "$INSTDIR\.removing-*"
  trashLoop:
    StrCmp $4 "" trashDone
    StrCmp $4 "." trashNext
    StrCmp $4 ".." trashNext
    RMDir /r "$INSTDIR\$4"
    trashNext:
    FindNext $3 $4
    Goto trashLoop
  trashDone:
  FindClose $3
  ; Every file of the program, the store and the previous version must be gone before the entry and the marker go.
  IfFileExists "$INSTDIR\runtime\*.*" filesLeft 0
  IfFileExists "$INSTDIR\store\*.*" filesLeft 0
  IfFileExists "$INSTDIR\runtime.prev\*.*" filesLeft 0
  FindFirst $3 $4 "$INSTDIR\.removing-*"
  FindClose $3
  StrCmp $4 "" filesGone filesLeft
  filesLeft:
    MessageBox MB_ICONSTOP "Some files in $INSTDIR could not be removed (in use?). Close EEVL Desktop and uninstall again." /SD IDOK
    Abort "Files in use"
  filesGone:
  Delete "$INSTDIR\removing.json"
  Delete "$SMPROGRAMS\${PRODUCT}.lnk"
  !insertmacro UNASSOCIATE ".evlm" "EEVL.Model"
  !insertmacro UNASSOCIATE ".evlib" "EEVL.Library"
  DeleteRegKey HKLM "${UNINSTALL_KEY}"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
