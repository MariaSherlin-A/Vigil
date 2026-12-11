/*
 * joint_sensor.c - a simulated robot-arm joint encoder driver.
 *
 * SIMULATION - drives no hardware. There is no real sensor: the readings
 * are made up (a shoulder angle sweeping between 35 and 55 degrees) so Vigil has
 * something realistic to read.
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
#include <sys/dispatch.h>   /* dispatch_*, resmgr_attach()                       */

#define JOINT_PATH "/dev/joints"

static resmgr_connect_funcs_t connect_funcs;  /* open, unlink, ... handlers  */
static resmgr_io_funcs_t      io_funcs;       /* read, write, ... handlers   */
static iofunc_attr_t          attr;           /* owner, permissions, size    */

static unsigned long seq;       /* how many readings we have produced */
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

    /* Simulated value: 45 degrees +/- 10, as a slow triangle wave, in
     * millidegrees. One full sweep takes 200 reads (20 s at 100 ms). */
    long t = (long)(seq % 200);
    long angle_mdeg = 35000 + ((t < 100) ? t : 200 - t) * 200;
    seq++;

    int len = snprintf(reading, sizeof(reading),
                       "joint_mdeg=%ld seq=%lu\n", angle_mdeg, seq);

    size_t want = _IO_READ_GET_NBYTES(msg);       /* bytes the client asked for */
    size_t n = ((size_t)len < want) ? (size_t)len : want;

    _IO_SET_READ_NBYTES(ctp, n);                  /* tell read() how many bytes */
    SETIOV(ctp->iov, reading, n);                 /* point the reply at our data */
    return _RESMGR_NPARTS(1);                     /* framework replies for us */
}

int main(void)
{
    /* 1. A dispatch handle: the loop that receives messages for us. */
    dispatch_t *dpp = dispatch_create();
    if (dpp == NULL) {
        perror("joint_sensor: dispatch_create");
        return EXIT_FAILURE;
    }

    /* 2. Start from QNX's default handlers, then override only read(). */
    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &connect_funcs,
                     _RESMGR_IO_NFUNCS, &io_funcs);
    io_funcs.read = io_read;

    /* 3. /dev/joints looks like a read-only character device (r--r--r--). */
    iofunc_attr_init(&attr, S_IFCHR | 0444, NULL, NULL);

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
