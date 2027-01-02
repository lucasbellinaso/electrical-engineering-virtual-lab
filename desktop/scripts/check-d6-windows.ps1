# The Windows installer on a real Windows machine (D6): .github/workflows/desktop-windows.yml runs it on windows-latest,
# as administrator, with two test installers (serial 1 and 2) signed by a key made for the test only. It changes the
# machine (Program Files or -InstallDir, %ProgramData%\EEVL\trust, HKLM\Software\Classes): run it only on a test machine.
# Steps: without a trusted key the installer fails and installs nothing; with it, a silent install (runtime, store,
# Start menu, the uninstall entry, .evlm associated, the existing association of .evlib kept); an upgrade to serial 2;
# uninstalling refused while a runtime holds a lease; a partial uninstall blocks installing until uninstalling again
# uninstalling refused while a runtime holds a lease; a partial uninstall blocks installing until uninstalling again
# finishes it; a damaged installation (no runtime, no marker) is not removed while an installation holds the lock;
# uninstalling removes only what it installed. With -OtherSetup (D9): the ARM64 installer refused on x64; on ARM64,
# the x64 installer installs and the ARM64 one refuses to go over it.
# Usage (PowerShell as administrator): .\check-d6-windows.ps1 -Setup1 <serial 1 .exe> -Setup2 <serial 2 .exe> -Key <public .pem> [-InstallDir <folder>]
param(
  [Parameter(Mandatory = $true)][string]$Setup1,
  [Parameter(Mandatory = $true)][string]$Setup2,
  [Parameter(Mandatory = $true)][string]$Key,
  [string]$InstallDir = (Join-Path $env:TEMP 'eevl-d6-windows\EEVL'),
  [ValidateSet('x64', 'arm64')][string]$Arch = 'x64',
  [string]$OtherSetup = ''   # an installer of the other architecture (D9): refused on x64; on ARM64, one at a time
)
$ErrorActionPreference = 'Stop'
function Step([string]$Message) { Write-Host "* $Message" }
function Check([bool]$Condition, [string]$Message) { if (-not $Condition) { throw "FAIL: $Message" } }
function Run([string]$Exe, [string[]]$Arguments) {
  (Start-Process -FilePath $Exe -ArgumentList $Arguments -Wait -PassThru -NoNewWindow).ExitCode
}
function Default([string]$Key) {
  $item = Get-Item -LiteralPath "HKLM:\Software\Classes\$Key" -ErrorAction SilentlyContinue
  if ($item) { return $item.GetValue('') } else { return $null }
}
function HasValue([string]$Key, [string]$Name) {
  $item = Get-Item -LiteralPath "HKLM:\Software\Classes\$Key" -ErrorAction SilentlyContinue
  return [bool]($item -and ($item.GetValueNames() -contains $Name))
}
$trust = Join-Path $env:ProgramData 'EEVL\trust'
$runtime = Join-Path $InstallDir 'runtime\eevl-desktop.exe'
$script = Join-Path $InstallDir 'runtime\resources\app\scripts\eevl-install.mjs'
$uninstallKey = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\EEVL Desktop'
$shortcut = Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs\EEVL Desktop.lnk'
# The runtime as Node (ELECTRON_RUN_AS_NODE): it is a GUI program, so its output is read from files, not the pipeline.
function RunNode([string[]]$Arguments) {
  $out = New-TemporaryFile; $err = New-TemporaryFile
  $env:ELECTRON_RUN_AS_NODE = '1'
  try {
    $quoted = $Arguments | ForEach-Object { '"' + $_ + '"' }
    $process = Start-Process -FilePath $runtime -ArgumentList $quoted -Wait -PassThru -NoNewWindow -RedirectStandardOutput $out -RedirectStandardError $err
    $text = Get-Content -Raw $out
    if ($process.ExitCode -ne 0) { throw "runtime $($Arguments -join ' '): code $($process.ExitCode): $(Get-Content -Raw $err)" }
    return $text
  } finally { Remove-Item Env:ELECTRON_RUN_AS_NODE; Remove-Item $out, $err -ErrorAction SilentlyContinue }
}
function Installed { RunNode @($script, 'list', '--to', $InstallDir) | ConvertFrom-Json }
$archScript = Join-Path ([IO.Path]::GetTempPath()) 'eevl-arch.mjs'   # the architecture of the installed runtime
[IO.File]::WriteAllText($archScript, "process.stdout.write(process.arch);")
function Serial { (Get-Content -Raw (Join-Path $InstallDir 'store\active.json') | ConvertFrom-Json).release.serial }

Check (-not (Test-Path $InstallDir)) "$InstallDir already exists"
Check (-not (Test-Path $uninstallKey)) 'EEVL Desktop is already installed on this machine'
$hadEvlib = Test-Path 'HKLM:\Software\Classes\.evlib'
Check (-not $hadEvlib -and -not (Test-Path 'HKLM:\Software\Classes\.evlm')) '.evlm or .evlib already registered on this machine'

# 1. No trusted key: refused, nothing installed.
Remove-Item -LiteralPath $trust -Recurse -Force -ErrorAction SilentlyContinue
$code = Run $Setup1 @('/S', "/D=$InstallDir")
Check ($code -ne 0) 'the installer ran without a trusted key'
Check (-not (Test-Path $runtime)) 'something was installed without a trusted key'
Check (-not (Test-Path $uninstallKey)) 'an uninstall entry without an installation'
Step "without a trusted key the installer stops (code $code) and installs nothing"

# 2. Silent install, with another program already owning .evlib.
New-Item -ItemType Directory -Force $trust | Out-Null
Copy-Item -LiteralPath $Key -Destination $trust
# 1b. The other architecture (D9). On x64, the ARM64 installer stops and installs nothing. On ARM64, the x64 one installs
#     (Windows' emulation); this architecture's installer then refuses to go over it, and after uninstalling it, it installs.
if ($OtherSetup) {
  if ($Arch -eq 'x64') {
    $code = Run $OtherSetup @('/S', "/D=$InstallDir")
    Check ($code -ne 0) 'the ARM64 installer ran on an x64 Windows'
    Check (-not (Test-Path $runtime) -and -not (Test-Path $uninstallKey)) 'something was installed by the ARM64 installer on x64'
    Step "the ARM64 installer on x64 Windows stops (code $code) and installs nothing"
  } else {
    $code = Run $OtherSetup @('/S', '/NOASSOC', "/D=$InstallDir")
    Check ($code -eq 0) "the x64 installer on ARM64 failed (code $code)"
    Check ((Get-ItemProperty $uninstallKey).Architecture -eq 'x64') 'the uninstall entry does not name x64'
    $refused = Run $Setup1 @('/S', "/D=$InstallDir")
    Check ($refused -ne 0) 'the ARM64 installer went over the x64 installation'
    Check ((Get-ItemProperty $uninstallKey).Architecture -eq 'x64') 'the uninstall entry no longer names x64'
    Check ((RunNode @($archScript)).Trim() -eq 'x64') 'the installed runtime is no longer the x64 one'
    $code = Run (Join-Path $InstallDir 'uninstall.exe') @('/S', "_?=$InstallDir")
    if ($code -ne 0) {
      # What is left says which step stopped: the store still there and no marker is eevl-install remove refusing; the
      # marker with files left is a file Windows would not delete.
      Write-Host "left in ${InstallDir}: marker=$(Test-Path (Join-Path $InstallDir 'removing.json')) store=$(Test-Path (Join-Path $InstallDir 'store')) lock=$(Test-Path (Join-Path $InstallDir 'install.lock'))"
      Get-ChildItem -Recurse -Force $InstallDir -ErrorAction SilentlyContinue | Select-Object -First 25 | ForEach-Object { Write-Host "  $($_.FullName)" }
      Get-Process | Where-Object { $_.Path -like "$InstallDir*" } | ForEach-Object { Write-Host "  running: $($_.Id) $($_.Path)" }
      if (Test-Path (Join-Path $InstallDir 'store')) { $env:ELECTRON_RUN_AS_NODE = '1'; & $runtime $script remove --to $InstallDir 2>&1 | ForEach-Object { Write-Host "  remove: $_" }; Remove-Item Env:ELECTRON_RUN_AS_NODE }
    }
    Check ($code -eq 0) "uninstalling the x64 installation failed (code $code)"
    Check (-not (Test-Path $uninstallKey) -and -not (Test-Path $runtime)) 'the x64 installation was not removed'
    Remove-Item -LiteralPath $InstallDir -Recurse -Force -ErrorAction SilentlyContinue
    Step "ARM64 Windows: the x64 installer installs; the ARM64 one refuses to go over it (code $refused); uninstalled first, it installs below"
  }
}
New-Item -Force 'HKLM:\Software\Classes\.evlib' -Value 'Other.Program' | Out-Null
try {
  $code = Run $Setup1 @('/S', "/D=$InstallDir")
  Check ($code -eq 0) "silent install failed (code $code)"
  Check (Test-Path $runtime) 'no runtime'
  $info = Installed
  Check ($info.signed -and ($info.apps -contains 'fast-sim')) "installed: $($info | ConvertTo-Json -Compress)"
  Check ((Serial) -eq 1) "serial $(Serial), expected 1"
  $runtimeArch = (RunNode @($archScript)).Trim()
  Check ($runtimeArch -eq $Arch) "the installed runtime is $runtimeArch, expected $Arch"
  Check ((Get-ItemProperty $uninstallKey).InstallLocation -eq $InstallDir) 'uninstall entry'
  Check (Test-Path $shortcut) 'Start menu shortcut'
  Check ((Default '.evlm') -eq 'EEVL.Model') '.evlm not associated'
  Check ((Default 'EEVL.Model\shell\open\command') -like "*$runtime*") 'open command of EEVL.Model'
  Check ((Default '.evlib') -eq 'Other.Program') 'the association of .evlib owned by another program was replaced'
  Check (HasValue '.evlib\OpenWithProgids' 'EEVL.Library') 'EEVL not offered in Open with for .evlib'
  Step "silent install: signed release with fast-sim, $runtimeArch runtime, shortcut, uninstall entry, .evlm associated, .evlib kept with Open with"

  # 3. Upgrade.
  $code = Run $Setup2 @('/S', "/D=$InstallDir")
  Check ($code -eq 0) "upgrade failed (code $code)"
  Check ((Serial) -eq 2) "serial $(Serial) after the upgrade, expected 2"
  Step 'upgrade to serial 2'

  # 4. Uninstalling while EEVL is open (a runtime's lease): refused, nothing removed.
  $hostScript = Join-Path ([IO.Path]::GetTempPath()) 'eevl-hostname.mjs'
  [IO.File]::WriteAllText($hostScript, "import {hostname} from 'node:os'; process.stdout.write(hostname());")
  $hostName = (RunNode @($hostScript)).Trim()
  Check ($hostName -ne '') 'the host name of the runtime'
  $open = Start-Process -FilePath 'powershell' -ArgumentList @('-NoProfile', '-Command', 'Start-Sleep 300') -PassThru -WindowStyle Hidden
  $lease = Join-Path $InstallDir "store\leases\$hostName-$($open.Id).json"
  New-Item -ItemType Directory -Force (Split-Path $lease) | Out-Null
  [IO.File]::WriteAllText($lease, (@{pid = $open.Id; host = $hostName; packages = @()} | ConvertTo-Json -Compress))
  $uninstaller = Join-Path $InstallDir 'uninstall.exe'
  $code = Run $uninstaller @('/S', "_?=$InstallDir")
  Stop-Process -Id $open.Id -Force
  Check ($code -ne 0) 'uninstalled while a runtime held a lease'
  Check ((Test-Path $runtime) -and (Test-Path (Join-Path $InstallDir 'store')) -and (Test-Path $uninstallKey)) 'something was removed while EEVL was open'
  Step "uninstalling while EEVL is open is refused (code $code); nothing removed"

  # 5. An uninstall that stops half way (a file held open): the entry and the marker stay, nothing installs over it,
  #    and uninstalling again finishes.
  $open.WaitForExit()
  $held = [IO.File]::Open((Join-Path $InstallDir 'runtime\LICENSES.chromium.html'), 'Open', 'Read', 'None')
  try { $code = Run $uninstaller @('/S', "_?=$InstallDir") } finally { $held.Dispose() }
  Check ($code -ne 0) 'the uninstaller did not report the file it could not remove'
  Check ((Test-Path $uninstallKey) -and (Test-Path (Join-Path $InstallDir 'removing.json'))) 'entry or marker gone after a partial uninstall'
  Check (-not (Test-Path (Join-Path $InstallDir 'store'))) 'the store stayed after the partial uninstall'
  $code = Run $Setup2 @('/S', "/D=$InstallDir")
  Check ($code -ne 0) 'installed over an unfinished uninstall'
  Step "a partial uninstall (code $code for the install tried over it) keeps the entry and the marker; nothing installs over it"

  # 5b. No runtime left and no removal marker (a damaged installation) while an installation holds the lock: the
  #     uninstaller writes the marker, sees the lock, takes its marker back and removes nothing.
  $marker = Join-Path $InstallDir 'removing.json'; $lock = Join-Path $InstallDir 'install.lock'
  Remove-Item -LiteralPath $runtime -Force -ErrorAction SilentlyContinue   # no runtime to run eevl-install remove
  Remove-Item -LiteralPath $marker -Force
  [IO.File]::WriteAllText($lock, '{"pid":1,"host":"another-process"}')
  $prevFiles = (Get-ChildItem -Recurse -File $InstallDir | Measure-Object).Count
  $code = Run $uninstaller @('/S', "_?=$InstallDir")
  Check ($code -ne 0) 'uninstalled while an installation held the lock'
  Check (-not (Test-Path $marker)) 'the marker written by the uninstaller stayed after it stopped'
  Check ((Test-Path $uninstallKey) -and ((Get-ChildItem -Recurse -File $InstallDir | Measure-Object).Count -eq $prevFiles)) 'something was removed while an installation held the lock'
  Remove-Item -LiteralPath $lock -Force
  Step "no runtime, no marker and an installation holding the lock: refused (code $code), marker taken back, nothing removed"

  # 6. Uninstall again: it resumes, and only what the installer wrote goes.
  $code = Run $uninstaller @('/S', "_?=$InstallDir")
  Check ($code -eq 0) "uninstall failed (code $code)"
  Check (-not (Test-Path (Join-Path $InstallDir 'removing.json'))) 'marker left'
  Check (-not (Test-Path (Join-Path $InstallDir 'runtime')) -and -not (Test-Path (Join-Path $InstallDir 'store'))) 'runtime or store left'
  Check (-not (Test-Path $uninstallKey)) 'uninstall entry left'
  Check (-not (Test-Path $shortcut)) 'shortcut left'
  Check (-not (Test-Path 'HKLM:\Software\Classes\EEVL.Model') -and -not (Test-Path 'HKLM:\Software\Classes\.evlm')) '.evlm association left'
  Check ((Default '.evlib') -eq 'Other.Program') 'the other program lost .evlib'
  Check (-not (HasValue '.evlib\OpenWithProgids' 'EEVL.Library')) 'EEVL.Library left in Open with'
  Check (Test-Path (Join-Path $trust (Split-Path $Key -Leaf))) 'the trusted keys of the administrators were removed'
  Step 'uninstall: program, store, shortcut, uninstall entry and EEVL associations removed; the other program keeps .evlib; keys kept'
} finally {
  Remove-Item -LiteralPath 'HKLM:\Software\Classes\.evlib' -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Host 'D6 on Windows: PASS'
