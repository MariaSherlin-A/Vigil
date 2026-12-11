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
 * Usage: guardian [-d path_to_joint_sensor] [-a alarm_limit_ms]
 */
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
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

int main(int argc, char *argv[])
{
    int opt;
    st.alarm_limit_us = 500000;                 /* default limit: 500 ms */
    while ((opt = getopt(argc, argv, "d:a:")) != -1) {
        if (opt == 'd') {
            driver = optarg;
        } else if (opt == 'a') {
            st.alarm_limit_us = (uint32_t)atoi(optarg) * 1000U;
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
    printf("guardian: watching joint_sensor pid %d (SIMULATION)\n", st.sensor_pid);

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
        } else {
            MsgError(rcvid, ENOSYS);
        }
    }
}
