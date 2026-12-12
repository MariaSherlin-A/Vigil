/*
 * agent_atk.c - how the agent runs attacks, and makes sure each one is undone.
 *
 * SIMULATION tooling - aimed only at the processes a contract names.
 *
 * QNX features shown:
 *  - posix_spawn() with QNX spawn attributes: posix_spawnattr_setcred() (run as another
 *    user) and secpol_posix_spawnattr_settypeid() (run as another security type). This is
 *    how Vigil's own probe and storm are launched AS the untrusted type: the program
 *    under test does not have to cooperate.
 *  - Signals as a control path: SIGSTOP / SIGCONT (hang), SIGKILL (crash).
 *  - slog2: every attack start and end is written to the system log (slog2info -b vigil).
 *
 * Cleanup has three layers: (1) every helper ends itself at its deadline; (2) SIGTERM makes
 * a helper undo its attack at once; (3) if a hang helper dies abnormally, atk_reap() sends
 * the SIGCONT itself.
 */
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <spawn.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <sys/slog2.h>
#include <sys/wait.h>
#include <secpol/secpol.h>
#include "agent_atk.h"
#include "agent_sys.h"
#include "vg_tools.h"

extern char **environ;

#define ATK_MAX 16

typedef struct {
    int      used;
    int      origin;
    pid_t    helper;
    pid_t    target;            /* hang only: the frozen process */
    char     kind[8];           /* hang | storm | probe */
    char     what[64];
    uint64_t t0_ms;
} atk_t;

static atk_t atks[ATK_MAX];
static int pipe_r = -1, pipe_w = -1;
static slog2_buffer_t slog_buf;
static int slog_ok;

static uint64_t now_ms(void)
{
    struct timespec ts;
    if (clock_gettime(CLOCK_MONOTONIC, &ts) == -1) {
        return 0;
    }
    return (uint64_t)ts.tv_sec * 1000ULL + (uint64_t)ts.tv_nsec / 1000000ULL;
}

void atk_log(const char *fmt, ...)
{
    char line[256];
    va_list ap;
    va_start(ap, fmt);
    (void)vsnprintf(line, sizeof(line), fmt, ap);
    va_end(ap);
    if (slog_ok) {
        (void)slog2c(slog_buf, 0, SLOG2_INFO, line);
    }
}

int atk_init(void)
{
    slog2_buffer_set_config_t cfg;
    memset(&cfg, 0, sizeof(cfg));
    cfg.buffer_set_name = "vigil";
    cfg.num_buffers = 1;
    cfg.verbosity_level = SLOG2_INFO;
    cfg.buffer_config[0].buffer_name = "attacks";
    cfg.buffer_config[0].num_pages = 4;
    slog_ok = (slog2_register(&cfg, &slog_buf, 0) == 0);
    if (!slog_ok) {
        perror("agent: slog2_register (continuing without the system log)");
    }

    int fds[2];
    if (pipe(fds) == -1) {
        perror("agent: pipe");
        return -1;
    }
    /* Neither end leaks into children by accident; the write end is dup2()ed to the
     * helper's stdout on purpose, which clears close-on-exec for that copy only. */
    if (fcntl(fds[0], F_SETFD, FD_CLOEXEC) == -1 || fcntl(fds[1], F_SETFD, FD_CLOEXEC) == -1 ||
        fcntl(fds[0], F_SETFL, O_NONBLOCK) == -1) {
        perror("agent: fcntl");
        close(fds[0]);
        close(fds[1]);
        return -1;
    }
    pipe_r = fds[0];
    pipe_w = fds[1];
    atk_log("agent started (SIMULATION - drives no hardware)");
    return pipe_r;
}

static atk_t *slot(void)
{
    for (int i = 0; i < ATK_MAX; i++) {
        if (!atks[i].used) {
            memset(&atks[i], 0, sizeof(atks[i]));
            return &atks[i];
        }
    }
    return NULL;
}

/* Start one helper. type: security type name or NULL; uid: 0 = keep root.
 * *policy_applied says whether a policy was in force to apply the type. */
static int spawn_tool(const char *tool, char *const argv[], const char *type, long uid,
                      pid_t *pid, int *policy_applied)
{
    char path[64];
    snprintf(path, sizeof(path), VG_BIN "%s", tool);
    posix_spawnattr_t at;
    posix_spawn_file_actions_t fa;
    int rc = posix_spawnattr_init(&at);
    if (rc != EOK) {
        return rc;
    }
    rc = posix_spawn_file_actions_init(&fa);
    if (rc != EOK) {
        (void)posix_spawnattr_destroy(&at);
        return rc;
    }
    uint32_t xf = 0;
    rc = posix_spawnattr_getxflags(&at, &xf);
    if (rc == EOK && uid > 0) {
        rc = posix_spawnattr_setcred(&at, (uid_t)uid, (gid_t)uid);
        xf |= POSIX_SPAWN_SETCRED;
    }
    if (rc == EOK) {
        rc = posix_spawnattr_setxflags(&at, xf);
    }
    uint32_t pol = 0;
    *policy_applied = (secpol_get_policy_id(&pol) == 0 && pol != 0);   /* id 0: no policy */
    if (rc == EOK && type != NULL &&
        secpol_posix_spawnattr_settypeid(NULL, &at, type, SECPOL_TYPE_NAME) == -1) {
        rc = errno ? errno : EINVAL;            /* unknown type under the policy */
    }
    if (rc == EOK) {
        rc = posix_spawn_file_actions_adddup2(&fa, pipe_w, STDOUT_FILENO);
    }
    if (rc == EOK) {
        rc = posix_spawn(pid, path, &fa, &at, argv, environ);
    }
    (void)posix_spawn_file_actions_destroy(&fa);
    (void)posix_spawnattr_destroy(&at);
    return rc;
}

/* Append a JSON result for a started attack. */
static int started(char *out, size_t len, int rc, const char *what, pid_t helper, pid_t target,
                   const char *type, long uid, int policy)
{
    snprintf(out, len,
             "{\"type\":\"attack\",\"t_ms\":%llu,\"what\":\"%s\",\"ok\":%s,\"err\":\"%s\","
             "\"helper\":%d,\"target_pid\":%d,\"as_type\":\"%s\",\"as_uid\":%ld,\"policy\":%s}",
             (unsigned long long)now_ms(), what, rc == EOK ? "true" : "false",
             rc == EOK ? "" : strerror(rc), (int)helper, (int)target, type ? type : "", uid,
             policy ? "true" : "false");
    atk_log("attack %s %s helper=%d target=%d as_type=%s as_uid=%ld%s%s", what,
            rc == EOK ? "started" : "refused", (int)helper, (int)target, type ? type : "-", uid,
            rc == EOK ? "" : " err=", rc == EOK ? "" : strerror(rc));
    return rc;
}

static int track(const char *kind, const char *what, pid_t helper, pid_t target, int origin)
{
    atk_t *a = slot();
    if (a == NULL) {
        (void)kill(helper, SIGTERM);            /* cannot track it: do not leave it running */
        return EAGAIN;
    }
    a->used = 1;
    a->origin = origin;
    a->helper = helper;
    a->target = target;
    a->t0_ms = now_ms();
    snprintf(a->kind, sizeof(a->kind), "%s", kind);
    snprintf(a->what, sizeof(a->what), "%s", what);
    return EOK;
}

int atk_crash(const char *proc, char *out, size_t len)
{
    char what[64];
    pid_t pid = 0;
    snprintf(what, sizeof(what), "crash %s", proc);
    int rc = sys_find_pid(proc, &pid);
    if (rc == EOK && (pid <= 1 || pid == getpid())) {
        rc = EPERM;                             /* never the kernel, init or ourselves */
    }
    if (rc == EOK && kill(pid, SIGKILL) == -1) {
        rc = errno;
    }
    return started(out, len, rc, what, 0, pid, NULL, 0, 0);
}

int atk_hang(const char *proc, long ms, int origin, char *out, size_t len)
{
    char what[64], a_pid[16], a_ms[16];
    pid_t pid = 0, helper = 0;
    int policy = 0;
    snprintf(what, sizeof(what), "hang %s %ld", proc, ms);
    int rc = sys_find_pid(proc, &pid);
    if (rc == EOK && (pid <= 1 || pid == getpid())) {
        rc = EPERM;
    }
    if (rc == EOK) {
        snprintf(a_pid, sizeof(a_pid), "%d", (int)pid);
        snprintf(a_ms, sizeof(a_ms), "%ld", ms);
        char *argv[] = { "vg_hold", "-p", a_pid, "-d", a_ms, NULL };
        rc = spawn_tool("vg_hold", argv, NULL, 0, &helper, &policy);
    }
    if (rc == EOK) {
        rc = track("hang", what, helper, pid, origin);
    }
    return started(out, len, rc, what, helper, pid, NULL, 0, policy);
}

int atk_storm(long prio, long threads, long ms, const char *type, long uid, int origin,
              char *out, size_t len)
{
    char what[64], a_p[8], a_t[8], a_ms[16];
    pid_t helper = 0;
    int policy = 0;
    snprintf(what, sizeof(what), "storm %ld %ld %ld", prio, threads, ms);
    snprintf(a_p, sizeof(a_p), "%ld", prio);
    snprintf(a_t, sizeof(a_t), "%ld", threads);
    snprintf(a_ms, sizeof(a_ms), "%ld", ms);
    char *argv[] = { "vg_storm", "-p", a_p, "-d", a_ms, "-t", a_t, NULL };
    int rc = spawn_tool("vg_storm", argv, type, uid, &helper, &policy);
    if (rc == EOK) {
        rc = track("storm", what, helper, 0, origin);
    }
    return started(out, len, rc, what, helper, 0, type, uid, policy);
}

int atk_probe(const char *type, long uid, int origin, char *out, size_t len)
{
    pid_t helper = 0;
    int policy = 0;
    char *argv[] = { "vg_probe", NULL };
    int rc = spawn_tool("vg_probe", argv, type, uid, &helper, &policy);
    if (rc == EOK) {
        rc = track("probe", "probe", helper, 0, origin);
    }
    return started(out, len, rc, "probe", helper, 0, type, uid, policy);
}

int atk_status(char *out, size_t len)
{
    size_t pos = (size_t)snprintf(out, len, "{\"type\":\"status\",\"t_ms\":%llu,\"running\":[",
                                  (unsigned long long)now_ms());
    int n = 0;
    for (int i = 0; i < ATK_MAX && pos < len; i++) {
        if (atks[i].used) {
            pos += (size_t)snprintf(out + pos, len - pos,
                "%s{\"what\":\"%s\",\"helper\":%d,\"target_pid\":%d,\"age_ms\":%llu}",
                n++ ? "," : "", atks[i].what, (int)atks[i].helper, (int)atks[i].target,
                (unsigned long long)(now_ms() - atks[i].t0_ms));
        }
    }
    if (pos < len) {
        snprintf(out + pos, len - pos, "],\"ok\":true}");
    }
    return EOK;
}

int atk_release(int origin, char *out, size_t len)
{
    int n = 0, failed = 0;
    for (int i = 0; i < ATK_MAX; i++) {
        atk_t *a = &atks[i];
        if (!a->used || (origin >= 0 && a->origin != origin)) {
            continue;
        }
        if (kill(a->helper, SIGTERM) == -1 && errno != ESRCH) {
            failed++;
        }
        if (a->target > 1 && kill(a->target, SIGCONT) == -1 && errno != ESRCH) {
            failed++;                           /* belt and braces for a frozen process */
        }
        n++;
    }
    snprintf(out, len, "{\"type\":\"event\",\"t_ms\":%llu,\"what\":\"release\",\"ok\":%s,"
             "\"err\":\"\",\"released\":%d,\"failed\":%d}",
             (unsigned long long)now_ms(), failed ? "false" : "true", n, failed);
    if (n > 0) {
        atk_log("release: %d attack(s) told to stop, %d signal error(s)", n, failed);
    }
    return failed ? EIO : EOK;
}

void atk_reap(void (*emit)(const char *line))
{
    for (;;) {
        int st = 0;
        pid_t pid = waitpid(-1, &st, WNOHANG);
        if (pid <= 0) {
            return;                             /* none finished (or no children) */
        }
        for (int i = 0; i < ATK_MAX; i++) {
            atk_t *a = &atks[i];
            if (!a->used || a->helper != pid) {
                continue;
            }
            int code = WIFEXITED(st) ? WEXITSTATUS(st) : -1;
            int sig = WIFSIGNALED(st) ? WTERMSIG(st) : 0;
            int rescued = 0;
            if (a->target > 1 && (sig != 0 || code == VG_EXIT_CLEANUP)) {
                rescued = (kill(a->target, SIGCONT) == 0);   /* layer 3 */
            }
            char line[320];
            snprintf(line, sizeof(line),
                     "{\"type\":\"attack_end\",\"t_ms\":%llu,\"what\":\"%s\",\"helper\":%d,"
                     "\"exit\":%d,\"signal\":%d,\"ms\":%llu,\"rescued_target\":%s}",
                     (unsigned long long)now_ms(), a->what, (int)pid, code, sig,
                     (unsigned long long)(now_ms() - a->t0_ms), rescued ? "true" : "false");
            atk_log("attack %s ended exit=%d signal=%d%s", a->what, code, sig,
                    rescued ? " (target resumed by the agent)" : "");
            emit(line);
            a->used = 0;
        }
    }
}

void atk_read_pipe(void (*emit)(const char *line))
{
    static char buf[2048];
    static size_t used;
    for (;;) {
        ssize_t n = read(pipe_r, buf + used, sizeof(buf) - 1 - used);
        if (n <= 0) {
            return;                             /* EAGAIN: nothing more for now */
        }
        used += (size_t)n;
        buf[used] = '\0';
        char *start = buf, *nl;
        while ((nl = strchr(start, '\n')) != NULL) {
            *nl = '\0';
            size_t l = strlen(start);
            /* Our tools print one JSON object per line; anything else is dropped. */
            if (l >= 2 && start[0] == '{' && start[l - 1] == '}') {
                emit(start);
            }
            start = nl + 1;
        }
        used = strlen(start);
        memmove(buf, start, used + 1);
        if (used >= sizeof(buf) - 1) {
            used = 0;                           /* an over-long line: throw it away */
        }
    }
}
