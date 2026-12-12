/*
 * cnn.c - forward pass of the vision_ai CNN (see cnn.h). Matches PyTorch:
 * Conv2d(3x3, padding 1) + ReLU + MaxPool2d(2), three times, then Linear + ReLU, Linear.
 * Tensors are [channel][y][x]; flatten order is the same as torch.flatten on NCHW.
 */
#include "cnn.h"
#include "cnn_weights.h"

#define SIZEOF_ARR(a) (sizeof(a) / sizeof((a)[0]))
_Static_assert(SIZEOF_ARR(cnn_c1_w) + SIZEOF_ARR(cnn_c1_b) + SIZEOF_ARR(cnn_c2_w) + SIZEOF_ARR(cnn_c2_b) +
               SIZEOF_ARR(cnn_c3_w) + SIZEOF_ARR(cnn_c3_b) + SIZEOF_ARR(cnn_f1_w) + SIZEOF_ARR(cnn_f1_b) +
               SIZEOF_ARR(cnn_f2_w) + SIZEOF_ARR(cnn_f2_b) == CNN_PARAMS, "weights do not match the model");

/* out[co][y][x] = relu(b[co] + sum_ci sum_ky sum_kx w[co][ci][ky][kx] * in[ci][y+ky-1][x+kx-1]) */
static void conv3x3_relu(const float *in, int cin, int n, const float *w, const float *b,
                         int cout, float *out)
{
    for (int co = 0; co < cout; co++) {
        for (int y = 0; y < n; y++) {
            for (int x = 0; x < n; x++) {
                float s = b[co];
                for (int ci = 0; ci < cin; ci++) {
                    const float *wk = w + ((co * cin + ci) * 9);
                    const float *ip = in + ci * n * n;
                    for (int ky = 0; ky < 3; ky++) {
                        int yy = y + ky - 1;
                        if (yy < 0 || yy >= n) {
                            continue;
                        }
                        for (int kx = 0; kx < 3; kx++) {
                            int xx = x + kx - 1;
                            if (xx >= 0 && xx < n) {
                                s += wk[ky * 3 + kx] * ip[yy * n + xx];
                            }
                        }
                    }
                }
                out[(co * n + y) * n + x] = s > 0.0f ? s : 0.0f;
            }
        }
    }
}

static void maxpool2(const float *in, int c, int n, float *out)
{
    int m = n / 2;
    for (int ch = 0; ch < c; ch++) {
        for (int y = 0; y < m; y++) {
            for (int x = 0; x < m; x++) {
                const float *p = in + (ch * n + 2 * y) * n + 2 * x;
                float v = p[0];
                if (p[1] > v) v = p[1];
                if (p[n] > v) v = p[n];
                if (p[n + 1] > v) v = p[n + 1];
                out[(ch * m + y) * m + x] = v;
            }
        }
    }
}

float cnn_infer(const uint8_t px[32 * 32])
{
    static float a[16 * 32 * 32], b[16 * 32 * 32];     /* ping-pong buffers, 64 KB each */
    for (int i = 0; i < 32 * 32; i++) {
        a[i] = px[i] / 255.0f;
    }
    conv3x3_relu(a, 1, 32, cnn_c1_w, cnn_c1_b, 8, b);   maxpool2(b, 8, 32, a);   /* 8x16x16 */
    conv3x3_relu(a, 8, 16, cnn_c2_w, cnn_c2_b, 16, b);  maxpool2(b, 16, 16, a);  /* 16x8x8 */
    conv3x3_relu(a, 16, 8, cnn_c3_w, cnn_c3_b, 16, b);  maxpool2(b, 16, 8, a);   /* 16x4x4 */
    float h[32];
    for (int o = 0; o < 32; o++) {
        float s = cnn_f1_b[o];
        for (int i = 0; i < 256; i++) {
            s += cnn_f1_w[o * 256 + i] * a[i];
        }
        h[o] = s > 0.0f ? s : 0.0f;
    }
    float y = cnn_f2_b[0];
    for (int i = 0; i < 32; i++) {
        y += cnn_f2_w[i] * h[i];
    }
    return y * 90000.0f;                                /* trained on angle / 90 deg */
}
