/*
 * guardian.c - starts the sensor driver and restarts it when it dies.
 *
 * SIMULATION - drives no hardware.
 *
 * QNX feature shown: MICROKERNEL FAULT ISOLATION. The driver is an ordinary
 * process, so when it crashes the kernel and the arm loop carry on.
 * guardian is the driver's parent: waitpid() returns the moment it dies,
 * and guardian starts a new copy and times the recovery.
 *
 * Added after Vigil's hang attack (G4): a frozen driver never dies, so waitpid()
 * never fires, and arm_ctl stays blocked in read(). The watchdog asks the driver
 * for a reading every HB_PERIOD_MS. If one call to the driver stays unanswered for
 * longer than the hang limit, guardian kills the driver: the kernel then fails the
 * blocked reads (arm_ctl's included) and the restart path above brings a new copy.
 *
 * Usage: guardian [-d path_to_joint_sensor] [-a alarm_limit_ms] [-w hang_limit_ms, 0 = off]
 */
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <signal.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <sys/dispatch.h>
#include <sys/wait.h>
#include "vigil.h"

extern char **environ;

static vigil_guard_stats_t st;
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER; /* guards st */
static const char *driver = "/system/bin/joint_sensor";

#define HB_PERIOD_MS    20      /* the watchdog asks the driver this often      */
#define CHECK_PERIOD_MS 5       /* and checks for a stuck call this often       */
#define WATCHDOG_MS     50      /* default hang limit                           */

/* ClockCycles() when the heartbeat thread entered a call to the driver, 0 = not in one. */
static uint64_t hb_since;

/* Start one copy of the driver; returns its pid or -1. */
static pid_t start_driver(void)
{
    char *args[] = { (char *)driver, NULL };
    pid_t pid;
    int rc = posix_spawn(&pid, driver, NULL, NULL, args, environ);
    if (rc != EOK) {
        fprintf(stderr, "guardian: spawn: %s\n", strerror(rc));
        return -1;
    }
    return pid;
}

/* Wait until /dev/joints really answers a read. 1 = ready, 0 = gave up. */
static int wait_ready(void)
{
    char buf[64];
    for (int i = 0; i < 3000; i++) {            /* give up after about 3 s */
        int fd = open("/dev/joints", O_RDONLY);
        if (fd >= 0) {
            ssize_t n = read(fd, buf, sizeof(buf));
            close(fd);
            if (n > 0) {
                return 1;
            }
        }
        usleep(1000);
    }
    return 0;
}

/* Thread: sleep in waitpid() until the driver dies, then bring it back. */
static void *watch(void *arg)
{
    (void)arg;
    for (;;) {
        int status;
        if (waitpid(-1, &status, 0) == -1) {    /* -1 = any child of ours */
            if (errno == EINTR) {
                continue;
            }
            sleep(1);                           /* no child: start one below */
        }
        uint64_t t0 = ClockCycles();            /* clock starts at the death */
        pid_t pid = start_driver();
        int ready = (pid > 0) && wait_ready();
        uint64_t us = vigil_cycles_to_us(ClockCycles() - t0);

        struct timespec ts;
        clock_gettime(CLOCK_MONOTONIC, &ts);
        pthread_mutex_lock(&lock);
        st.sensor_pid = pid;
        st.restarts++;
        st.last_recovery_us = (uint32_t)us;
        st.alarm = (!ready || us > st.alarm_limit_us);
        st.last_restart_ns = (uint64_t)ts.tv_sec * 1000000000ULL + (uint64_t)ts.tv_nsec;
        pthread_mutex_unlock(&lock);
    }
    return NULL;
}

static void sleep_ms(long ms)
{
    struct timespec ts = { ms / 1000, (ms % 1000) * 1000000L };
    while (nanosleep(&ts, &ts) == -1 && errno == EINTR) {
    }
}

/* Thread: one reading from the driver every HB_PERIOD_MS. A frozen driver blocks
 * this thread in open() or read(); hb_since tells the checker since when. */
static void *heartbeat(void *arg)
{
    (void)arg;
    int fd = -1;
    char buf[64];
    for (;;) {
        sleep_ms(HB_PERIOD_MS);
        __atomic_store_n(&hb_since, ClockCycles(), __ATOMIC_SEQ_CST);
        if (fd < 0) {
            fd = open("/dev/joints", O_RDONLY);
        }
        ssize_t n = (fd >= 0) ? read(fd, buf, sizeof(buf)) : -1;
        __atomic_store_n(&hb_since, 0, __ATOMIC_SEQ_CST);
        if (n <= 0 && fd >= 0) {        /* driver gone or restarted: open again */
            close(fd);
            fd = -1;
        }
    }
    return NULL;
}

/* Thread: kill the driver when one call to it has been stuck past the limit. */
static void *checker(void *arg)
{
    (void)arg;
    for (;;) {
        sleep_ms(CHECK_PERIOD_MS);
        uint64_t since = __atomic_load_n(&hb_since, __ATOMIC_SEQ_CST);
        pthread_mutex_lock(&lock);
        uint32_t limit_ms = st.watchdog_ms;
        pid_t pid = st.sensor_pid;
        pthread_mutex_unlock(&lock);
        if (limit_ms == 0 || since == 0 || pid <= 1) {
            continue;
        }
        uint64_t us = vigil_cycles_to_us(ClockCycles() - since);
        if (us < (uint64_t)limit_ms * 1000U) {
            continue;
        }
        if (kill(pid, SIGKILL) == 0) {
            pthread_mutex_lock(&lock);
            st.hang_kills++;
            st.last_hang_us = (uint32_t)us;
            pthread_mutex_unlock(&lock);
            fprintf(stderr, "guardian: joint_sensor pid %d hung %llu us: killed\n",
                    pid, (unsigned long long)us);
        }
        /* Wait for the stuck call to end, so the same hang is not counted twice. */
        for (int i = 0; i < 1000 && __atomic_load_n(&hb_since, __ATOMIC_SEQ_CST) == since; i++) {
            sleep_ms(1);
        }
    }
    return NULL;
}

int main(int argc, char *argv[])
{
    int opt;
    st.alarm_limit_us = 500000;                 /* default limit: 500 ms */
    st.watchdog_ms = WATCHDOG_MS;
    while ((opt = getopt(argc, argv, "d:a:w:")) != -1) {
        if (opt == 'd') {
            driver = optarg;
        } else if (opt == 'a') {
            st.alarm_limit_us = (uint32_t)atoi(optarg) * 1000U;
        } else if (opt == 'w') {
            int w = atoi(optarg);
            st.watchdog_ms = (w >= 0 && w <= 1000) ? (uint32_t)w : WATCHDOG_MS;
        }
    }
    st.sensor_pid = start_driver();
    if (st.sensor_pid == -1 || !wait_ready()) {
        fprintf(stderr, "guardian: the sensor driver did not start\n");
        return EXIT_FAILURE;
    }

    name_attach_t *att = name_attach(NULL, VIGIL_GUARD_NAME, 0);
    if (att == NULL) {
        perror("guardian: name_attach");
        return EXIT_FAILURE;
    }
    /* Run above the load task so recovery is never delayed by it. The watch
     * thread is created afterwards, so it inherits this priority. */
    struct sched_param sp = { .sched_priority = 35 };
    pthread_setschedparam(pthread_self(), SCHED_FIFO, &sp);
    pthread_t t;
    pthread_create(&t, NULL, watch, NULL);
    pthread_create(&t, NULL, heartbeat, NULL);
    pthread_create(&t, NULL, checker, NULL);
    printf("guardian: watching joint_sensor pid %d, hang limit %u ms (SIMULATION)\n",
           st.sensor_pid, st.watchdog_ms);

    for (;;) {
        vigil_msg_t msg;
        int rcvid = MsgReceive(att->chid, &msg, sizeof(msg), NULL);
        if (rcvid == -1) {
            continue;
        }
        if (rcvid == 0) {
            if (msg.pulse.code == _PULSE_CODE_DISCONNECT) {
                ConnectDetach(msg.pulse.scoid);
            }
        } else if (msg.type == _IO_CONNECT) {
            MsgReply(rcvid, EOK, NULL, 0);
        } else if (msg.cmd.type == VIGIL_GET_STATS) {
            pthread_mutex_lock(&lock);
            vigil_guard_stats_t copy = st;      /* consistent snapshot */
            pthread_mutex_unlock(&lock);
            MsgReply(rcvid, EOK, &copy, sizeof(copy));
        } else if (msg.cmd.type == VIGIL_SET_WATCHDOG) {
            if (msg.cmd.arg < 0 || msg.cmd.arg > 1000) {
                MsgError(rcvid, EINVAL);
            } else {
                pthread_mutex_lock(&lock);
                st.watchdog_ms = (uint32_t)msg.cmd.arg;
                pthread_mutex_unlock(&lock);
                MsgReply(rcvid, EOK, NULL, 0);
            }
        } else {
            MsgError(rcvid, ENOSYS);
        }
    }
}
