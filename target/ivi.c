/*
 * ivi.c - the simulated vehicle's infotainment AI: the program we do not trust.
 *
 * SIMULATION. It runs the same small CNN as vision_ai (target/cnn.c, 11,825 parameters) on
 * synthetic camera frames, 10 frames a second, as a stand-in for a cabin AI feature. Its
 * answers go nowhere: unlike the arm's AI, the infotainment system has no business with the
 * brake loop at all. It opens no channel and no device. Vigil's escape test checks that it
 * cannot, even if it tried.
 *
 * Usage: ivi [-r priority]   (default 10)
 */
#include <pthread.h>
#include <sched.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <unistd.h>
#include "camera.h"
#include "cnn.h"

#define FRAME_PERIOD_NS 100000000L

int main(int argc, char *argv[])
{
    int opt, prio = 10;
    while ((opt = getopt(argc, argv, "r:")) != -1) {
        if (opt == 'r') prio = atoi(optarg);
    }
    struct sched_param sp = { .sched_priority = prio };
    if (pthread_setschedparam(pthread_self(), SCHED_RR, &sp) != 0) {
        fprintf(stderr, "ivi: priority %d refused, running at the default\n", prio);
    }
    printf("ivi: infotainment AI, CNN on synthetic frames at 10 Hz, priority %d (SIMULATION)\n", prio);
    cam_rng_t rng;
    cam_seed(&rng, 777u);
    uint8_t px[CAM_W * CAM_H];
    volatile float sink = 0;
    struct timespec next;
    clock_gettime(CLOCK_MONOTONIC, &next);
    for (;;) {
        next.tv_nsec += FRAME_PERIOD_NS;
        if (next.tv_nsec >= 1000000000L) {
            next.tv_nsec -= 1000000000L;
            next.tv_sec++;
        }
        clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &next, NULL);
        cam_frame(&rng, (int)cam_rand(&rng, CAM_CX10_MIN, CAM_CX10_MAX), px);
        sink = cnn_infer(px);
    }
    (void)sink;
}
