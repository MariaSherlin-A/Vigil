/*
 * dose_ctl.c - the simulated infusion pump's dosing loop.
 *
 * SIMULATION - not a medical device. No motor is driven; a "dose step" is
 * just a reading of /dev/flow and some bookkeeping.
 *
 * QNX features shown:
 *  - TIMER PULSES: a periodic QNX timer sends this process a pulse (a tiny,
 *    non-blocking kernel message) every period. The loop wakes on each pulse.
 *  - REAL-TIME PRIORITIES: the pulse carries a priority, and the thread runs
 *    at that priority. A higher-priority thread always runs first, so if the
 *    dosing loop has the highest priority it is never late, however busy the
 *    rest of the system is. That is what Vigil proves.
 *  - MESSAGE PASSING: the same channel also receives commands from the Vigil
 *    agent (get stats, change priority) through name_attach()/MsgReceive().
 *
 * How lateness is measured: cycle n is due at base + n * period (ClockCycles
 * time). "Late" = how long after that moment the cycle actually started.
 * "Deadline miss" = the cycle finished more than one period after it was due,
 * or a whole period went by with no cycle at all (a skipped dose).
 *
 * Usage: dose_ctl [-p period_us] [-r priority]   (defaults: 100000 us, prio 12)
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
#include "vigil.h"

static vigil_dose_stats_t st;       /* everything the agent can ask for */
static int      chid;               /* our channel (from name_attach)   */
static int      self_coid;          /* connection to our own channel    */
static timer_t  timer_id;
static int      timer_ok;
static uint64_t period_cyc;         /* period in ClockCycles units      */
static uint64_t base_cyc;           /* when cycle 0 was due             */
static uint64_t n_due;              /* index of the cycle being run     */
static int      flow_fd = -1;       /* open handle to /dev/flow         */

/* Upper edges (us) of the lateness histogram buckets; the last is "more". */
static const uint32_t hist_edge_us[VIGIL_HIST_BUCKETS - 1] =
    { 100, 250, 500, 1000, 2000, 5000, 10000 };

/* (Re)start the periodic timer so its pulses carry the current priority. */
static int arm_timer(void)
{
    struct sigevent ev;
    SIGEV_PULSE_INIT(&ev, self_coid, (int)st.priority, VIGIL_PULSE_TICK, 0);

    if (timer_ok) {
        timer_delete(timer_id);
        timer_ok = 0;
    }
    if (timer_create(CLOCK_MONOTONIC, &ev, &timer_id) == -1) {
        perror("dose_ctl: timer_create");
        return -1;
    }
    timer_ok = 1;

    struct itimerspec its;
    its.it_value.tv_sec = its.it_interval.tv_sec = st.period_us / 1000000;
    its.it_value.tv_nsec = its.it_interval.tv_nsec = (st.period_us % 1000000) * 1000L;
    base_cyc = ClockCycles();       /* cycle 1 is due one period from now */
    n_due = 0;
    return timer_settime(timer_id, 0, &its, NULL);
}

/* Run our own thread at the given real-time priority (FIFO scheduling). */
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

/* Read one flow value from the sensor driver (reconnecting if it restarted). */
static void read_flow(void)
{
    char buf[64];
    if (flow_fd < 0) {
        flow_fd = open("/dev/flow", O_RDONLY);
    }
    ssize_t r = (flow_fd >= 0) ? read(flow_fd, buf, sizeof(buf) - 1) : -1;
    if (r <= 0) {
        st.sensor_errors++;         /* driver gone: keep last value, count it */
        if (flow_fd >= 0) {
            close(flow_fd);
            flow_fd = -1;
        }
        return;
    }
    buf[r] = '\0';
    unsigned v;
    if (sscanf(buf, "flow_mlh_x10=%u", &v) == 1) {
        st.flow_mlh_x10 = v;
    }
}

/* One dosing cycle, run when the timer pulse arrives. */
static void dose_cycle(void)
{
    uint64_t start = ClockCycles();

    /* Which period are we in? (A tenth of a period of slack, because a pulse
     * can arrive a hair before its nominal time.) */
    uint64_t now_n = (start - base_cyc + period_cyc / 10) / period_cyc;
    if (now_n <= n_due) {
        return;                     /* this period's dose was already given */
    }
    uint64_t skipped = now_n - n_due - 1;   /* whole periods with no dose */
    uint64_t due = base_cyc + (n_due + 1) * period_cyc;     /* oldest one owed */
    uint64_t late_us = (start > due) ? vigil_cycles_to_us(start - due) : 0;
    st.misses += skipped;
    st.cycles += skipped + 1;
    n_due = now_n;

    read_flow();                    /* the "dose step": sense, then act */

    uint64_t done = ClockCycles();
    if (done > base_cyc + (now_n + 1) * period_cyc) {
        st.misses++;                /* finished after its own deadline */
    }

    st.last_late_us = (uint32_t)late_us;
    if (late_us > st.max_late_us) {
        st.max_late_us = (uint32_t)late_us;
    }
    int b = 0;
    while (b < VIGIL_HIST_BUCKETS - 1 && late_us >= hist_edge_us[b]) {
        b++;
    }
    st.hist[b]++;
}

static void reset_stats(void)
{
    st.cycles = st.misses = 0;
    st.last_late_us = st.max_late_us = 0;
    st.sensor_errors = 0;
    memset(st.hist, 0, sizeof(st.hist));
}

int main(int argc, char *argv[])
{
    int opt, prio = 12;
    st.period_us = 100000;
    while ((opt = getopt(argc, argv, "p:r:")) != -1) {
        if (opt == 'p') {
            st.period_us = (uint32_t)atoi(optarg);
        } else if (opt == 'r') {
            prio = atoi(optarg);
        }
    }
    if (st.period_us < 500) {
        st.period_us = 500;
    }
    st.pid = getpid();
    period_cyc = (uint64_t)st.period_us * SYSPAGE_ENTRY(qtime)->cycles_per_sec / 1000000ULL;

    /* Register "vigil_dose" so the agent can find us with name_open(). */
    name_attach_t *att = name_attach(NULL, VIGIL_DOSE_NAME, 0);
    if (att == NULL) {
        perror("dose_ctl: name_attach");
        return EXIT_FAILURE;
    }
    chid = att->chid;
    /* A side-channel connection to ourselves: the timer sends pulses on it. */
    self_coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);
    if (self_coid == -1 || set_priority(prio) != EOK) {
        perror("dose_ctl: setup");
        return EXIT_FAILURE;
    }
    printf("dose_ctl: period %u us, priority %d (SIMULATION - not a medical device)\n",
           st.period_us, prio);

    for (;;) {
        vigil_msg_t msg;
        int rcvid = MsgReceive(chid, &msg, sizeof(msg), NULL);
        if (rcvid == -1) {
            continue;
        }
        if (rcvid == 0) {                               /* a pulse */
            if (msg.pulse.code == VIGIL_PULSE_TICK) {
                dose_cycle();
            } else if (msg.pulse.code == _PULSE_CODE_DISCONNECT) {
                ConnectDetach(msg.pulse.scoid);         /* a client went away */
            }
            continue;
        }
        if (msg.type == _IO_CONNECT) {                  /* someone name_open()ed us */
            MsgReply(rcvid, EOK, NULL, 0);
            continue;
        }
        switch (msg.cmd.type) {
        case VIGIL_GET_STATS:
            MsgReply(rcvid, EOK, &st, sizeof(st));
            break;
        case VIGIL_SET_PRIO: {
            int rc = set_priority(msg.cmd.arg);
            if (rc == EOK) {
                reset_stats();      /* fresh numbers for the new setting */
            }
            MsgReply(rcvid, rc, NULL, 0);
            break;
        }
        case VIGIL_RESET:
            reset_stats();
            MsgReply(rcvid, EOK, NULL, 0);
            break;
        default:
            MsgError(rcvid, ENOSYS);
            break;
        }
    }
}
