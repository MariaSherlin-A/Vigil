/*
 * vgctl.c - run a Vigil command from the QNX shell, with native message passing.
 *
 * SIMULATION tooling.
 *
 *   vgctl hang joint_sensor 3000
 *   vgctl storm 30 2 5000 as vision_ai_t uid 501
 *   vgctl status
 *
 * QNX feature shown: in QNX a file descriptor IS a connection id to the server behind
 * the path. So after open("/dev/vigil"), vgctl sends its own _IO_MSG straight down that
 * fd with MsgSend() and gets the agent's JSON result back in the reply: one round trip,
 * no write-then-read. (The same commands also work as `echo ... > /dev/vigil`.)
 *
 * Exit status: 0 if the result says "ok":true, 1 if not, 2 on a usage or I/O error.
 */
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>
#include <sys/neutrino.h>
#include "vg_tools.h"

int main(int argc, char *argv[])
{
    if (argc < 2) {
        fprintf(stderr, "usage: vgctl <command words...>   (see agent.c for the grammar)\n");
        return 2;
    }
    vg_io_msg_t msg;
    memset(&msg, 0, sizeof(msg));
    msg.hdr.type = _IO_MSG;
    msg.hdr.combine_len = sizeof(msg.hdr);
    msg.hdr.mgrid = VG_MGRID;
    msg.hdr.subtype = VG_MSG_COMMAND;
    size_t pos = 0;
    for (int i = 1; i < argc; i++) {
        size_t l = strlen(argv[i]);
        if (pos + l + 2 > sizeof(msg.cmd)) {
            fprintf(stderr, "vgctl: command longer than %d bytes\n", VG_CMD_MAX - 1);
            return 2;
        }
        if (i > 1) {
            msg.cmd[pos++] = ' ';
        }
        memcpy(msg.cmd + pos, argv[i], l);
        pos += l;
    }

    int fd = open(VG_DEV, O_RDWR);
    if (fd == -1) {
        perror("vgctl: open " VG_DEV);
        return 2;
    }
    char reply[VG_REPLY_MAX];
    memset(reply, 0, sizeof(reply));
    long rc = MsgSend(fd, &msg, sizeof(msg), reply, sizeof(reply) - 1);
    int err = errno;
    (void)close(fd);
    if (rc == -1) {
        fprintf(stderr, "vgctl: MsgSend: %s\n", strerror(err));
        return 2;
    }
    fputs(reply, stdout);
    return strstr(reply, "\"ok\":true") != NULL ? 0 : 1;
}
