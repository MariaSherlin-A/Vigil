/*
 * agent_sys.c - how the agent looks at the running QNX system.
 *
 * SIMULATION - drives no hardware.
 *
 * QNX features shown:
 *  - MESSAGE PASSING: name_open() + MsgSend() request/reply to our servers.
 *  - /proc: every process is a directory; devctl() on /proc/<pid>/ctl
 *    (DCMD_PROC_INFO, DCMD_PROC_TIDSTATUS) returns its details.
 *  - ConnectServerInfo(): lists a process's open connections, which gives
 *    the real "who talks to whom" map.
 */
#include <devctl.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <sys/dispatch.h>
#include <sys/procfs.h>
#include "agent_sys.h"

#define MAX_PROCS 96

typedef struct {
    pid_t pid;
    char  name[32];
    int   prio;         /* highest thread priority in the process */
    unsigned threads, uid, type_id;
    int   ours;         /* 1 if it is one of the Vigil programs   */
} proc_t;

int sys_send(const char *name, int type, int arg, void *reply, size_t reply_len)
{
    int coid = name_open(name, 0);      /* find the server by name */
    if (coid == -1) {
        return errno;
    }
    vigil_cmd_t cmd = { .type = (uint16_t)type, .arg = arg };
    /* Never wait forever on a server (G1: a starved server once held the agent for good).
     * The send phase times out cleanly; the reply phase is honoured only by servers that
     * answer the unblock pulse, so servers must also reply before doing anything slow. */
    uint64_t limit_ns = SYS_SEND_TIMEOUT_NS;
    if (TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_SEND | _NTO_TIMEOUT_REPLY,
                     NULL, &limit_ns, NULL) == -1) {
        int e = errno;
        name_close(coid);
        return e;
    }
    long rc = MsgSend(coid, &cmd, sizeof(cmd), reply, reply_len);
    int err = (rc == -1) ? errno : (int)rc;     /* servers reply EOK or an errno */
    name_close(coid);
    return err;
}

/* Find a running process by program name (the file name of /proc/<pid>/exefile).
 * EOK with the lowest matching pid, ESRCH if none, EINVAL for a bad name. */
int sys_find_pid(const char *name, pid_t *pid)
{
    if (name == NULL || name[0] == '\0' || strlen(name) >= 32) {
        return EINVAL;
    }
    DIR *d = opendir("/proc");
    if (d == NULL) {
        return errno;
    }
    pid_t best = 0;
    struct dirent *e;
    while ((e = readdir(d)) != NULL) {
        pid_t p = (pid_t)atoi(e->d_name);
        if (p <= 0) {
            continue;
        }
        char path[64], exe[256];
        snprintf(path, sizeof(path), "/proc/%d/exefile", (int)p);
        int fd = open(path, O_RDONLY);
        if (fd < 0) {
            continue;                           /* gone, or not ours to read */
        }
        ssize_t n = read(fd, exe, sizeof(exe) - 1);
        close(fd);
        if (n <= 0) {
            continue;
        }
        exe[n] = '\0';
        const char *base = strrchr(exe, '/');
        base = base ? base + 1 : exe;
        if (strcmp(base, name) == 0 && (best == 0 || p < best)) {
            best = p;
        }
    }
    closedir(d);
    if (best == 0) {
        return ESRCH;
    }
    *pid = best;
    return EOK;
}

static int is_ours(const char *n)
{
    static const char *const names[] =
        { "joint_sensor", "arm_ctl", "vision_ai", "guardian", "agent",
          "vg_hold", "vg_storm", "vg_probe" };
    for (size_t i = 0; i < sizeof(names) / sizeof(names[0]); i++) {
        if (strcmp(n, names[i]) == 0) {
            return 1;
        }
    }
    return 0;
}

/* Fill one proc_t from /proc/<pid>. Returns 0 if the process has gone. */
static int read_proc(pid_t pid, proc_t *p)
{
    char path[64], exe[256];
    memset(p, 0, sizeof(*p));
    p->pid = pid;

    snprintf(path, sizeof(path), "/proc/%d/exefile", (int)pid);
    int fd = open(path, O_RDONLY);
    ssize_t n = (fd >= 0) ? read(fd, exe, sizeof(exe) - 1) : -1;
    if (fd >= 0) {
        close(fd);
    }
    exe[n > 0 ? n : 0] = '\0';
    const char *base = strrchr(exe, '/');       /* keep just the file name */
    snprintf(p->name, sizeof(p->name), "%.31s", base ? base + 1 : exe);
    p->ours = is_ours(p->name);

    snprintf(path, sizeof(path), "/proc/%d/ctl", (int)pid);
    fd = open(path, O_RDONLY);
    if (fd < 0) {
        return 0;
    }
    procfs_info info;
    int ok = devctl(fd, DCMD_PROC_INFO, &info, sizeof(info), NULL) == EOK;
    if (ok) {
        p->threads = info.num_threads;
        p->uid = info.euid;
        p->type_id = info.type_id;
        /* Ask for each thread in turn; the kernel skips to the next one. */
        procfs_status ts;
        for (pthread_t tid = 1; ; tid = ts.tid + 1) {
            memset(&ts, 0, sizeof(ts));
            ts.tid = tid;
            if (devctl(fd, DCMD_PROC_TIDSTATUS, &ts, sizeof(ts), NULL) != EOK) {
                break;
            }
            if (ts.real_priority > p->prio) {
                p->prio = ts.real_priority;     /* own, not inherited */
            }
        }
    }
    close(fd);
    return ok;
}

/* Append formatted text at pos, never past the end of the buffer. */
#define ADD(...) do { \
        int w_ = snprintf(out + pos, len - pos, __VA_ARGS__); \
        if (w_ < 0 || (size_t)w_ >= len - pos) { return ENOSPC; } \
        pos += (size_t)w_; \
    } while (0)

int sys_proc_json(char *out, size_t len)
{
    static proc_t procs[MAX_PROCS];
    int count = 0;
    size_t pos = 0;

    DIR *d = opendir("/proc");
    if (d == NULL) {
        return errno;
    }
    struct dirent *e;
    while ((e = readdir(d)) != NULL && count < MAX_PROCS) {
        pid_t pid = (pid_t)atoi(e->d_name);     /* non-numeric names give 0 */
        if (pid > 0 && read_proc(pid, &procs[count])) {
            count++;
        }
    }
    closedir(d);

    ADD("{\"type\":\"procs\",\"list\":[");
    for (int i = 0; i < count; i++) {
        proc_t *p = &procs[i];
        ADD("%s{\"pid\":%d,\"name\":\"%s\",\"prio\":%d,\"threads\":%u,"
            "\"uid\":%u,\"type_id\":%u,\"vigil\":%s}", i ? "," : "",
            (int)p->pid, p->name, p->prio, p->threads, p->uid, p->type_id,
            p->ours ? "true" : "false");
    }
    ADD("],\"links\":[");
    int first = 1;
    for (int i = 0; i < count; i++) {
        if (!procs[i].ours) {
            continue;                           /* only map our own programs */
        }
        pid_t seen[32];
        int nseen = 0;
        struct _server_info si;
        /* Walk ordinary connections, then side-channel ones. */
        const int starts[2] = { 0, _NTO_SIDE_CHANNEL };
        for (int s = 0; s < 2; s++) {
            int coid = starts[s];
            while ((coid = ConnectServerInfo(procs[i].pid, coid, &si)) != -1) {
                if (s == 0 && (coid & _NTO_SIDE_CHANNEL)) {
                    break;                      /* the second pass covers these */
                }
                int dup = (si.pid == procs[i].pid);     /* skip self-links */
                for (int k = 0; k < nseen; k++) {
                    dup |= (seen[k] == si.pid);
                }
                if (!dup && nseen < 32) {
                    seen[nseen++] = si.pid;
                    ADD("%s{\"from\":%d,\"to\":%d}", first ? "" : ",",
                        (int)procs[i].pid, (int)si.pid);
                    first = 0;
                }
                coid++;
            }
        }
    }
    ADD("]}\n");
    return EOK;
}
