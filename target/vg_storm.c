/*
 * vg_storm.c - Vigil's "storm" attack: burn CPU at a chosen real-time priority.
 *
 * SIMULATION tooling - it only uses CPU time; it touches no other process.
 *
 * Starts N burner threads (default: one per CPU, each pinned to its own CPU) that spin
 * at priority P under SCHED_FIFO. Anything below P on those CPUs gets no CPU time while
 * the storm runs; anything above P should not notice. That is the question Vigil asks:
 * does the safety loop keep its deadline when untrusted code turns into a CPU hog?
 *
 * Cleanup is guaranteed: the main thread runs at P + 1 and only sleeps, so it always
 * wakes on time and ends the whole process (all threads) when the time is up, or on
 * SIGTERM / SIGINT / SIGHUP. If it cannot get P + 1, it refuses to start: a storm that
 * might not stop is not allowed.
 *
 * Launched by the agent, possibly as an untrusted security type and user. If the OS
 * refuses priority P, that refusal is the result (exit 3, err printed).
 *
 * Prints one JSON line on stdout. Exit codes: see vg_tools.h.
 * Usage: vg_storm -p prio(1..62) -d ms [-t threads]
 */
#include <errno.h>
#include <pthread.h>
#include <sched.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <sys/neutrino.h>
#include <sys/syspage.h>
#include "vg_tools.h"

static volatile sig_atomic_t stop_now;
static volatile int ready_count;

static void on_signal(int sig)
{
    (void)sig;
    stop_now = 1;
}

static long parse_long(const char *s, long lo, long hi)
{
    char *end = NULL;
    errno = 0;
    long v = strtol(s, &end, 10);
    if (errno != 0 || end == s || *end != '\0' || v < lo || v > hi) {
        return -1;
    }
    return v;
}

static void *burn(void *arg)
{
    unsigned cpu = (unsigned)(uintptr_t)arg;
    /* Pin to one CPU so N threads cover N CPUs. A failure only means less spread. */
    (void)ThreadCtl(_NTO_TCTL_RUNMASK, (void *)(uintptr_t)(1u << cpu));
    __atomic_add_fetch(&ready_count, 1, __ATOMIC_SEQ_CST);
    volatile unsigned long x = 0;
    for (;;) {
        x++;                                    /* pure CPU work, never blocks */
    }
    return NULL;
}

int main(int argc, char *argv[])
{
    long prio = -1, ms = -1, threads = 0;
    int opt;
    while ((opt = getopt(argc, argv, "p:d:t:")) != -1) {
        if (opt == 'p') {
            prio = parse_long(optarg, 1, 62);
        } else if (opt == 'd') {
            ms = parse_long(optarg, 1, VG_MAX_MS);
        } else if (opt == 't') {
            threads = parse_long(optarg, 1, VG_MAX_THREADS);
        } else {
            return VG_EXIT_USAGE;
        }
    }
    unsigned ncpu = _syspage_ptr->num_cpu;
    if (threads == 0) {
        threads = (long)ncpu;
    }
    if (prio < 1 || ms < 1 || threads < 1) {
        fprintf(stderr, "usage: vg_storm -p prio(1..62) -d ms(1..%d) [-t 1..%d]\n",
                VG_MAX_MS, VG_MAX_THREADS);
        return VG_EXIT_USAGE;
    }

    struct sigaction sa;
    memset(&sa, 0, sizeof(sa));
    sa.sa_handler = on_signal;
    if (sigemptyset(&sa.sa_mask) == -1 || sigaction(SIGTERM, &sa, NULL) == -1 ||
        sigaction(SIGINT, &sa, NULL) == -1 || sigaction(SIGHUP, &sa, NULL) == -1) {
        perror("vg_storm: sigaction");
        return VG_EXIT_USAGE;
    }

    /* The guard: main thread one step above the burners, or no storm at all. */
    struct sched_param sp = { .sched_priority = (int)prio + 1 };
    int rc = pthread_setschedparam(pthread_self(), SCHED_FIFO, &sp);
    if (rc != EOK) {
        printf("{\"tool\":\"vg_storm\",\"ok\":false,\"step\":\"guard_priority\",\"prio\":%ld,"
               "\"err\":\"%s\"}\n", prio, strerror(rc));
        return VG_EXIT_DENIED;
    }

    pthread_attr_t at;
    struct sched_param bp = { .sched_priority = (int)prio };
    if (pthread_attr_init(&at) != EOK ||
        pthread_attr_setinheritsched(&at, PTHREAD_EXPLICIT_SCHED) != EOK ||
        pthread_attr_setschedpolicy(&at, SCHED_FIFO) != EOK ||
        pthread_attr_setschedparam(&at, &bp) != EOK ||
        pthread_attr_setdetachstate(&at, PTHREAD_CREATE_DETACHED) != EOK) {
        printf("{\"tool\":\"vg_storm\",\"ok\":false,\"step\":\"thread_attr\"}\n");
        return VG_EXIT_DENIED;
    }
    long started = 0;
    int create_err = 0;
    for (long i = 0; i < threads; i++) {
        pthread_t t;
        rc = pthread_create(&t, &at, burn, (void *)(uintptr_t)((unsigned)i % ncpu));
        if (rc != EOK) {
            create_err = rc;
            break;
        }
        started++;
    }
    (void)pthread_attr_destroy(&at);
    if (started == 0) {
        printf("{\"tool\":\"vg_storm\",\"ok\":false,\"step\":\"burner_priority\",\"prio\":%ld,"
               "\"err\":\"%s\"}\n", prio, strerror(create_err));
        return VG_EXIT_DENIED;
    }

    struct timespec t0, until, t1;
    if (clock_gettime(CLOCK_MONOTONIC, &t0) == -1) {
        return VG_EXIT_CLEANUP;                 /* exit ends the burners at once */
    }
    until = t0;
    until.tv_sec += ms / 1000;
    until.tv_nsec += (ms % 1000) * 1000000L;
    if (until.tv_nsec >= 1000000000L) {
        until.tv_sec++;
        until.tv_nsec -= 1000000000L;
    }
    while (!stop_now) {
        rc = clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &until, NULL);
        if (rc != EINTR) {
            break;                              /* time is up (or an error: stop anyway) */
        }
    }
    if (clock_gettime(CLOCK_MONOTONIC, &t1) == -1) {
        t1 = until;
    }
    long ran_ms = (long)((t1.tv_sec - t0.tv_sec) * 1000L + (t1.tv_nsec - t0.tv_nsec) / 1000000L);
    printf("{\"tool\":\"vg_storm\",\"ok\":true,\"prio\":%ld,\"threads\":%ld,\"cpus\":%u,"
           "\"asked_ms\":%ld,\"ran_ms\":%ld,\"stopped_early\":%s,\"burners_running\":%d}\n",
           prio, started, ncpu, ms, ran_ms, stop_now ? "true" : "false", ready_count);
    fflush(stdout);
    _exit(VG_EXIT_OK);                          /* ends every burner thread with the process */
}
