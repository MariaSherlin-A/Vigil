# Vigil: keep QEMU's timers fine-grained on Windows (run right after QEMU starts; tools/boot.sh does).
#
# Windows 11 may "power throttle" a background process and then ignore its request for a fine
# timer resolution. QEMU then wakes the guest only in ~15.6 ms steps, and every QNX timer in
# the guest fires late by up to that much. Seen in Vigil's G7 runs: arm_ctl's 100 ms timer
# fired 94 / 110 ms apart (6 and 7 steps of 15.6 ms) and a 20 ms driver time limit became
# 31-47 ms. This opts QEMU out of power throttling (execution speed and timer resolution);
# it needs no admin rights for our own process.
$code = @'
using System; using System.Runtime.InteropServices;
public static class VigilPT {
  [StructLayout(LayoutKind.Sequential)] public struct STATE { public uint Version, ControlMask, StateMask; }
  [DllImport("kernel32.dll", SetLastError=true)]
  public static extern bool SetProcessInformation(IntPtr h, int cls, ref STATE s, int size);
  [DllImport("kernel32.dll", SetLastError=true)]
  public static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
  public static bool NoThrottle(int pid) {
    IntPtr h = OpenProcess(0x0200, false, pid);          // PROCESS_SET_INFORMATION
    if (h == IntPtr.Zero) return false;
    // ProcessPowerThrottling = 4; EXECUTION_SPEED 0x1 | IGNORE_TIMER_RESOLUTION 0x4; StateMask 0 = off
    var s = new STATE { Version = 1, ControlMask = 0x5, StateMask = 0 };
    bool ok = SetProcessInformation(h, 4, ref s, Marshal.SizeOf(typeof(STATE)));
    CloseHandle(h);
    return ok;
  }
}
'@
Add-Type -TypeDefinition $code
for ($i = 0; $i -lt 20; $i++) {
  $p = Get-Process qemu-system-x86_64 -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($p) { break }
  Start-Sleep -Milliseconds 250
}
if (-not $p) { Write-Host 'qemu-timer: QEMU is not running'; exit 1 }
if ([VigilPT]::NoThrottle($p.Id)) { Write-Host "qemu-timer: power throttling off for QEMU (pid $($p.Id))" }
else { Write-Host "qemu-timer: could not change QEMU's power throttling (error $([Runtime.InteropServices.Marshal]::GetLastWin32Error()))"; exit 1 }
