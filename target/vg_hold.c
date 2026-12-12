/*
 * vg_hold.c - Vigil's "hang" attack: freeze a process without killing it.
 *
 * SIMULATION tooling - attacks only the simulated programs it is pointed at.
 *
 * A process that hangs but stays alive is the failure a crash supervisor misses: it
 * never exits, so waitpid() never fires. vg_hold sends SIGSTOP, waits, then SIGCONT.
 *
 * Cleanup is guaranteed: SIGCONT is sent when the time is up, and also on SIGTERM,
 * SIGINT or SIGHUP (the agent sends SIGTERM to release an attack early). The waiting
 * thread runs at priority 62, so a CPU storm below it cannot delay the release.
 * If vg_hold itself is SIGKILLed, the agent notices the abnormal exit and sends SIGCONT.
 *
 * Prints one JSON line on stdout. Exit codes: see vg_tools.h.
 * Usage: vg_hold -p pid -d ms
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
#include "vg_tools.h"

static volatile sig_atomic_t release_now;

static void on_signal(int sig)
{
    (void)sig;
    release_now = 1;
}

static uint64_t mono_ns(void)
{
    struct timespec ts;
    if (clock_gettime(CLOCK_MONOTONIC, &ts) == -1) {
        return 0;
    }
    return (uint64_t)ts.tv_sec * 1000000000ULL + (uint64_t)ts.tv_nsec;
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

int main(int argc, char *argv[])
{
    long pid = -1, ms = -1;
    int opt;
    while ((opt = getopt(argc, argv, "p:d:")) != -1) {
        if (opt == 'p') {
            pid = parse_long(optarg, 2, 0x7fffffffL);
        } else if (opt == 'd') {
            ms = parse_long(optarg, 1, VG_MAX_MS);
        } else {
            return VG_EXIT_USAGE;
        }
    }
    if (pid < 2 || ms < 1 || (pid_t)pid == getpid()) {
        fprintf(stderr, "usage: vg_hold -p pid(>1) -d ms(1..%d)\n", VG_MAX_MS);
        return VG_EXIT_USAGE;
    }

    struct sigaction sa;
    memset(&sa, 0, sizeof(sa));
    sa.sa_handler = on_signal;
    if (sigemptyset(&sa.sa_mask) == -1 || sigaction(SIGTERM, &sa, NULL) == -1 ||
        sigaction(SIGINT, &sa, NULL) == -1 || sigaction(SIGHUP, &sa, NULL) == -1) {
        perror("vg_hold: sigaction");
        return VG_EXIT_USAGE;
    }
    struct sched_param sp = { .sched_priority = 62 };
    int prio_rc = pthread_setschedparam(pthread_self(), SCHED_FIFO, &sp);

    uint64_t t0 = mono_ns();
    if (kill((pid_t)pid, SIGSTOP) == -1) {
        int e = errno;
        printf("{\"tool\":\"vg_hold\",\"pid\":%ld,\"ok\":false,\"step\":\"stop\",\"err\":\"%s\"}\n",
               pid, strerror(e));
        return VG_EXIT_DENIED;
    }

    struct timespec until;
    uint64_t end_ns = t0 + (uint64_t)ms * 1000000ULL;
    until.tv_sec = (time_t)(end_ns / 1000000000ULL);
    until.tv_nsec = (long)(end_ns % 1000000000ULL);
    while (!release_now) {
        int rc = clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &until, NULL);
        if (rc == 0) {
            break;                              /* time is up */
        }
        if (rc != EINTR) {
            break;                              /* never stay frozen on an error */
        }
    }

    int cont_rc = kill((pid_t)pid, SIGCONT);
    int cont_err = (cont_rc == -1) ? errno : 0;
    uint64_t held_ms = (mono_ns() - t0) / 1000000ULL;
    printf("{\"tool\":\"vg_hold\",\"pid\":%ld,\"ok\":%s,\"held_ms\":%llu,\"asked_ms\":%ld,"
           "\"released_early\":%s,\"prio62\":%s,\"err\":\"%s\"}\n",
           pid, cont_rc == 0 ? "true" : "false", (unsigned long long)held_ms, ms,
           release_now ? "true" : "false", prio_rc == EOK ? "true" : "false",
           cont_rc == 0 ? "" : strerror(cont_err));
    return cont_rc == 0 ? VG_EXIT_OK : VG_EXIT_CLEANUP;
}
