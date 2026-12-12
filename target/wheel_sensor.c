/*
 * wheel_sensor.c - a simulated wheel-speed sensor and brake actuator driver.
 *
 * SIMULATION - drives no hardware. There is no vehicle: this driver simulates one. brake_ctl
 * writes "pressure=N" (0..100 %); each read reports the speed, which falls by up to 8 m/s^2
 * at full pressure and, with no pressure, rises back toward 25 m/s at 2 m/s^2 (time-based).
 *
 * A QNX resource manager, like joint_sensor: /dev/wheel is served by this ordinary process.
 *
 * Usage: wheel_sensor
 */
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <sys/iofunc.h>
#include <sys/dispatch.h>
#include <sys/neutrino.h>
#include "brake.h"

#define DECEL_FULL_MMPS2  8000          /* at 100 % pressure */
#define ACCEL_MMPS2       2000          /* with no pressure  */

static resmgr_connect_funcs_t connect_funcs;
static resmgr_io_funcs_t      io_funcs;
static iofunc_attr_t          attr;

static long speed_mmps = CRUISE_MMPS, pressure_pct;
static unsigned long seq;
static struct timespec last;
static char reading[64];        /* static: the reply is sent after io_read returns */

/* Advance the simulated vehicle to now. */
static void move(void)
{
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC, &now);
    long long dt_us = (now.tv_sec - last.tv_sec) * 1000000LL + (now.tv_nsec - last.tv_nsec) / 1000;
    last = now;
    long dv = pressure_pct > 0 ? -(long)(dt_us * DECEL_FULL_MMPS2 * pressure_pct / 100 / 1000000LL)
                               : (long)(dt_us * ACCEL_MMPS2 / 1000000LL);
    speed_mmps += dv;
    if (speed_mmps < 0) speed_mmps = 0;
    if (speed_mmps > CRUISE_MMPS) speed_mmps = CRUISE_MMPS;
}

static int io_read(resmgr_context_t *ctp, io_read_t *msg, RESMGR_OCB_T *ocb)
{
    int status = iofunc_read_verify(ctp, msg, ocb, NULL);
    if (status != EOK) {
        return status;
    }
    if ((msg->i.xtype & _IO_XTYPE_MASK) != _IO_XTYPE_NONE) {
        return ENOSYS;
    }
    move();
    seq++;
    int len = snprintf(reading, sizeof(reading), "speed_mmps=%ld seq=%lu\n", speed_mmps, seq);
    size_t want = _IO_READ_GET_NBYTES(msg);
    size_t n = ((size_t)len < want) ? (size_t)len : want;
    _IO_SET_READ_NBYTES(ctp, n);
    SETIOV(ctp->iov, reading, n);
    return _RESMGR_NPARTS(1);
}

/* "pressure=N" sets the brake pressure (only the owner, root, may write: mode 0644). */
static int io_write(resmgr_context_t *ctp, io_write_t *msg, RESMGR_OCB_T *ocb)
{
    int status = iofunc_write_verify(ctp, msg, ocb, NULL);
    if (status != EOK) {
        return status;
    }
    if ((msg->i.xtype & _IO_XTYPE_MASK) != _IO_XTYPE_NONE) {
        return ENOSYS;
    }
    char buf[32];
    size_t n = _IO_WRITE_GET_NBYTES(msg);
    if (n == 0 || n >= sizeof(buf)) {
        return EINVAL;
    }
    if (resmgr_msgget(ctp, buf, n, sizeof(msg->i)) != (ssize_t)n) {
        return EFAULT;
    }
    buf[n] = '\0';
    long p;
    if (sscanf(buf, "pressure=%ld", &p) != 1 || p < 0 || p > 100) {
        return EINVAL;
    }
    move();
    pressure_pct = p;
    _IO_SET_WRITE_NBYTES(ctp, n);
    return EOK;
}

int main(void)
{
    /* No _NTO_CHF_UNBLOCK, as in joint_sensor (Vigil's G6 finding): a client whose time limit
     * expires is released by the kernel even if this driver is frozen. */
    int chid = ChannelCreate(_NTO_CHF_DISCONNECT);
    dispatch_t *dpp = chid == -1 ? NULL : dispatch_create_channel(chid, 0);
    if (dpp == NULL) {
        perror("wheel_sensor: channel");
        return EXIT_FAILURE;
    }
    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &connect_funcs, _RESMGR_IO_NFUNCS, &io_funcs);
    io_funcs.read = io_read;
    io_funcs.write = io_write;
    clock_gettime(CLOCK_MONOTONIC, &last);
    iofunc_attr_init(&attr, S_IFCHR | 0644, NULL, NULL);
    resmgr_attr_t rattr;
    memset(&rattr, 0, sizeof(rattr));
    if (resmgr_attach(dpp, &rattr, WHEEL_PATH, _FTYPE_ANY, 0, &connect_funcs, &io_funcs, &attr) == -1) {
        perror("wheel_sensor: resmgr_attach");
        return EXIT_FAILURE;
    }
    dispatch_context_t *ctp = dispatch_context_alloc(dpp);
    if (ctp == NULL) {
        perror("wheel_sensor: dispatch_context_alloc");
        return EXIT_FAILURE;
    }
    printf("wheel_sensor: serving %s (SIMULATION - drives no hardware)\n", WHEEL_PATH);
    for (;;) {
        if (dispatch_block(ctp) == NULL) {
            if (errno == EINTR) {
                continue;
            }
            perror("wheel_sensor: dispatch_block");
            return EXIT_FAILURE;
        }
        dispatch_handler(ctp);
    }
}
