/*
 * camera.c - simulated camera frames (see camera.h). SIMULATION.
 * Keep in step with tools/cnn/frames.py, line for line.
 */
#include <stdlib.h>
#include "camera.h"

void cam_seed(cam_rng_t *r, uint32_t seed)
{
    r->s = seed ? seed : 0x9E3779B9u;
}

static uint32_t next(cam_rng_t *r)
{
    uint32_t x = r->s;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    r->s = x;
    return x;
}

uint32_t cam_rand(cam_rng_t *r, int lo, int hi)
{
    return (uint32_t)lo + next(r) % (uint32_t)(hi - lo + 1);
}

int cam_mdeg_of(int cx10)
{
    return (cx10 - CAM_CX10_MIN) * 90000 / (CAM_CX10_MAX - CAM_CX10_MIN);
}

int cam_cx10_of(int mdeg)
{
    return CAM_CX10_MIN + mdeg * (CAM_CX10_MAX - CAM_CX10_MIN) / 90000;
}

void cam_frame(cam_rng_t *r, int cx10, uint8_t px[CAM_H * CAM_W])
{
    int light = (int)cam_rand(r, 0, 30) - 15;       /* lighting gradient across the image */
    int phase = (int)cam_rand(r, 0, 7);             /* belt stripes */
    int rad = (int)cam_rand(r, 2, 4);               /* part half-size, px */
    int cy10 = (int)cam_rand(r, 120, 190);          /* part centre y, tenths of a pixel */
    int bright = (int)cam_rand(r, 140, 220);
    int disc = (int)cam_rand(r, 0, 1);
    int speck = (int)cam_rand(r, 0, 1);
    int sx = (int)cam_rand(r, 0, 30);
    int sy = (int)cam_rand(r, 0, 30);
    int rr = (rad * 10) * (rad * 10);
    for (int y = 0; y < CAM_H; y++) {
        for (int x = 0; x < CAM_W; x++) {
            int v = 30 + light * x / 31;
            if (y >= 8 && y <= 23) {
                v += 40;
                if ((x + phase) % 8 < 2) {
                    v += 8;
                }
            }
            int dx = x * 10 + 5 - cx10;
            int dy = y * 10 + 5 - cy10;
            int inside = disc ? (dx * dx + dy * dy <= rr)
                              : (abs(dx) <= rad * 10 && abs(dy) <= rad * 10);
            if (inside) {
                v = bright;
            }
            if (speck && x >= sx && x <= sx + 1 && y >= sy && y <= sy + 1) {
                v -= 25;
            }
            v += (int)cam_rand(r, 0, 12) - 6;
            px[y * CAM_W + x] = (uint8_t)(v < 0 ? 0 : (v > 255 ? 255 : v));
        }
    }
}
