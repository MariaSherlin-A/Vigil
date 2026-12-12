/*
 * camera.h - simulated camera over a conveyor: 32x32 grey frames of one part.
 *
 * SIMULATION - there is no camera. The generator is the C twin of tools/cnn/frames.py
 * (same integer arithmetic, same xorshift32 random numbers), so the frames vision_ai sees
 * come from the distribution its CNN was trained on. cnn_test checks they are byte-identical.
 */
#ifndef CAMERA_H
#define CAMERA_H

#include <stdint.h>

#define CAM_W 32
#define CAM_H 32
#define CAM_CX10_MIN 20         /* part centre x, tenths of a pixel: 2.0 px = 0 deg   */
#define CAM_CX10_MAX 290        /* 29.0 px = 90 deg                                   */

typedef struct { uint32_t s; } cam_rng_t;

void     cam_seed(cam_rng_t *r, uint32_t seed);
uint32_t cam_rand(cam_rng_t *r, int lo, int hi);               /* inclusive */
int      cam_mdeg_of(int cx10);                                 /* label of a part position */
int      cam_cx10_of(int mdeg);
void     cam_frame(cam_rng_t *r, int cx10, uint8_t px[CAM_H * CAM_W]);

#endif
