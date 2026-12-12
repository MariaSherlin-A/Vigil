/*
 * brake_ctl.c - the simulated vehicle's brake loop: one step every period (default 10 ms).
 *
 * SIMULATION - drives no hardware. Each step reads the wheel speed from /dev/wheel and writes
 * a brake pressure back: cruise, brake to a stop, hold, release, again and again.
 *
 * Same QNX shape as arm_ctl (timer pulses at a real-time priority, commands on a named
 * channel), but its own program: Vigil tests it from a contract alone. All driver calls in a
 * step share one time budget (TimerTimeout), so a frozen or crashed driver cannot hold the loop.
 *
 * Usage: brake_ctl [-p period_us] [-r priority] [-t sensor_timeout_us]
 *        (defaults: 10000 us, priority 30, 3000 us)
 */
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <sched.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <sys/dispatch.h>
#include <sys/neutrino.h>
#include "vigil.h"          /* the command header (VIGIL_GET_STATS, VIGIL_SET_PRIO) */
#include "brake.h"

#define PULSE_STEP (_PULSE_CODE_MINAVAIL + 1)

static brake_stats_t st;
static int chid, self_coid, wheel_fd = -1;
static timer_t timer_id;
static int timer_ok;
static uint64_t hold_until;     /* ClockCycles: end of the "stopped" hold */

static int arm_timer(void)
{
    struct sigevent ev;
    SIGEV_PULSE_INIT(&ev, self_coid, (int)st.priority, PULSE_STEP, 0);
    if (timer_ok) {
        timer_delete(timer_id);
        timer_ok = 0;
    }
    if (timer_create(CLOCK_MONOTONIC, &ev, &timer_id) == -1) {
        return -1;
    }
    timer_ok = 1;
    struct itimerspec its;
    its.it_value.tv_sec = its.it_interval.tv_sec = st.period_us / 1000000;
    its.it_value.tv_nsec = its.it_interval.tv_nsec = (st.period_us % 1000000) * 1000L;
    return timer_settime(timer_id, 0, &its, NULL);
}

static int set_priority(int prio)
{
    if (prio < 1 || prio > 63) {
        return EINVAL;
    }
    st.priority = (uint32_t)prio;
    struct sched_param sp = { .sched_priority = prio };
    int rc = pthread_setschedparam(pthread_self(), SCHED_FIFO, &sp);
    if (rc == EOK && arm_timer() == -1) {
        rc = errno;
    }
    return rc;
}

/* One time budget per step for ALL driver calls together. Each call used to get its own
 * full limit, so a frozen driver could cost a read limit plus a write limit in one 10 ms step:
 * Vigil's hang attack found misses (9/403). Returns 0 when the budget is spent. */
static uint64_t budget_end;
static int limit(void)
{
    uint64_t now = ClockCycles();
    if (now >= budget_end) {
        return 0;
    }
    uint64_t ns = (budget_end - now) * 1000000000ULL / SYSPAGE_ENTRY(qtime)->cycles_per_sec;
    (void)TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_SEND | _NTO_TIMEOUT_REPLY, NULL, &ns, NULL);
    return 1;
}

/* A failed driver call: count it; a dead driver is reopened next step. */
static void driver_failed(void)
{
    if (errno == ETIMEDOUT) {
        st.sensor_timeouts++;
        return;
    }
    st.sensor_errors++;
    if (wheel_fd >= 0) {
        close(wheel_fd);
        wheel_fd = -1;
    }
}

/* One brake step: sense, decide, act. */
static void step(void)
{
    st.cycles++;
    budget_end = ClockCycles() + (uint64_t)st.sensor_timeout_us * SYSPAGE_ENTRY(qtime)->cycles_per_sec / 1000000ULL;
    if (wheel_fd < 0) {
        (void)limit();              /* opening reaches the driver too: same budget */
        wheel_fd = open(WHEEL_PATH, O_RDWR);
        if (wheel_fd < 0) {
            st.sensor_errors++;
            return;
        }
    }
    char buf[64];
    errno = 0;
    if (!limit()) {
        st.sensor_timeouts++;       /* the open used the whole budget */
        return;
    }
    ssize_t r = read(wheel_fd, buf, sizeof(buf) - 1);
    if (r <= 0) {
        driver_failed();            /* keep the last pressure, keep the deadline */
        return;
    }
    buf[r] = '\0';
    unsigned v;
    if (sscanf(buf, "speed_mmps=%u", &v) == 1) {
        st.speed_mmps = v;
    }
    uint32_t want = st.pressure_pct;
    uint64_t now = ClockCycles();
    if (st.state == 0 && st.speed_mmps >= CRUISE_MMPS - 100) {
        st.state = 1;               /* at cruise speed: brake to a stop */
        want = 60;
    } else if (st.state == 1 && st.speed_mmps == 0) {
        st.state = 2;               /* stopped: hold for one second */
        st.stops++;
        want = 30;
        hold_until = now + SYSPAGE_ENTRY(qtime)->cycles_per_sec;
    } else if (st.state == 2 && now >= hold_until) {
        st.state = 0;               /* release and speed up again */
        want = 0;
    }
    if (want != st.pressure_pct) {
        char cmd[24];
        int n = snprintf(cmd, sizeof(cmd), "pressure=%u", want);
        errno = 0;
        if (!limit()) {
            st.sensor_timeouts++;   /* no budget left this step: write next step */
            return;
        }
        if (write(wheel_fd, cmd, (size_t)n) != n) {
            driver_failed();        /* try again next step */
            return;
        }
        st.pressure_pct = want;
    }
}

int main(int argc, char *argv[])
{
    int opt, prio = 30;
    st.period_us = 10000;
    st.sensor_timeout_us = 3000;
    while ((opt = getopt(argc, argv, "p:r:t:")) != -1) {
        if (opt == 'p') st.period_us = (uint32_t)atoi(optarg);
        if (opt == 'r') prio = atoi(optarg);
        if (opt == 't') st.sensor_timeout_us = (uint32_t)atoi(optarg);
    }
    if (st.period_us < 500) st.period_us = 500;
    if (st.sensor_timeout_us < 100 || st.sensor_timeout_us > 1000000) st.sensor_timeout_us = 3000;
    st.pid = getpid();

    name_attach_t *att = name_attach(NULL, BRAKE_NAME, 0);
    if (att == NULL) {
        perror("brake_ctl: name_attach");
        return EXIT_FAILURE;
    }
    chid = att->chid;
    self_coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);
    if (self_coid == -1 || set_priority(prio) != EOK) {
        perror("brake_ctl: setup");
        return EXIT_FAILURE;
    }
    printf("brake_ctl: period %u us, priority %d (SIMULATION - drives no hardware)\n", st.period_us, prio);

    for (;;) {
        union { struct _pulse pulse; vigil_cmd_t cmd; uint16_t type; } msg;
        struct _msg_info info;
        int rcvid = MsgReceive(chid, &msg, sizeof(msg), &info);
        if (rcvid == -1) {
            continue;
        }
        if (rcvid == 0) {
            if (msg.pulse.code == PULSE_STEP) {
                step();
            } else if (msg.pulse.code == _PULSE_CODE_DISCONNECT) {
                ConnectDetach(msg.pulse.scoid);
            }
            continue;
        }
        if (msg.type == _IO_CONNECT) {
            MsgReply(rcvid, EOK, NULL, 0);
            continue;
        }
        /* Anyone connected may read the stats; only root may command the brake loop. */
        if (msg.cmd.type != VIGIL_GET_STATS) {
            struct _client_info ci;
            if (ConnectClientInfo(info.scoid, &ci, 0) == -1 || ci.cred.euid != 0) {
                st.refused_cmds++;
                MsgError(rcvid, EPERM);
                continue;
            }
        }
        if (msg.cmd.type == VIGIL_GET_STATS) {
            MsgReply(rcvid, EOK, &st, sizeof(st));
        } else if (msg.cmd.type == VIGIL_SET_PRIO) {
            if (msg.cmd.arg < 1 || msg.cmd.arg > 63) {
                MsgError(rcvid, EINVAL);
                continue;
            }
            MsgReply(rcvid, EOK, NULL, 0);      /* reply first (Vigil's G1 lesson) */
            (void)set_priority(msg.cmd.arg);
        } else {
            MsgError(rcvid, ENOSYS);
        }
    }
}
