/*
 * vigil.h - shared definitions for the Vigil programs that run on QNX 8.0.
 *
 * SIMULATION - drives no hardware. The robot arm, its sensor and its AI are simulated.
 *
 * The Vigil programs talk to each other with QNX native message passing:
 * a server registers a name with name_attach(), a client finds it with
 * name_open() and sends a small fixed-size message with MsgSend().
 * This header holds those message layouts so client and server agree.
 */
#ifndef VIGIL_H
#define VIGIL_H

#include <stdint.h>
#include <sys/iomsg.h>      /* _IO_MAX: our message types must start above it */
#include <sys/neutrino.h>   /* struct _pulse, ClockCycles() */
#include <sys/syspage.h>    /* SYSPAGE_ENTRY(qtime)->cycles_per_sec */

/* Names registered with name_attach(). They appear under /dev/name/local/. */
#define VIGIL_ARM_NAME   "vigil_arm"
#define VIGIL_AI_NAME   "vigil_ai"
#define VIGIL_GUARD_NAME  "vigil_guard"

/* Command codes. Starting above _IO_MAX keeps them apart from the
 * standard I/O messages (open, close...) that name_open() also sends. */
enum vigil_cmd_type {
    VIGIL_GET_STATS = _IO_MAX + 1,  /* reply with the server's stats struct   */
    VIGIL_SET_PRIO,                 /* arg = new thread priority             */
    VIGIL_SET_LOAD,                 /* vision_ai only: arg 1 = on, 0 = off   */
    VIGIL_PROBE,                    /* vision_ai only: try forbidden actions */
    VIGIL_LOCKDOWN,                 /* vision_ai only: drop + lock abilities */
    VIGIL_RESET,                    /* arm_ctl only: zero the counters      */
    VIGIL_SET_WATCHDOG,             /* guardian only: arg = hang limit ms, 0 = off */
    VIGIL_SET_FEED,                 /* vision_ai only: arg = ms of "wrong" frames, 0 = normal */
    VIGIL_SET_SENSOR_TIMEOUT,       /* arm_ctl only: arg = sensor read limit in ms, 0 = wait forever */
    VIGIL_SET_PERIOD,               /* arm_ctl only: arg = loop period in us (500..1000000) */
};

/* Every command is this small header. */
typedef struct {
    uint16_t type;      /* one of enum vigil_cmd_type */
    uint16_t pad;
    int32_t  arg;       /* meaning depends on type */
} vigil_cmd_t;

/* What a server receives: either a pulse (timer tick, disconnect) or a command. */
typedef union {
    struct _pulse pulse;
    uint16_t      type;
    vigil_cmd_t   cmd;
} vigil_msg_t;

/* Pulse code used by arm_ctl's periodic timer. */
#define VIGIL_PULSE_TICK  (_PULSE_CODE_MINAVAIL + 1)

/* vision_ai -> arm_ctl: "point the joint here" (value = millidegrees). A pulse, never a
 * message: the AI can never make the arm loop wait for it. AI proposes, safety decides. */
#define VIGIL_PULSE_PROPOSE (_PULSE_CODE_MINAVAIL + 2)

/* arm_ctl's safety limits for the joint target (outside: beyond the guard fence). */
#define VIGIL_SAFE_MIN_MDEG  15000
#define VIGIL_SAFE_MAX_MDEG  75000
#define VIGIL_PROPOSAL_MAX_AGE_MS 300   /* older proposals are ignored: the arm holds */

/* Number of lateness histogram buckets (see arm_ctl.c for the edges). */
#define VIGIL_HIST_BUCKETS 8

/* arm_ctl -> agent */
typedef struct {
    uint32_t period_us;         /* arm loop period (deadline = one period)     */
    uint32_t priority;          /* current priority of the arm thread          */
    uint64_t cycles;            /* arm steps run since last reset              */
    uint64_t misses;            /* cycles that finished after their deadline   */
    uint32_t last_late_us;      /* how late the last cycle started             */
    uint32_t max_late_us;       /* worst lateness since last reset             */
    uint32_t joint_mdeg;        /* last joint angle, millidegrees              */
    uint32_t sensor_errors;     /* cycles where /dev/joints could not be read    */
    uint32_t hist[VIGIL_HIST_BUCKETS]; /* lateness histogram                   */
    int32_t  pid;               /* arm_ctl's process id                       */
    int32_t  target_mdeg;       /* joint target arm_ctl is driving to          */
    uint32_t proposals;         /* proposals received from vision_ai           */
    uint32_t refused;           /* ... refused: outside the safe zone          */
    int32_t  last_proposal_mdeg;
    int32_t  target_min_mdeg;   /* lowest / highest target used since reset    */
    int32_t  target_max_mdeg;
    uint32_t refused_cmds;      /* commands refused because the sender is not root */
    uint32_t sensor_timeouts;   /* sensor calls cut off by the read limit      */
    uint32_t sensor_timeout_ms; /* the read limit, 0 = wait forever            */
} vigil_arm_stats_t;

/* vision_ai -> agent */
typedef struct {
    uint32_t priority;          /* priority of the load threads                */
    uint32_t load_on;           /* 1 while the simulated AI load is running    */
    uint32_t threads;           /* number of load threads                      */
    uint32_t locked;            /* 1 after VIGIL_LOCKDOWN                      */
    int32_t  pid;
    uint32_t frames;            /* camera frames run through the CNN           */
    uint32_t infer_us_last;     /* inference time of the last frame            */
    uint32_t infer_us_p50;      /* median / 99th percentile over the last 256  */
    uint32_t infer_us_p99;
    uint32_t mae_mdeg;          /* mean |answer - true angle| over the last 256 */
    uint32_t proposed_outside;  /* answers outside the arm's safe zone         */
    uint32_t feed_wrong;        /* 1 while the camera shows "wrong" frames      */
    int32_t  part_mdeg;         /* true angle of the part in the last frame     */
    int32_t  answer_mdeg;       /* the CNN's answer for the last frame          */
} vigil_ai_stats_t;

/* Result of one forbidden action tried by vision_ai (VIGIL_PROBE). */
typedef struct {
    char     action[40];        /* short name, e.g. "signal_arm"             */
    int32_t  allowed;           /* 1 = the OS let it through, 0 = denied       */
    int32_t  err;               /* errno when denied                           */
} vigil_probe_t;

#define VIGIL_PROBES 3
typedef struct {
    uint32_t      locked;       /* was vision_ai locked down when it probed?   */
    vigil_probe_t probe[VIGIL_PROBES];
} vigil_probe_reply_t;

/* guardian -> agent */
typedef struct {
    int32_t  sensor_pid;        /* current joint_sensor process id              */
    uint32_t restarts;          /* how many times guardian restarted it        */
    uint32_t last_recovery_us;  /* death -> /dev/joints available again          */
    uint32_t alarm;             /* 1 if the last recovery was too slow         */
    uint32_t alarm_limit_us;    /* the "too slow" limit                        */
    uint64_t last_restart_ns;   /* CLOCK_MONOTONIC time of the last restart    */
    uint32_t watchdog_ms;       /* hang limit: a read blocked this long = hung, 0 = off */
    uint32_t hang_kills;        /* times the watchdog killed a hung driver     */
    uint32_t last_hang_us;      /* how long the read had been blocked at the kill */
    uint32_t pad;
} vigil_guard_stats_t;

/* Convert a ClockCycles() difference to microseconds. */
static inline uint64_t vigil_cycles_to_us(uint64_t cycles)
{
    return cycles * 1000000ULL / SYSPAGE_ENTRY(qtime)->cycles_per_sec;
}

#endif /* VIGIL_H */
