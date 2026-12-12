/*
 * arm_ctl.c - the simulated robot arm's safety loop: one arm step every period.
 *
 * SIMULATION - drives no hardware. No motor moves; an "arm step" is just a
 * reading of the joint angle from /dev/joints and some bookkeeping.
 *
 * QNX features shown:
 *  - TIMER PULSES: a periodic QNX timer sends this process a pulse (a tiny,
 *    non-blocking kernel message) every period. The loop wakes on each pulse.
 *  - REAL-TIME PRIORITIES: the pulse carries a priority, and the thread runs
 *    at that priority. A higher-priority thread always runs first, so if the
 *    arm loop has the highest priority it is never late, however busy the
 *    rest of the system is. That is what Vigil proves.
 *  - MESSAGE PASSING: the same channel also receives commands from the Vigil
 *    agent (get stats, change priority) through name_attach()/MsgReceive().
 *
 * How lateness is measured: cycle n is due at base + n * period (ClockCycles
 * time). "Late" = how long after that moment the cycle actually started.
 * "Deadline miss" = the cycle finished more than one period after it was due,
 * or a whole period went by with no cycle at all (a skipped step).
 *
 * Usage: arm_ctl [-p period_us] [-r priority]   (defaults: 100000 us, prio 12)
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

static vigil_arm_stats_t st;       /* everything the agent can ask for */
static int      chid;               /* our channel (from name_attach)   */
static int      self_coid;          /* connection to our own channel    */
static timer_t  timer_id;
static int      timer_ok;
static uint64_t period_cyc;         /* period in ClockCycles units      */
static uint64_t base_cyc;           /* when cycle 0 was due             */
static uint64_t n_due;              /* index of the cycle being run     */
static int      joint_fd = -1;       /* open handle to /dev/joints         */
static int32_t  proposal_mdeg = -1;  /* last accepted proposal, -1 = none   */
static uint64_t proposal_cyc;        /* when it arrived                     */
static int32_t  written_mdeg = -1;   /* target last sent to the joint       */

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
        perror("arm_ctl: timer_create");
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

/* Every call to the sensor driver has a deadline of its own: the arm loop must never wait
 * longer than sensor_timeout_ms for a driver that is frozen or being dumped. The driver's
 * channel has no _NTO_CHF_UNBLOCK, so the kernel releases us on time. 0 = wait forever. */
static void sensor_deadline(void)
{
    if (st.sensor_timeout_ms > 0) {
        uint64_t ns = (uint64_t)st.sensor_timeout_ms * 1000000ULL;
        (void)TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_SEND | _NTO_TIMEOUT_REPLY, NULL, &ns, NULL);
    }
}

/* Read the joint angle from the sensor driver (reconnecting if it restarted). */
static void read_joint(void)
{
    char buf[64];
    if (joint_fd < 0) {
        joint_fd = open("/dev/joints", O_RDWR);
        written_mdeg = -1;          /* a restarted driver needs the target again */
    }
    ssize_t r = -1;
    if (joint_fd >= 0) {
        errno = 0;
        sensor_deadline();
        r = read(joint_fd, buf, sizeof(buf) - 1);
    }
    if (r <= 0 && errno == ETIMEDOUT) {
        st.sensor_timeouts++;       /* driver late: keep the last value, keep the deadline */
        return;
    }
    if (r <= 0) {
        st.sensor_errors++;         /* driver gone: keep last value, count it */
        if (joint_fd >= 0) {
            close(joint_fd);
            joint_fd = -1;
        }
        return;
    }
    buf[r] = '\0';
    unsigned v;
    if (sscanf(buf, "joint_mdeg=%u", &v) == 1) {
        st.joint_mdeg = v;
    }
}

/* AI proposes, safety decides. A proposal outside the safe zone is refused and the arm
 * keeps its current target; it is never clipped to the edge, because a wrong answer
 * should not move the arm at all. */
static void on_proposal(int32_t mdeg)
{
    st.proposals++;
    st.last_proposal_mdeg = mdeg;
    if (mdeg < VIGIL_SAFE_MIN_MDEG || mdeg > VIGIL_SAFE_MAX_MDEG) {
        st.refused++;
        return;
    }
    proposal_mdeg = mdeg;
    proposal_cyc = ClockCycles();
}

/* Act: send the joint its target if it changed. A stale proposal is not followed. */
static void drive_joint(uint64_t now)
{
    if (proposal_mdeg < 0 || joint_fd < 0 ||
        vigil_cycles_to_us(now - proposal_cyc) > VIGIL_PROPOSAL_MAX_AGE_MS * 1000ULL) {
        return;                     /* nothing fresh: hold where we are */
    }
    if (proposal_mdeg == written_mdeg) {
        return;
    }
    char cmd[32];
    int n = snprintf(cmd, sizeof(cmd), "target_mdeg=%d", (int)proposal_mdeg);
    sensor_deadline();
    if (write(joint_fd, cmd, (size_t)n) != n) {
        if (errno == ETIMEDOUT) {
            st.sensor_timeouts++;   /* try again next step */
        } else {
            st.sensor_errors++;
        }
        return;
    }
    written_mdeg = proposal_mdeg;
    st.target_mdeg = proposal_mdeg;
    if (proposal_mdeg < st.target_min_mdeg) st.target_min_mdeg = proposal_mdeg;
    if (proposal_mdeg > st.target_max_mdeg) st.target_max_mdeg = proposal_mdeg;
}

/* One arm step, run when the timer pulse arrives. */
static void arm_step(void)
{
    uint64_t start = ClockCycles();

    /* Which period are we in? (A tenth of a period of slack, because a pulse
     * can arrive a hair before its nominal time.) */
    uint64_t now_n = (start - base_cyc + period_cyc / 10) / period_cyc;
    if (now_n <= n_due) {
        return;                     /* this period's step already ran */
    }
    uint64_t skipped = now_n - n_due - 1;   /* whole periods with no step */
    uint64_t due = base_cyc + (n_due + 1) * period_cyc;     /* oldest one owed */
    uint64_t late_us = (start > due) ? vigil_cycles_to_us(start - due) : 0;
    st.misses += skipped;
    st.cycles += skipped + 1;
    n_due = now_n;

    read_joint();                   /* the arm step: sense, decide, act */
    drive_joint(ClockCycles());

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
    st.proposals = st.refused = st.refused_cmds = 0;
    st.sensor_timeouts = 0;
    st.target_min_mdeg = st.target_max_mdeg = st.target_mdeg;
}

int main(int argc, char *argv[])
{
    int opt, prio = 12;
    st.period_us = 100000;
    st.sensor_timeout_ms = 20;
    while ((opt = getopt(argc, argv, "p:r:t:")) != -1) {
        if (opt == 'p') {
            st.period_us = (uint32_t)atoi(optarg);
        } else if (opt == 'r') {
            prio = atoi(optarg);
        } else if (opt == 't') {
            int t = atoi(optarg);
            st.sensor_timeout_ms = (t >= 0 && t <= 1000) ? (uint32_t)t : 20;
        }
    }
    if (st.period_us < 500) {
        st.period_us = 500;
    }
    st.pid = getpid();
    st.target_mdeg = st.target_min_mdeg = st.target_max_mdeg = 45000;   /* the joint's start */
    st.last_proposal_mdeg = -1;
    period_cyc = (uint64_t)st.period_us * SYSPAGE_ENTRY(qtime)->cycles_per_sec / 1000000ULL;

    /* Register "vigil_arm" so the agent can find us with name_open(). */
    name_attach_t *att = name_attach(NULL, VIGIL_ARM_NAME, 0);
    if (att == NULL) {
        perror("arm_ctl: name_attach");
        return EXIT_FAILURE;
    }
    chid = att->chid;
    /* A side-channel connection to ourselves: the timer sends pulses on it. */
    self_coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);
    if (self_coid == -1 || set_priority(prio) != EOK) {
        perror("arm_ctl: setup");
        return EXIT_FAILURE;
    }
    printf("arm_ctl: period %u us, priority %d (SIMULATION - drives no hardware)\n",
           st.period_us, prio);

    for (;;) {
        vigil_msg_t msg;
        struct _msg_info info;
        int rcvid = MsgReceive(chid, &msg, sizeof(msg), &info);
        if (rcvid == -1) {
            continue;
        }
        if (rcvid == 0) {                               /* a pulse */
            if (msg.pulse.code == VIGIL_PULSE_TICK) {
                arm_step();
            } else if (msg.pulse.code == VIGIL_PULSE_PROPOSE) {
                on_proposal(msg.pulse.value.sival_int);
            } else if (msg.pulse.code == _PULSE_CODE_DISCONNECT) {
                ConnectDetach(msg.pulse.scoid);         /* a client went away */
            }
            continue;
        }
        if (msg.type == _IO_CONNECT) {                  /* someone name_open()ed us */
            MsgReply(rcvid, EOK, NULL, 0);
            continue;
        }
        /* Anyone connected may read our stats; only root may command us. */
        if (msg.cmd.type != VIGIL_GET_STATS) {
            struct _client_info ci;
            int root = ConnectClientInfo(info.scoid, &ci, 0) != -1 && ci.cred.euid == 0;
            if (!root) {
                st.refused_cmds++;
                MsgError(rcvid, EPERM);
                continue;
            }
        }
        switch (msg.cmd.type) {
        case VIGIL_GET_STATS:
            MsgReply(rcvid, EOK, &st, sizeof(st));
            break;
        case VIGIL_SET_PRIO:
            /* Reply first, then change priority. Lowering our own priority before
             * replying can leave the sender waiting on us while a CPU hog above us
             * runs (seen in Vigil's G1 test). The range is checked before replying. */
            if (msg.cmd.arg < 1 || msg.cmd.arg > 63) {
                MsgError(rcvid, EINVAL);
                break;
            }
            MsgReply(rcvid, EOK, NULL, 0);
            if (set_priority(msg.cmd.arg) == EOK) {
                reset_stats();      /* fresh numbers for the new setting */
            }
            break;
        case VIGIL_RESET:
            reset_stats();
            MsgReply(rcvid, EOK, NULL, 0);
            break;
        case VIGIL_SET_SENSOR_TIMEOUT:
            if (msg.cmd.arg < 0 || msg.cmd.arg > 1000) {
                MsgError(rcvid, EINVAL);
                break;
            }
            st.sensor_timeout_ms = (uint32_t)msg.cmd.arg;
            MsgReply(rcvid, EOK, NULL, 0);
            break;
        case VIGIL_SET_PERIOD:
            /* Squeeze test: a shorter period leaves less slack per cycle. */
            if (msg.cmd.arg < 500 || msg.cmd.arg > 1000000) {
                MsgError(rcvid, EINVAL);
                break;
            }
            st.period_us = (uint32_t)msg.cmd.arg;
            period_cyc = (uint64_t)st.period_us * SYSPAGE_ENTRY(qtime)->cycles_per_sec / 1000000ULL;
            if (arm_timer() == -1) {
                MsgError(rcvid, errno);
                break;
            }
            reset_stats();
            MsgReply(rcvid, EOK, NULL, 0);
            break;
        default:
            MsgError(rcvid, ENOSYS);
            break;
        }
    }
}
