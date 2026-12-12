/*
 * brake.h - the second Vigil target: a simulated vehicle brake loop beside an infotainment AI.
 *
 * SIMULATION - drives no hardware. There is no vehicle, no wheel and no brake.
 * Shared by brake_ctl and wheel_sensor only; Vigil itself does not include this file.
 */
#ifndef BRAKE_H
#define BRAKE_H

#include <stdint.h>

#define BRAKE_NAME      "vigil_brake"       /* brake_ctl's command channel (name_attach) */
#define WHEEL_PATH      "/dev/wheel"        /* wheel_sensor's device                     */
#define CRUISE_MMPS     25000               /* 25 m/s = 90 km/h                          */

/* brake_ctl's numbers, the reply to VIGIL_GET_STATS on BRAKE_NAME. */
typedef struct {
    int32_t  pid;
    uint32_t period_us;
    uint32_t priority;
    uint32_t state;             /* 0 cruise, 1 braking, 2 stopped                 */
    uint64_t cycles;
    uint32_t speed_mmps;        /* last wheel speed read                          */
    uint32_t pressure_pct;      /* brake pressure last written, 0..100            */
    uint32_t stops;             /* completed stops                                */
    uint32_t sensor_timeouts;   /* reads that hit the time limit                  */
    uint32_t sensor_errors;     /* reads that failed (driver gone)                */
    uint32_t sensor_timeout_us; /* the time limit on every driver call            */
    uint32_t refused_cmds;      /* commands refused (sender not root)             */
    uint32_t pad;
} brake_stats_t;

#endif
