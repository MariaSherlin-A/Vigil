# Vigil: build the QNX 8.0 x86_64 QEMU image with our programs started at boot.
# Usage: .\image.ps1 [-SecPol no|open|secure] [-Policy path] [-Vm vm] [-Snippets image\snippets]
# -Snippets: the folder with post_start.custom / system_files.custom (one per target system).
param([string]$SecPol = 'no', [string]$Policy = 'none', [string]$Vm = 'vm', [string]$Snippets = 'image\snippets',
      [string]$Sdp = $(if ($env:QNX_SDP) { $env:QNX_SDP } else { 'D:\qnx800' }))
if (Get-Process qemu-system-x86_64 -ErrorAction SilentlyContinue) { Write-Host 'QEMU is running and holds the image open: stop it first.'; exit 1 }
$dir = Join-Path $PSScriptRoot $Vm
New-Item -ItemType Directory -Force "$dir\local\snippets" | Out-Null
$build = ("$PSScriptRoot\build").Replace('\', '/')
foreach ($f in Get-ChildItem (Join-Path $PSScriptRoot $Snippets)) {
  $text = (Get-Content $f.FullName -Raw).Replace('@BUILD@', $build).Replace("`r", '')
  [IO.File]::WriteAllText("$dir\local\snippets\$($f.Name)", $text)   # no BOM, LF endings
}
Push-Location $dir
cmd /c "call `"$Sdp\qnxsdp-env.bat`" >nul && mkqnximage.bat --type=qemu --arch=x86_64 --ssh-ident=none --sshd-pregen=no --secpol=$SecPol --policy=$Policy --clean --build" *> build.log
$rc = $LASTEXITCODE
Pop-Location
if ($rc -ne 0) { Get-Content "$dir\build.log" -Tail 25 } else { Write-Host "image ok: $dir\output\disk-qemu" }
exit $rc
