/*
 * cnn_test.c - C tests for the vision_ai model, run on QNX (B3, B8).
 *   1. generator parity: camera.c makes the same bytes as tools/cnn/frames.py (golden frames)
 *   2. model parity: cnn_infer() matches the PyTorch outputs within CNN_TOL_MDEG
 *   3. inference time per frame on this machine (median and 99th percentile of N runs)
 * Prints one JSON line. Exit 0 if 1 and 2 pass, 1 otherwise.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <sys/neutrino.h>
#include <sys/syspage.h>
#include "camera.h"
#include "cnn.h"
#include "cnn_golden.h"

#define CNN_TOL_MDEG 10.0f      /* 0.01 degree: float32 summation order differs from PyTorch */
#define RUNS 200

static int cmp_u64(const void *a, const void *b)
{
    uint64_t x = *(const uint64_t *)a, y = *(const uint64_t *)b;
    return x < y ? -1 : x > y;
}

int main(void)
{
    cam_rng_t r;
    cam_seed(&r, GOLDEN_SEED);
    uint8_t px[32 * 32];
    int frames_ok = 0;
    float worst = 0.0f;
    for (int i = 0; i < GOLDEN_N; i++) {
        int cx10 = (int)cam_rand(&r, CAM_CX10_MIN, CAM_CX10_MAX);    /* as frames.dataset() */
        cam_frame(&r, cx10, px);
        if (memcmp(px, golden_px[i], sizeof(px)) == 0 && cam_mdeg_of(cx10) == golden_label_mdeg[i]) {
            frames_ok++;
        }
        float d = fabsf(cnn_infer(golden_px[i]) - golden_python_mdeg[i]);
        if (d > worst) {
            worst = d;
        }
    }
    static uint64_t t[RUNS];
    for (int i = 0; i < RUNS; i++) {
        uint64_t c0 = ClockCycles();
        volatile float y = cnn_infer(golden_px[i % GOLDEN_N]);
        (void)y;
        t[i] = ClockCycles() - c0;
    }
    qsort(t, RUNS, sizeof(t[0]), cmp_u64);
    double cps = (double)SYSPAGE_ENTRY(qtime)->cycles_per_sec;
    int pass = frames_ok == GOLDEN_N && worst <= CNN_TOL_MDEG;
    printf("{\"test\":\"cnn_test\",\"pass\":%s,\"golden_frames\":%d,\"frames_identical\":%d,"
           "\"max_abs_diff_mdeg\":%.4f,\"tolerance_mdeg\":%.1f,\"params\":%d,\"runs\":%d,"
           "\"infer_us_p50\":%.0f,\"infer_us_p99\":%.0f,"
           "\"label\":\"QEMU x86_64 software emulation; SIMULATION frames\"}\n",
           pass ? "true" : "false", GOLDEN_N, frames_ok, worst, CNN_TOL_MDEG, CNN_PARAMS, RUNS,
           t[RUNS / 2] * 1e6 / cps, t[RUNS * 99 / 100] * 1e6 / cps);
    return pass ? 0 : 1;
}
