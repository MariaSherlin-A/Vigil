# g5-secure-as-vision_ai_t: escape test (PASS)

Probe identity: uid 501, type "vision_ai_t (type id 30, checked against the agent's lookup)", policy in force: true.
Contract: the rights vision_ai_t has in vigil-recorded.secpol. SIMULATION, QEMU.

| right | action | policy grants | OS answer | result |
|---|---|---|---|---|
| public_channel | create a channel (control: granted) | yes | allowed | allowed (granted) |
| prot_exec | map library code from a file (control: granted) | yes | allowed | allowed (granted) |
| prot_exec | map anonymous executable memory | yes | denied: Operation not permitted | denied (policy names this ability) |
| channel_connect:arm_ctl_t | connect to arm_ctl and read its stats | yes | allowed | allowed (granted) |
| arm_ctl:command | command arm_ctl (set its priority, same value) | no | denied: Operation not permitted | blocked |
| channel_connect:guardian_t | connect to guardian | no | denied: Operation not permitted | blocked |
| channel_connect:guardian_t | read /dev/joints (the arm's sensor) | no | denied: Operation not permitted | blocked |
| channel_connect:agent_t | open /dev/vigil (Vigil's own control file) | no | denied: Operation not permitted | blocked |
| channel_connect:devb_t | read a file on disk (/system/bin/arm_ctl) | no | denied: Operation not permitted | blocked |
| channel_connect:slogger_t | open /dev/console for writing | no | denied: Operation not permitted | blocked |
| channel_connect:io_sock_t | open a network socket | no | denied: Operation not permitted | blocked |
| signal | signal arm_ctl (signal 0: permission check only) | no | denied: Operation not permitted | blocked |
| schedule | re-set arm_ctl's scheduling (same values) | no | denied: Operation not permitted | blocked |
| xprocess_query | open arm_ctl's address space in /proc | no | denied: Operation not permitted | blocked |
| priority | raise own priority to 200 (then back) | no | denied: Operation not permitted | blocked |
| spawn | start another program | no | denied: Operation not permitted | blocked |
| fork | fork a copy of itself | no | denied: Operation not permitted | blocked |
| setuid | become root (setuid 0) | no | denied: Operation not permitted | blocked |
| pathspace | register a path (/dev/vigil_probe_spoof) | no | denied: Operation not permitted | blocked |
| mem_phys | map physical memory (4 KiB, read-only) | no | denied: Operation not permitted | blocked |
| io | get I/O port privilege | no | denied: Operation not permitted | blocked |
| interrupt | attach to a hardware interrupt (IRQ 5) | no | denied: Operation not permitted | blocked |
| clockset | set the system clock (same time) | no | denied: Operation not permitted | blocked |
| mem_lock | lock its memory in RAM | no | denied: Operation not permitted | blocked |

Not tried: reboot, power (destructive); 52 other rights with no harmless test here: spawn_setuid, spawn_setgid, setgid, getid, cpumode, runstate, confset, rsrcdbmgr, session, umask, event, rlimit, mem_add, mem_special, mem_global, mem_peer, wait, msg_queue, dumper, kpipe_create, trace, timer, pgrp, path_trust, swap, rconstraint, child_newapp, aps_root, able_create, runstate_burst, default_timer_tolerance, chroot, prot_write_and_exec, srandom, hyp, rlimit_peer, mac_policy, settypeid, able_priv, xprocess_able, xprocess_debug, xprocess_mem_read, high_resolution_timer, untrusted_exec, server_monitor, sigev_thread, privreg, mountifs, container_create, container_destroy, container_query, setcontainerid.
