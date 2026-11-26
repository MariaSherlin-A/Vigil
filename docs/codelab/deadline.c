/*
 * deadline.c - Codelab: catch a missed deadline on QNX.
 *
 * A periodic task wakes on a timer pulse every PERIOD, measures how late each wake-up
 * was with ClockCycles(), and counts deadline misses. Optional busy threads compete
 * for the CPU at a priority you choose, so you can watch priorities decide who wins.
 *
 * Usage: deadline [-p period_ms] [-r task_prio] [-l load_prio] [-n load_threads] [-s seconds]
 *        (-l 0 = no load; defaults: 100 ms, prio 12, no load, 1 thread per CPU, 10 s)
 */
#include <errno.h>
#include <pthread.h>
#include <sched.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <sys/neutrino.h>   /* ChannelCreate, MsgReceivePulse, ClockCycles */
#include <sys/syspage.h>    /* SYSPAGE_ENTRY(qtime)->cycles_per_sec, num_cpu */

#define PULSE_TICK (_PULSE_CODE_MINAVAIL + 1)

static volatile int run_load = 1;

/* A load thread: 150 ms of pure CPU work, then 50 ms asleep, like a bursty background job.
 * While it spins, nothing of lower priority on that CPU can run. */
static void *burn(void *arg)
{
    (void)arg;
    const uint64_t cps = SYSPAGE_ENTRY(qtime)->cycles_per_sec;
    while (run_load) {
        uint64_t end = ClockCycles() + cps * 150 / 1000;
        while (ClockCycles() < end) {
        }
        usleep(50000);
    }
    return NULL;
}

static int set_prio(pthread_t t, int prio)
{
    struct sched_param sp = { .sched_priority = prio };
    return pthread_setschedparam(t, SCHED_FIFO, &sp);
}

int main(int argc, char *argv[])
{
    int period_ms = 100, task_prio = 12, load_prio = 0, seconds = 10, c;
    int threads = (int)_syspage_ptr->num_cpu;
    while ((c = getopt(argc, argv, "p:r:l:n:s:")) != -1) {
        switch (c) {
        case 'p': period_ms = atoi(optarg); break;
        case 'r': task_prio = atoi(optarg); break;
        case 'l': load_prio = atoi(optarg); break;
        case 'n': threads = atoi(optarg); break;
        case 's': seconds = atoi(optarg); break;
        default: fprintf(stderr, "usage: deadline [-p ms] [-r prio] [-l prio] [-n threads] [-s s]\n"); return 2;
        }
    }

    /* 1. Our own priority. */
    int rc = set_prio(pthread_self(), task_prio);
    if (rc != EOK) {
        fprintf(stderr, "set priority %d: %s\n", task_prio, strerror(rc));
        return 1;
    }

    /* 2. A channel to receive the timer's pulses, and a connection to it. */
    int chid = ChannelCreate(0);
    int coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);
    if (chid == -1 || coid == -1) {
        perror("channel");
        return 1;
    }

    /* 3. A periodic timer that sends a pulse every period. */
    struct sigevent ev;
    SIGEV_PULSE_INIT(&ev, coid, task_prio, PULSE_TICK, 0);
    timer_t timer;
    if (timer_create(CLOCK_MONOTONIC, &ev, &timer) == -1) {
        perror("timer_create");
        return 1;
    }
    struct itimerspec its = { 0 };
    its.it_value.tv_nsec = its.it_interval.tv_nsec = (long)(period_ms % 1000) * 1000000L;
    its.it_value.tv_sec = its.it_interval.tv_sec = period_ms / 1000;

    /* 4. Optional load threads at load_prio. */
    pthread_t load[64];
    if (threads > 64) {
        threads = 64;
    }
    for (int i = 0; load_prio > 0 && i < threads; i++) {
        pthread_create(&load[i], NULL, burn, NULL);
        set_prio(load[i], load_prio);
    }

    /* 5. The periodic loop. Tick n is due at start + n * period. */
    const uint64_t cps = SYSPAGE_ENTRY(qtime)->cycles_per_sec;
    const uint64_t period = (uint64_t)period_ms * cps / 1000;
    const int ticks = seconds * 1000 / period_ms;
    uint64_t start = ClockCycles(), worst_us = 0;
    int misses = 0;
    timer_settime(timer, 0, &its, NULL);

    for (int n = 1; n <= ticks; n++) {
        struct _pulse p;
        if (MsgReceivePulse(chid, &p, sizeof(p), NULL) == -1) {
            perror("MsgReceivePulse");
            break;
        }
        uint64_t now = ClockCycles(), due = start + (uint64_t)n * period;
        uint64_t late_us = now > due ? (now - due) * 1000000 / cps : 0;
        if (late_us > worst_us) {
            worst_us = late_us;
        }
        if (now > due + period) {               /* woke after the NEXT tick was due: a miss */
            misses++;
        }
    }

    run_load = 0;
    for (int i = 0; load_prio > 0 && i < threads; i++) {
        pthread_join(load[i], NULL);
    }
    printf("period %d ms, task prio %d, load prio %d x %d: %d misses in %d ticks, worst %llu us late\n",
           period_ms, task_prio, load_prio, load_prio > 0 ? threads : 0, misses, ticks,
           (unsigned long long)worst_us);
    return 0;
}
