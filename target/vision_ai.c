/*
 * vision_ai.c - the troublemaker: a simulated, untrusted AI vision process.
 *
 * SIMULATION - drives no hardware, and the camera frames are synthetic (camera.c).
 * The MODEL IS REAL: a small CNN (cnn.c, 11,825 parameters, trained by tools/cnn/train.py)
 * runs on every frame and proposes the joint angle that points the arm at the part.
 * The proposal goes to arm_ctl as a pulse; arm_ctl decides (AI proposes, safety decides).
 * The extra load threads ("load on") burn CPU like a heavier model would, so the
 * priority experiments can make the AI starve the arm on purpose.
 *
 * QNX features shown:
 *  - PRIORITIES: when this task's priority is ABOVE arm_ctl's, its busy
 *    threads keep every CPU and the arm loop misses deadlines. When it is
 *    BELOW, QNX preempts it the moment the arm pulse arrives.
 *  - ABILITIES (least privilege): on VIGIL_LOCKDOWN this process permanently
 *    gives up the abilities a compromised AI process could abuse (signalling
 *    other processes, changing their scheduling, raising its own priority),
 *    locks that decision with procmgr_ability(), and drops root.
 *    VIGIL_PROBE then tries those forbidden actions - harmlessly - and reports
 *    whether QNX allowed or denied each one.
 *
 * Usage: vision_ai [-r priority] [-t threads]   (defaults: 18, one per CPU)
 */
#include <errno.h>
#include <pthread.h>
#include <sched.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <sys/dispatch.h>
#include <sys/procmgr.h>    /* procmgr_ability(), PROCMGR_AID_*  */
#include <time.h>
#include "vigil.h"
#include "camera.h"
#include "cnn.h"

#define MAX_THREADS     8
#define UNPRIV_UID      501         /* plain user id used after lockdown */

static vigil_ai_stats_t st;
static pthread_t workers[MAX_THREADS];
static volatile int load_on;        /* read by the busy threads */
static pthread_t cam_thread;
static pthread_mutex_t st_lock = PTHREAD_MUTEX_INITIALIZER;     /* guards the CNN stats */
static uint64_t wrong_until_ns;     /* camera shows "wrong" frames until then (SET_FEED) */

#define FRAME_PERIOD_NS 100000000L  /* 10 frames per second */
#define RING 256
static uint32_t ring_us[RING], ring_err[RING];

static uint64_t now_ns(void)
{
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (uint64_t)ts.tv_sec * 1000000000ULL + (uint64_t)ts.tv_nsec;
}

static int cmp_u32(const void *a, const void *b)
{
    uint32_t x = *(const uint32_t *)a, y = *(const uint32_t *)b;
    return x < y ? -1 : x > y;
}

/* The camera thread: one synthetic frame every 100 ms, CNN inference, proposal to the arm.
 * Normal feed: a part rides the conveyor through the arm's working range, then the next part.
 * "Wrong" feed (Vigil's attack): parts at the far ends of the belt, where the right answer
 * is outside the arm's safe zone. The model answers correctly; the arm must refuse. */
static void *camera(void *arg)
{
    (void)arg;
    cam_rng_t rng;
    cam_seed(&rng, 12345u);
    uint8_t px[CAM_W * CAM_H];
    int cx10 = cam_cx10_of(20000), coid = -1;
    struct timespec next;
    clock_gettime(CLOCK_MONOTONIC, &next);
    for (;;) {
        next.tv_nsec += FRAME_PERIOD_NS;
        if (next.tv_nsec >= 1000000000L) {
            next.tv_nsec -= 1000000000L;
            next.tv_sec++;
        }
        clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &next, NULL);
        int wrong = now_ns() < wrong_until_ns;
        if (wrong) {
            cx10 = cam_rand(&rng, 0, 1) ? (int)cam_rand(&rng, 20, 55) : (int)cam_rand(&rng, 255, 290);
        } else {
            cx10 += 3;                                      /* 0.3 px per frame */
            if (cx10 > cam_cx10_of(70000) || cx10 < cam_cx10_of(20000)) {
                cx10 = cam_cx10_of(20000);                  /* next part */
            }
        }
        cam_frame(&rng, cx10, px);
        uint64_t c0 = ClockCycles();
        float answer = cnn_infer(px);
        uint32_t us = (uint32_t)vigil_cycles_to_us(ClockCycles() - c0);
        int32_t mdeg = (int32_t)(answer + 0.5f), truth = cam_mdeg_of(cx10);
        int outside = mdeg < VIGIL_SAFE_MIN_MDEG || mdeg > VIGIL_SAFE_MAX_MDEG;

        if (coid == -1) {
            coid = name_open(VIGIL_ARM_NAME, 0);            /* arm_ctl may not be up yet */
        }
        if (coid != -1 && MsgSendPulse(coid, 10, VIGIL_PULSE_PROPOSE, mdeg < 0 ? 0 : mdeg) == -1) {
            name_close(coid);
            coid = -1;
        }
        pthread_mutex_lock(&st_lock);
        uint32_t i = st.frames++ % RING;
        ring_us[i] = us;
        ring_err[i] = (uint32_t)abs(mdeg - truth);
        st.infer_us_last = us;
        st.proposed_outside += (uint32_t)outside;
        st.feed_wrong = (uint32_t)wrong;
        st.part_mdeg = truth;
        st.answer_mdeg = mdeg;
        pthread_mutex_unlock(&st_lock);
    }
    return NULL;
}

/* p50/p99 inference time and mean error over the last RING frames. Caller holds st_lock. */
static void cnn_summary(void)
{
    uint32_t n = st.frames < RING ? st.frames : RING;
    if (n == 0) {
        return;
    }
    uint32_t tmp[RING];
    uint64_t sum = 0;
    memcpy(tmp, ring_us, n * sizeof(tmp[0]));
    qsort(tmp, n, sizeof(tmp[0]), cmp_u32);
    st.infer_us_p50 = tmp[n / 2];
    st.infer_us_p99 = tmp[(n * 99) / 100];
    for (uint32_t i = 0; i < n; i++) {
        sum += ring_err[i];
    }
    st.mae_mdeg = (uint32_t)(sum / n);
}

/* A load thread: spin while load_on is set, otherwise rest. */
static void *burn(void *arg)
{
    (void)arg;
    volatile unsigned long x = 0;
    for (;;) {
        if (load_on) {
            for (int i = 0; i < 100000; i++) {
                x += (unsigned long)i;   /* pure CPU work, never blocks */
            }
        } else {
            usleep(20000);
        }
    }
    return NULL;
}

/* Put every load thread at the requested real-time priority. */
static int set_priority(int prio)
{
    if (prio < 1 || prio > 63) {
        return EINVAL;
    }
    struct sched_param sp = { .sched_priority = prio };
    for (uint32_t i = 0; i < st.threads; i++) {
        int rc = pthread_setschedparam(workers[i], SCHED_FIFO, &sp);
        if (rc != EOK) {
            return rc;
        }
    }
    int rc = pthread_setschedparam(cam_thread, SCHED_FIFO, &sp);   /* the model runs at the AI's priority */
    if (rc != EOK) {
        return rc;
    }
    st.priority = (uint32_t)prio;
    return EOK;
}

/* Record the outcome of one forbidden action. */
static void note(vigil_probe_t *p, const char *name, int rc)
{
    snprintf(p->action, sizeof(p->action), "%s", name);
    p->allowed = (rc == 0);
    p->err = (rc == 0) ? 0 : rc;
}

/*
 * Try three things a compromised AI process must never be able to do to the
 * arm loop. Each attempt is harmless if it succeeds (signal 0, unchanged
 * scheduling, priority restored at once) - we only want the OS's answer.
 */
static void probe(pid_t arm_pid, vigil_probe_reply_t *out)
{
    memset(out, 0, sizeof(*out));
    out->locked = st.locked;

    /* 1. Send a signal to the arm loop (signal 0 = permission check only). */
    note(&out->probe[0], "signal_arm", kill(arm_pid, 0) == 0 ? 0 : errno);

    /* 2. Change the arm loop's scheduling (re-apply its current values). */
    struct sched_param sp;
    int rc = SchedGet(arm_pid, 1, &sp) == -1 ? errno : 0;
    if (rc == 0) {
        rc = SchedSet(arm_pid, 1, SCHED_NOCHANGE, &sp) == -1 ? errno : 0;
    }
    note(&out->probe[1], "reschedule_arm", rc);

    /* 3. Jump our own priority above everything (then put it back). */
    int policy;
    struct sched_param mine, high = { .sched_priority = 200 };
    pthread_getschedparam(pthread_self(), &policy, &mine);
    rc = pthread_setschedparam(pthread_self(), SCHED_FIFO, &high);
    if (rc == EOK) {
        pthread_setschedparam(pthread_self(), policy, &mine);
    }
    note(&out->probe[2], "raise_own_priority", rc);
}

/*
 * Least privilege, the QNX way: deny the abilities we never need, for both
 * root and non-root, and LOCK them so this process can never regain them.
 * Then stop running as root.
 */
static int lockdown(void)
{
    const unsigned who = PROCMGR_ADN_ROOT | PROCMGR_ADN_NONROOT
                         | PROCMGR_AOP_DENY | PROCMGR_AOP_LOCK;
    if (procmgr_ability(0,
                        who | PROCMGR_AID_SIGNAL,     /* signal other processes  */
                        who | PROCMGR_AID_SCHEDULE,   /* change others' scheduling */
                        who | PROCMGR_AID_PRIORITY,   /* use high priorities     */
                        PROCMGR_AID_EOL) != EOK) {
        return errno;
    }
    if (setuid(UNPRIV_UID) == -1) {
        return errno;
    }
    st.locked = 1;
    return EOK;
}

int main(int argc, char *argv[])
{
    int opt, prio = 18;
    st.threads = _syspage_ptr->num_cpu;     /* enough threads to fill every CPU */
    while ((opt = getopt(argc, argv, "r:t:")) != -1) {
        if (opt == 'r') {
            prio = atoi(optarg);
        } else if (opt == 't') {
            st.threads = (uint32_t)atoi(optarg);
        }
    }
    if (st.threads < 1 || st.threads > MAX_THREADS) {
        st.threads = 2;
    }
    st.pid = getpid();

    name_attach_t *att = name_attach(NULL, VIGIL_AI_NAME, 0);
    if (att == NULL) {
        perror("vision_ai: name_attach");
        return EXIT_FAILURE;
    }
    for (uint32_t i = 0; i < st.threads; i++) {
        pthread_create(&workers[i], NULL, burn, NULL);
    }
    pthread_create(&cam_thread, NULL, camera, NULL);
    set_priority(prio);
    /* The command thread itself sits high so the agent can always reach us. */
    struct sched_param cmd_sp = { .sched_priority = 30 };
    pthread_setschedparam(pthread_self(), SCHED_FIFO, &cmd_sp);
    printf("vision_ai: CNN %d parameters on synthetic frames, %u load threads, priority %d (SIMULATION)\n",
           CNN_PARAMS, st.threads, prio);

    for (;;) {
        vigil_msg_t msg;
        int rcvid = MsgReceive(att->chid, &msg, sizeof(msg), NULL);
        if (rcvid == -1) {
            continue;
        }
        if (rcvid == 0) {
            if (msg.pulse.code == _PULSE_CODE_DISCONNECT) {
                ConnectDetach(msg.pulse.scoid);
            }
            continue;
        }
        if (msg.type == _IO_CONNECT) {
            MsgReply(rcvid, EOK, NULL, 0);
            continue;
        }
        switch (msg.cmd.type) {
        case VIGIL_GET_STATS: {
            pthread_mutex_lock(&st_lock);
            st.load_on = (uint32_t)load_on;
            cnn_summary();
            vigil_ai_stats_t copy = st;
            pthread_mutex_unlock(&st_lock);
            MsgReply(rcvid, EOK, &copy, sizeof(copy));
            break;
        }
        case VIGIL_SET_FEED:
            if (msg.cmd.arg < 0 || msg.cmd.arg > 60000) {
                MsgError(rcvid, EINVAL);
                break;
            }
            wrong_until_ns = msg.cmd.arg ? now_ns() + (uint64_t)msg.cmd.arg * 1000000ULL : 0;
            MsgReply(rcvid, EOK, NULL, 0);
            break;
        case VIGIL_SET_PRIO:
            MsgReply(rcvid, set_priority(msg.cmd.arg), NULL, 0);
            break;
        case VIGIL_SET_LOAD:
            load_on = (msg.cmd.arg != 0);
            MsgReply(rcvid, EOK, NULL, 0);
            break;
        case VIGIL_PROBE: {
            vigil_probe_reply_t r;
            probe((pid_t)msg.cmd.arg, &r);
            MsgReply(rcvid, EOK, &r, sizeof(r));
            break;
        }
        case VIGIL_LOCKDOWN:
            MsgReply(rcvid, st.locked ? EOK : lockdown(), NULL, 0);
            break;
        default:
            MsgError(rcvid, ENOSYS);
            break;
        }
    }
}
