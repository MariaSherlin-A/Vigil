# Vigil: boot the image in QEMU on Windows (software emulation, user-mode network).
# Agent port 5050 and the serial console (4555) are reachable from this laptop only.
param([string]$Vm = 'vm', [string]$Qemu = 'C:\Program Files\qemu\qemu-system-x86_64.exe')
Set-Location (Join-Path $PSScriptRoot $Vm)
& $Qemu -accel tcg -smp 2 -cpu max -m 1024 `
  -drive file=output/disk-qemu.vmdk,if=ide,id=drv0 -kernel output/ifs.bin `
  -netdev user,id=net0,hostfwd=tcp:127.0.0.1:5050-:5050 -device virtio-net-pci,netdev=net0 `
  -object rng-builtin,id=rng0 -device virtio-rng-pci,rng=rng0 `
  -display none -monitor none -serial tcp:127.0.0.1:4555,server,nowait
exit $LASTEXITCODE
