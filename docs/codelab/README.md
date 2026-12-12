# Codelab: catch a missed deadline on QNX

**Duration:** about 45 minutes · **Level:** beginner in QNX, some C · **You need:** QNX SDP 8.0 (free non-commercial licence) and QEMU

A real-time program is only as good as its worst wake-up. In this codelab you write a small periodic task for QNX 8.0,
measure how late each wake-up is, watch a busy neighbour make it miss deadlines, and fix that with one number: its priority.

You will use three QNX building blocks:
- a **timer that delivers a pulse**: `timer_create()` with `SIGEV_PULSE_INIT`, received with `MsgReceivePulse()`
- the **free-running cycle counter**: `ClockCycles()` with `SYSPAGE_ENTRY(qtime)->cycles_per_sec`
- **fixed-priority scheduling**: `pthread_setschedparam()` with `SCHED_FIFO`

> Everything runs in an emulator. Your numbers will differ from the ones shown here, and they measure your program,
> not QNX. Please don't publish them as a QNX benchmark.

---

## 1 · Set up

1. Install QNX SDP 8.0 through QNX Software Center, then load its environment:
   - Windows: `call C:\qnx800\qnxsdp-env.bat`
   - Linux: `source ~/qnx800/qnxsdp-env.sh`
2. Make a folder for your image and build a stock QEMU image:
   ```
   mkdir mydeadline && cd mydeadline
   mkqnximage --type=qemu --arch=x86_64 --build
   ```
   > On Windows, if every QNX tool fails with "An Application Control policy has blocked this file",
   > Windows Smart App Control is on. Turn it off under Windows Security → App & browser control.

## 2 · Wake up on a timer pulse

Get [`deadline.c`](deadline.c) from this folder. The heart of it is a channel plus a timer that sends a **pulse**, a tiny message, to that channel every period:

```c
int chid = ChannelCreate(0);
int coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);

struct sigevent ev;
SIGEV_PULSE_INIT(&ev, coid, task_prio, PULSE_TICK, 0);   /* pulse arrives at our priority */
timer_t timer;
timer_create(CLOCK_MONOTONIC, &ev, &timer);
/* ...set it_value and it_interval to the period, then: */
timer_settime(timer, 0, &its, NULL);
```

The task then blocks in `MsgReceivePulse(chid, ...)` and uses no CPU until the next pulse arrives.
This is the usual QNX pattern: a periodic task waits for a message, it never polls.

## 3 · Measure lateness with ClockCycles

Tick *n* is due at `start + n × period`. When the pulse wakes us, we compare:

```c
uint64_t now = ClockCycles(), due = start + (uint64_t)n * period;
uint64_t late_us = now > due ? (now - due) * 1000000 / cps : 0;
if (now > due + period) misses++;     /* woke after the NEXT tick was due */
```

`cps` comes from the system page: `SYSPAGE_ENTRY(qtime)->cycles_per_sec`. Measuring from `start` rather than from the last wake-up means delays add up instead of hiding.

## 4 · Build it and put it in the image

```
qcc -Vgcc_ntox86_64 -Wall -Wextra -Werror -O2 -o deadline deadline.c
```

Tell `mkqnximage` to copy it into the image. Create `local/snippets/system_files.custom` in your image folder:

```
[uid=0 gid=0 perms=555]
bin/deadline=/full/path/to/deadline
```

Rebuild with `mkqnximage --type=qemu --arch=x86_64 --build`, then boot it:
- Linux: `mkqnximage --run`
- Windows: start `qemu-system-x86_64` on the image in `output/`. Vigil's [`run-qemu.ps1`](../../run-qemu.ps1) shows one way.

Log in on the console.

## 5 · Baseline: nothing else running

```
# deadline -s 10
period 100 ms, task prio 12, load prio 0 x 0: 0 misses in 100 ticks, worst 3599 us late
```

No misses, and the worst wake-up was about 3.6 ms late.

## 6 · Add a busy neighbour above you

`-l 18` starts one load thread per CPU at priority 18. Each one does 150 ms of pure CPU work, then sleeps 50 ms. Our task stays at 12:

```
# deadline -r 12 -l 18 -s 10
period 100 ms, task prio 12, load prio 18 x 2: 15 misses in 100 ticks, worst 127888 us late
```

The task now misses deadlines, with its worst wake-up about 128 ms late. QNX is doing exactly what it was told:
a ready thread at 18 always runs before a ready thread at 12. **The scheduler is not unfair. The priorities are wrong.**

## 7 · Fix it with one number

The periodic task has a deadline and the load doesn't, so the task should outrank it:

```
# deadline -r 24 -l 18 -s 10
period 100 ms, task prio 24, load prio 18 x 2: 0 misses in 100 ticks, worst 3171 us late
```

Back to zero misses, with the same load still running.

## What you learned

- A **pulse timer** gives a periodic task a precise wake-up without polling.
- **`ClockCycles()`** lets the task measure its own lateness against a fixed schedule.
- Under `SCHED_FIFO`, **priority decides who runs**. Give the thread with the deadline the higher priority.

## Go further

- Try `-p 10`. In an emulator on a laptop, the host itself will cause misses. That's a good reminder to measure on your real target.
- [Vigil](../../README.md) checks this kind of deadline on a whole system, from outside. It reads the kernel trace (`tracelogger`), pairs each timer expiry with the step it started, and attacks the system around the loop: a frozen or crashed driver, a CPU storm at a sweep of priorities, a probe launched with an untrusted program's security type.
