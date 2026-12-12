/*
 * brake_sup.c - starts wheel_sensor and starts it again whenever it exits or crashes.
 *
 * SIMULATION tooling for the brake-loop target. Added after Vigil's crash attack found that
 * nothing restarted the wheel-speed driver: once it crashed, the brake loop ran blind for good.
 * (The arm has the same job done by guardian.c, which also watches for a hung driver.)
 *
 * QNX feature shown: a driver is an ordinary process, so a small supervisor can restart it
 * without touching the brake loop or the kernel.
 *
 * Usage: brake_sup [path]   (default /system/bin/wheel_sensor)
 */
#include <errno.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <unistd.h>
#include <sys/wait.h>

extern char **environ;

int main(int argc, char *argv[])
{
    char *path = argc > 1 ? argv[1] : "/system/bin/wheel_sensor";
    char *child_argv[] = { "wheel_sensor", NULL };
    unsigned restarts = 0;
    printf("brake_sup: supervising %s (SIMULATION)\n", path);
    for (;;) {
        pid_t pid;
        int rc = posix_spawn(&pid, path, NULL, NULL, child_argv, environ);
        if (rc != 0) {
            fprintf(stderr, "brake_sup: cannot start %s: %d\n", path, rc);
            struct timespec wait = { 0, 200000000L };      /* try again in 200 ms */
            nanosleep(&wait, NULL);
            continue;
        }
        int status;
        while (waitpid(pid, &status, 0) == -1 && errno == EINTR) {
        }
        restarts++;
        if (WIFSIGNALED(status)) {
            printf("brake_sup: wheel_sensor killed by signal %d; restart %u\n", WTERMSIG(status), restarts);
        } else {
            printf("brake_sup: wheel_sensor exited (%d); restart %u\n", WEXITSTATUS(status), restarts);
        }
        fflush(stdout);
    }
}
