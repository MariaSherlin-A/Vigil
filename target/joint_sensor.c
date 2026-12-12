/*
 * joint_sensor.c - a simulated robot-arm joint encoder driver.
 *
 * SIMULATION - drives no hardware. There is no real joint: this driver simulates a
 * motor and its encoder. arm_ctl writes "target_mdeg=N"; each read reports the angle,
 * which moves toward the target at up to JOINT_SPEED_MDEG_S (time-based).
 *
 * QNX feature shown: RESOURCE MANAGER.
 * On QNX, drivers are ordinary programs, not kernel code. This program
 * registers the path /dev/joints with the process manager. When any program
 * calls open()/read() on /dev/joints, the QNX kernel turns those calls into
 * messages and delivers them here. Because the driver is a normal process,
 * it can crash and be restarted (see guardian.c) without taking the
 * operating system - or the arm loop - down with it.
 *
 * Usage: joint_sensor            (registers /dev/joints and serves reads)
 */
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/iofunc.h>     /* iofunc_* default handlers for a resource manager */
#include <sys/dispatch.h>
#include <sys/neutrino.h>   /* dispatch_*, resmgr_attach()                       */

#define JOINT_PATH "/dev/joints"

static resmgr_connect_funcs_t connect_funcs;  /* open, unlink, ... handlers  */
static resmgr_io_funcs_t      io_funcs;       /* read, write, ... handlers   */
static iofunc_attr_t          attr;           /* owner, permissions, size    */

#include <time.h>

#define JOINT_START_MDEG   45000
#define JOINT_SPEED_MDEG_S 45000        /* 45 degrees per second */

static unsigned long seq;       /* how many readings we have produced */
static long angle_mdeg = JOINT_START_MDEG, target_mdeg = JOINT_START_MDEG;
static struct timespec last_move;

/* Move the simulated joint toward its target for the time since the last call. */
static void move_joint(void)
{
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC, &now);
    long long dt_us = (now.tv_sec - last_move.tv_sec) * 1000000LL + (now.tv_nsec - last_move.tv_nsec) / 1000;
    last_move = now;
    long step = (long)(dt_us * JOINT_SPEED_MDEG_S / 1000000LL);
    long d = target_mdeg - angle_mdeg;
    angle_mdeg += (d > step) ? step : ((d < -step) ? -step : d);
}
static char reading[64];        /* static: the reply is sent after io_read returns */

/*
 * Called for every read() on /dev/joints. Each read returns one fresh reading,
 * like a real sensor device, so we deliberately ignore the file offset.
 */
static int io_read(resmgr_context_t *ctp, io_read_t *msg, RESMGR_OCB_T *ocb)
{
    int status = iofunc_read_verify(ctp, msg, ocb, NULL); /* permission checks */
    if (status != EOK) {
        return status;
    }
    if ((msg->i.xtype & _IO_XTYPE_MASK) != _IO_XTYPE_NONE) {
        return ENOSYS;                  /* no pread()-style special reads */
    }

    move_joint();
    seq++;

    int len = snprintf(reading, sizeof(reading),
                       "joint_mdeg=%ld seq=%lu\n", angle_mdeg, seq);

    size_t want = _IO_READ_GET_NBYTES(msg);       /* bytes the client asked for */
    size_t n = ((size_t)len < want) ? (size_t)len : want;

    _IO_SET_READ_NBYTES(ctp, n);                  /* tell read() how many bytes */
    SETIOV(ctp->iov, reading, n);                 /* point the reply at our data */
    return _RESMGR_NPARTS(1);                     /* framework replies for us */
}

/* Called for every write() on /dev/joints: "target_mdeg=N" sets the motor target. */
static int io_write(resmgr_context_t *ctp, io_write_t *msg, RESMGR_OCB_T *ocb)
{
    int status = iofunc_write_verify(ctp, msg, ocb, NULL);    /* permission checks */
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
    long t;
    if (sscanf(buf, "target_mdeg=%ld", &t) != 1 || t < 0 || t > 90000) {
        return EINVAL;
    }
    move_joint();               /* finish the old motion up to now */
    target_mdeg = t;
    _IO_SET_WRITE_NBYTES(ctp, n);
    return EOK;
}

int main(void)
{
    /* 1. A dispatch handle: the loop that receives messages for us. We make the channel
     *    ourselves, WITHOUT _NTO_CHF_UNBLOCK. With that flag (the default) a client whose
     *    kernel timeout expires stays blocked until the server acknowledges the unblock; a
     *    server that is frozen, or held while dumper writes its core file, never does, so
     *    arm_ctl's TimerTimeout() could not save its deadline. Without it the kernel releases
     *    the client at once. Safe here: a read has no half-done work to clean up.
     *    Found by Vigil's crash attack (G6). */
    int chid = ChannelCreate(_NTO_CHF_DISCONNECT);
    if (chid == -1) {
        perror("joint_sensor: ChannelCreate");
        return EXIT_FAILURE;
    }
    dispatch_t *dpp = dispatch_create_channel(chid, 0);
    if (dpp == NULL) {
        perror("joint_sensor: dispatch_create");
        return EXIT_FAILURE;
    }

    /* 2. Start from QNX's default handlers, then override read() and write(). */
    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &connect_funcs,
                     _RESMGR_IO_NFUNCS, &io_funcs);
    io_funcs.read = io_read;
    io_funcs.write = io_write;
    clock_gettime(CLOCK_MONOTONIC, &last_move);

    /* 3. /dev/joints: anyone may read the angle; only the owner (root) may set the target. */
    iofunc_attr_init(&attr, S_IFCHR | 0644, NULL, NULL);

    /* 4. Claim the path. From now on, open("/dev/joints") reaches this process. */
    resmgr_attr_t rattr;
    memset(&rattr, 0, sizeof(rattr));
    if (resmgr_attach(dpp, &rattr, JOINT_PATH, _FTYPE_ANY, 0,
                      &connect_funcs, &io_funcs, &attr) == -1) {
        perror("joint_sensor: resmgr_attach");
        return EXIT_FAILURE;
    }

    /* 5. Serve forever: block for a message, then run the matching handler.
     *    The thread handling a client's read runs at that client's priority
     *    (QNX priority inheritance), so a high-priority arm loop is never
     *    stuck behind low-priority readers. */
    dispatch_context_t *ctp = dispatch_context_alloc(dpp);
    if (ctp == NULL) {
        perror("joint_sensor: dispatch_context_alloc");
        return EXIT_FAILURE;
    }
    printf("joint_sensor: serving %s (SIMULATION - drives no hardware)\n", JOINT_PATH);
    for (;;) {
        if (dispatch_block(ctp) == NULL) {
            if (errno == EINTR) {
                continue;
            }
            perror("joint_sensor: dispatch_block");
            return EXIT_FAILURE;
        }
        dispatch_handler(ctp);
    }
}
