# Vigil: compile every QNX program with qcc (QNX SDP 8.0, target x86_64). Warnings are errors.
param([string]$Sdp = $(if ($env:QNX_SDP) { $env:QNX_SDP } else { 'D:/qnx800' }))
$Sdp = $Sdp.Replace('\', '/')
$env:QNX_TARGET = "$Sdp/target/qnx"
$env:QNX_HOST   = "$Sdp/host/win64/x86_64"
$env:PATH = "$Sdp/host/win64/x86_64/usr/bin;$env:PATH"
$out = "$PSScriptRoot/build"
New-Item -ItemType Directory -Force $out | Out-Null
$programs = [ordered]@{
  joint_sensor = @('joint_sensor.c')
  arm_ctl    = @('arm_ctl.c')
  vision_ai   = @('vision_ai.c', 'camera.c', 'cnn.c')
  guardian    = @('guardian.c')
  agent       = @('agent.c', 'agent_sys.c', 'agent_atk.c', 'agent_rm.c')
  vg_hold     = @('vg_hold.c')
  vg_storm    = @('vg_storm.c')
  vg_probe    = @('vg_probe.c')
  vgctl       = @('vgctl.c')
  cnn_test    = @('cnn_test.c', 'camera.c', 'cnn.c')
  # second target (G8): vehicle brake loop + infotainment AI
  wheel_sensor = @('wheel_sensor.c')
  brake_sup   = @('brake_sup.c')
  brake_ctl   = @('brake_ctl.c')
  ivi         = @('ivi.c', 'camera.c', 'cnn.c')
}
$libs_for = @{ agent = @('-lsocket', '-lslog2', '-lsecpol'); vg_probe = @('-lsecpol', '-lsocket'); cnn_test = @('-lm') }
$failed = 0
foreach ($p in $programs.Keys) {
  $src = @($programs[$p] | ForEach-Object { "$PSScriptRoot/target/$_" })
  $libs = @(); if ($libs_for.ContainsKey($p)) { $libs = $libs_for[$p] }
  & qcc -Vgcc_ntox86_64 -Wall -Wextra -Werror -O2 -o "$out/$p" @src @libs
  if ($LASTEXITCODE -ne 0) { Write-Host "FAIL $p"; $failed++ } else { Write-Host "ok   $p" }
}
exit $failed
