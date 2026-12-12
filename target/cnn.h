/*
 * cnn.h - the vision_ai model: a small convolutional neural network in plain C.
 *
 * The model is real (trained by tools/cnn/train.py, weights in cnn_weights.h); its input
 * frames are synthetic (camera.c). No framework, no heap: one call, fixed buffers.
 *   input : 32x32 grey frame (uint8)
 *   output: proposed joint angle, millidegrees (0..90000 for parts on the belt)
 */
#ifndef CNN_H
#define CNN_H

#include <stdint.h>

#define CNN_PARAMS 11825        /* checked against the weight arrays at compile time */

float cnn_infer(const uint8_t px[32 * 32]);

#endif
