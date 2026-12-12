/*
 * agent_rm.c - /dev/vigil: the agent as a QNX resource manager.
 *
 * SIMULATION tooling.
 *
 * QNX features shown:
 *  - RESOURCE MANAGER: resmgr_attach() puts /dev/vigil in the path space; the iofunc
 *    layer handles open/close/stat/permissions; we supply read, write and msg handlers.
 *    So from the QNX shell:
 *        echo "hang joint_sensor 3000" > /dev/vigil      run a command
 *        cat /dev/vigil                                   the last result (JSON)
 *  - NATIVE MESSAGE PASSING: every write() above is a MsgSend() to this process. vgctl
 *    goes one step lower and sends its own _IO_MSG on the open fd (an fd is a connection
 *    id in QNX), getting the result back in the same MsgReply().
 *  - PRIORITY INHERITANCE: the handler thread runs at the priority of whoever sent the
 *    message, so a command from a high-priority shell is served at that priority.
 *
 * Each open() gets its own OCB that holds the result of the last command written through
 * it; a fresh open starts with the most recent result from any client, so `cat` works
 * after a separate `echo`.
 */
#include <errno.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct vg_ocb;
#define IOFUNC_OCB_T struct vg_ocb               /* our OCB extends the standard one */
#include <sys/iofunc.h>
#include <sys/dispatch.h>
#include <sys/resmgr.h>
#include "agent_rm.h"
#include "vg_tools.h"

struct vg_ocb {
    iofunc_ocb_t hdr;                           /* must be first */
    size_t       len;
    char         res[VG_REPLY_MAX];
};

static rm_runner_t runner;
static pthread_mutex_t last_lock = PTHREAD_MUTEX_INITIALIZER;
static char last[VG_REPLY_MAX] = "{\"type\":\"event\",\"what\":\"none yet\",\"ok\":true}";

static void remember(const char *res)
{
    if (pthread_mutex_lock(&last_lock) == EOK) {
        snprintf(last, sizeof(last), "%s", res);
        (void)pthread_mutex_unlock(&last_lock);
    }
}

static IOFUNC_OCB_T *ocb_calloc(resmgr_context_t *ctp, IOFUNC_ATTR_T *attr)
{
    (void)ctp;
    (void)attr;
    struct vg_ocb *o = calloc(1, sizeof(*o));
    if (o != NULL && pthread_mutex_lock(&last_lock) == EOK) {
        o->len = (size_t)snprintf(o->res, sizeof(o->res), "%s\n", last);
        (void)pthread_mutex_unlock(&last_lock);
    }
    return o;
}

static void ocb_free(IOFUNC_OCB_T *o)
{
    free(o);
}

/* Run one command line and keep the result in the OCB. Input is bounded and trimmed. */
static void run_line(struct vg_ocb *o, char *line)
{
    size_t n = strlen(line);
    while (n > 0 && (line[n - 1] == '\n' || line[n - 1] == '\r' || line[n - 1] == ' ')) {
        line[--n] = '\0';
    }
    char res[VG_REPLY_MAX];
    runner(line, res, sizeof(res));
    remember(res);
    o->len = (size_t)snprintf(o->res, sizeof(o->res), "%s\n", res);
    o->hdr.offset = 0;                          /* the next read starts at the new result */
}

static int io_write(resmgr_context_t *ctp, io_write_t *msg, IOFUNC_OCB_T *o)
{
    int rc = iofunc_write_verify(ctp, msg, &o->hdr, NULL);
    if (rc != EOK) {
        return rc;
    }
    if ((msg->i.xtype & _IO_XTYPE_MASK) != _IO_XTYPE_NONE) {
        return ENOSYS;
    }
    size_t nbytes = _IO_WRITE_GET_NBYTES(msg);
    if (nbytes == 0 || nbytes >= VG_CMD_MAX) {
        return EMSGSIZE;                        /* one short command per write */
    }
    char line[VG_CMD_MAX];
    if (resmgr_msgget(ctp, line, nbytes, sizeof(msg->i)) != (ssize_t)nbytes) {
        return EIO;
    }
    line[nbytes] = '\0';
    if (memchr(line, '\0', nbytes) != NULL) {
        return EINVAL;                          /* no binary data */
    }
    run_line(o, line);
    _IO_SET_WRITE_NBYTES(ctp, (long)nbytes);
    return EOK;
}

static int io_read(resmgr_context_t *ctp, io_read_t *msg, IOFUNC_OCB_T *o)
{
    int rc = iofunc_read_verify(ctp, msg, &o->hdr, NULL);
    if (rc != EOK) {
        return rc;
    }
    if ((msg->i.xtype & _IO_XTYPE_MASK) != _IO_XTYPE_NONE) {
        return ENOSYS;
    }
    size_t off = (o->hdr.offset < 0) ? 0 : (size_t)o->hdr.offset;
    size_t left = (off < o->len) ? o->len - off : 0;
    size_t n = left < (size_t)msg->i.nbytes ? left : (size_t)msg->i.nbytes;
    _IO_SET_READ_NBYTES(ctp, (long)n);
    o->hdr.offset += (off_t)n;
    if (MsgReply(ctp->rcvid, (long)n, o->res + off, n) == -1) {
        return errno;
    }
    return _RESMGR_NOREPLY;
}

/* vgctl's raw message: _IO_MSG with our manager id; the result comes back in the reply. */
static int io_msg(resmgr_context_t *ctp, io_msg_t *msg, IOFUNC_OCB_T *o)
{
    if (msg->i.mgrid != VG_MGRID || msg->i.subtype != VG_MSG_COMMAND) {
        return ENOSYS;
    }
    vg_io_msg_t in;
    ssize_t got = resmgr_msgget(ctp, &in, sizeof(in), 0);
    if (got < (ssize_t)sizeof(in.hdr) + 1) {
        return EMSGSIZE;
    }
    in.cmd[sizeof(in.cmd) - 1] = '\0';          /* bounded, whatever the sender sent */
    run_line(o, in.cmd);
    if (MsgReply(ctp->rcvid, EOK, o->res, o->len + 1) == -1) {
        return errno;
    }
    return _RESMGR_NOREPLY;
}

static void *rm_thread(void *arg)
{
    dispatch_t *dpp = arg;
    dispatch_context_t *ctp = dispatch_context_alloc(dpp);
    if (ctp == NULL) {
        perror("agent: dispatch_context_alloc");
        return NULL;
    }
    for (;;) {
        dispatch_context_t *c = dispatch_block(ctp);
        if (c == NULL) {
            continue;                           /* interrupted: wait again */
        }
        ctp = c;
        (void)dispatch_handler(ctp);
    }
    return NULL;
}

int rm_start(rm_runner_t run)
{
    static resmgr_connect_funcs_t connect_funcs;
    static resmgr_io_funcs_t io_funcs;
    static iofunc_attr_t attr;
    /* nfuncs = 2: we supply only the OCB allocator pair; attribute locking stays default. */
    static iofunc_funcs_t ocb_funcs = { .nfuncs = 2, .ocb_calloc = ocb_calloc,
                                        .ocb_free = ocb_free };
    static iofunc_mount_t mountpoint = { 0 };

    runner = run;
    dispatch_t *dpp = dispatch_create();
    if (dpp == NULL) {
        return errno;
    }
    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &connect_funcs, _RESMGR_IO_NFUNCS, &io_funcs);
    io_funcs.read = io_read;
    io_funcs.write = io_write;
    io_funcs.msg = io_msg;
    iofunc_attr_init(&attr, S_IFCHR | 0600, NULL, NULL);     /* root only */
    mountpoint.funcs = &ocb_funcs;
    attr.mount = &mountpoint;

    resmgr_attr_t rattr;
    memset(&rattr, 0, sizeof(rattr));
    rattr.nparts_max = 1;
    rattr.msg_max_size = sizeof(vg_io_msg_t) + 64;
    if (resmgr_attach(dpp, &rattr, VG_DEV, _FTYPE_ANY, 0,
                      &connect_funcs, &io_funcs, &attr) == -1) {
        return errno;
    }
    pthread_t t;
    return pthread_create(&t, NULL, rm_thread, dpp);
}
