# BLOCKED: Windows Smart App Control is stopping the QNX tools

**Status:** Goal 1 paused on 26 Nov 2026. Nothing is broken. Windows is refusing to run the QNX build tools.

## What happened
- QNX SDP 8.0 is installed correctly at `D:\qnx800`.
- QEMU 11.1 is installed at `C:\Program Files\qemu`.
- When we run any QNX tool (`qcc`, `mkqnx6fsimg`, the C preprocessor), Windows says:
  *"An Application Control policy has blocked this file."*
- The Windows log shows the blocker is **Smart App Control**, which is switched **on (enforce mode)**.
  It only allows programs that Microsoft recognises, and the QNX tools aren't in its list.
- Smart App Control has **no "allow this one program" option**. It's all or nothing.

## What Maria needs to decide (only you can change this)
**Option A (recommended): turn Smart App Control off**
1. Open **Windows Security** → **App & browser control** → **Smart App Control settings**.
2. Choose **Off**.
- What stays on: Microsoft Defender antivirus, firewall, and SmartScreen for downloads keep protecting you.
- What you lose: the extra check that blocks unknown programs before they run.
- **Important:** on many Windows 11 versions, Smart App Control **cannot be turned back on**
  without resetting or reinstalling Windows. Check the wording on your screen before confirming.

**Option B: use a different computer** where Smart App Control is off (QNX license allows 2 computers).

**Option C: Linux** (WSL or a Linux virtual machine). You said WSL is not an option, so this is listed only for completeness.

## After you choose
Tell Claude which option. With A, Goal 1 continues from "build the QEMU image".

## Also found (no action needed)
- On a Windows host, `mkqnximage` officially supports VMware and VirtualBox. QEMU is officially for Ubuntu hosts.
  The plan is still to build the image with `--type=qemu` and start QEMU ourselves with its built-in
  networking. If that fails after the unblock, the fallback is VirtualBox (free), which would need your OK to download.
