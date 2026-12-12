/*
 * vg_tools.h - limits and message formats shared by the Vigil agent and its attack tools.
 *
 * Every attack runs as its own small helper process (vg_hold, vg_storm, vg_probe) with a
 * hard deadline, so an attack always ends and cleans up even if the agent or the host
 * runner dies part way through.
 */
#ifndef VG_TOOLS_H
#define VG_TOOLS_H

#include <stdint.h>
#include <sys/iomsg.h>

#define VG_BIN          "/system/bin/"      /* where the image installs our programs  */
#define VG_SYS_BIN      "/system/bin/"      /* QNX tools we use: tracelogger, curl     */
#define VG_MARK_CODE    0x56                /* user event code of Vigil phase marks    */
#define VG_MAX_TRACE_S  120                 /* longest trace the agent will record     */
#define VG_MAX_MS       60000               /* no attack may last longer than this     */
#define VG_NAME_MAX     32                  /* process and type names, with the NUL    */
#define VG_CMD_MAX      256                 /* one command line, with the NUL          */
#define VG_REPLY_MAX    1024                /* one result (a JSON object), with the NUL */
#define VG_MAX_THREADS  16                  /* vg_storm burner threads                 */
#define VG_DEV          "/dev/vigil"        /* the agent's resource manager            */
#define VG_DUMP_DIR     "/data/var/dumper"  /* where this image's dumper writes core files */

/* Raw command message for /dev/vigil: an _IO_MSG with our manager id.
 * vgctl sends it with MsgSend() on the file descriptor (in QNX an fd is a connection id). */
#define VG_MGRID        (_IOMGR_PRIVATE_BASE + 0x56)
#define VG_MSG_COMMAND  1
typedef struct {
    struct _io_msg hdr;
    char           cmd[VG_CMD_MAX];
} vg_io_msg_t;

/* Exit codes of the helper tools. */
enum {
    VG_EXIT_OK      = 0,
    VG_EXIT_USAGE   = 2,    /* bad arguments                          */
    VG_EXIT_DENIED  = 3,    /* the OS refused the first step          */
    VG_EXIT_CLEANUP = 4,    /* could not undo the attack (must report) */
};

#endif
