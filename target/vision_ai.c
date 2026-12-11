/*
 * vision_ai.c - the troublemaker: a simulated, untrusted AI vision process.
 *
 * SIMULATION - drives no hardware, and NO AI MODEL RUNS. The load threads
 * just burn CPU the way heavy inference would, so we can see what that does
 * to the arm loop.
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
#include "vigil.h"

#define MAX_THREADS     8
#define UNPRIV_UID      501         /* plain user id used after lockdown */

static vigil_ai_stats_t st;
static pthread_t workers[MAX_THREADS];
static volatile int load_on;        /* read by the busy threads */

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
    set_priority(prio);
    /* The command thread itself sits high so the agent can always reach us. */
    struct sched_param cmd_sp = { .sched_priority = 30 };
    pthread_setschedparam(pthread_self(), SCHED_FIFO, &cmd_sp);
    printf("vision_ai: %u load threads at priority %d (SIMULATION)\n", st.threads, prio);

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
        case VIGIL_GET_STATS:
            st.load_on = (uint32_t)load_on;
            MsgReply(rcvid, EOK, &st, sizeof(st));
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
