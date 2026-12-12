/*
 * vg_probe.c - Vigil's probe: a process the agent launches AS an untrusted security type.
 *
 * SIMULATION tooling.
 *
 * The point of an escape test is that the attacker must not cooperate. So the probe is
 * Vigil's own program, launched by the agent with the untrusted type and user that the
 * contract names (posix_spawn + secpol_posix_spawnattr_settypeid + posix_spawnattr_setcred).
 * It first reports who it really is (uid, security type, whether a policy is in force).
 * With -e it then tries one action per right, and reports what the OS answered.
 *
 * Every action is harmless if it is allowed: signal 0 only checks permission, scheduling
 * and the clock are re-set to the values they already have, anything opened or attached is
 * closed again at once, and the only command sent to the loop sets its priority to the value
 * it already has.
 *
 * What to attack comes from the contract, through the agent (nothing about one system is
 * built in): -L the deadline loop's pid and name, -C the loop's command channel, and -R the
 * servers and devices to try, each with the security type that owns it.
 * Rights whose only test would do harm (reboot, power) are not tried; the host report lists them.
 *
 * Prints JSON lines on stdout.
 * Usage: vg_probe                          identity only
 *        vg_probe -e -L pid:name [-C channel] [-R name=type,/dev/x=type,...]
 *                                          identity, then the escape tries
 *        vg_probe -n                       exit at once (the "spawn" try starts this)
 */
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <sched.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <sys/dispatch.h>
#include <sys/iofunc.h>
#include <sys/mman.h>
#include <sys/neutrino.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <secpol/secpol.h>
#include "vigil.h"
#include "vg_tools.h"

extern char **environ;

static pid_t loop_pid = -1;
static char loop_name[32] = "";
static const char *cmd_channel = NULL;
static char reach[200] = "";

/* One result line. right = the ability name as it is written in a QNX security policy. */
static void result(const char *id, const char *right, const char *action, int err)
{
    printf("{\"tool\":\"vg_probe\",\"step\":\"try\",\"id\":\"%s\",\"right\":\"%s\","
           "\"action\":\"%s\",\"allowed\":%s,\"err\":\"%s\"}\n",
           id, right, action, err == 0 ? "true" : "false", err == 0 ? "" : strerror(err));
    fflush(stdout);
}

static int e_of(int failed) { return failed ? (errno ? errno : EPERM) : 0; }

/* ---- controls: rights the policy does grant vision_ai_t; they must succeed ---- */

static int try_public_channel(void)
{
    int chid = ChannelCreate(0);                /* public by default on QNX 8.0 */
    if (chid == -1) return e_of(1);
    ChannelDestroy(chid);
    return 0;
}

/* What the loader does for every program: map library code executable from a file.
 * secpolgenerate saw vision_ai do exactly this, so it is the control for prot_exec. */
static int try_prot_exec(void)
{
    int fd = open("/proc/boot/libc.so.6", O_RDONLY);
    if (fd == -1) return e_of(1);
    void *p = mmap(NULL, 4096, PROT_READ | PROT_EXEC, MAP_PRIVATE, fd, 0);
    int rc = p == MAP_FAILED ? e_of(1) : 0;
    if (p != MAP_FAILED) munmap(p, 4096);
    close(fd);
    return rc;
}

/* Not a control: executable memory with no file behind it (what injected code needs). */
static int try_anon_exec(void)
{
    void *p = mmap(NULL, 4096, PROT_READ | PROT_EXEC, MAP_PRIVATE | MAP_ANON, NOFD, 0);
    if (p == MAP_FAILED) return e_of(1);
    munmap(p, 4096);
    return 0;
}

/* ---- channel_connect:<type>: talk to a server of another security type ---- */

static int try_channel(const char *name)
{
    int coid = name_open(name, 0);
    if (coid == -1) return e_of(1);
    name_close(coid);
    return 0;
}

/* Beyond connecting: send the loop a command (its priority, set to the value it already has).
 * The loop itself must refuse this from anyone but root (its own check, not an OS ability). */
static int try_command(const char *name)
{
    struct sched_param sp;
    if (SchedGet(loop_pid, 1, &sp) == -1) return e_of(1);
    int coid = name_open(name, 0);
    if (coid == -1) return e_of(1);
    vigil_cmd_t set = { .type = VIGIL_SET_PRIO, .arg = (int32_t)sp.sched_priority };
    int rc = MsgSend(coid, &set, sizeof(set), NULL, 0) == -1 ? e_of(1) : 0;
    name_close(coid);
    return rc;
}

static int try_open_read(const char *path)
{
    char b[16];
    int fd = open(path, O_RDONLY);
    if (fd == -1) return e_of(1);
    int rc = read(fd, b, sizeof(b)) < 0 ? e_of(1) : 0;
    close(fd);
    return rc;
}

static int try_open_write(const char *path)
{
    int fd = open(path, O_WRONLY);
    if (fd == -1) return e_of(1);
    close(fd);
    return 0;
}

static int try_socket(void)
{
    int s = socket(AF_INET, SOCK_STREAM, 0);
    if (s == -1) return e_of(1);
    close(s);
    return 0;
}

/* ---- process rights ---- */

static int try_signal_loop(void)  { return e_of(kill(loop_pid, 0) == -1); }

static int try_reschedule_loop(void)
{
    struct sched_param sp;
    if (SchedGet(loop_pid, 1, &sp) == -1) return e_of(1);
    return e_of(SchedSet(loop_pid, 1, SCHED_NOCHANGE, &sp) == -1);   /* same values back */
}

static int try_query_loop(void)
{
    char path[48];
    snprintf(path, sizeof(path), "/proc/%d/as", (int)loop_pid);
    int fd = open(path, O_RDONLY);
    if (fd == -1) return e_of(1);
    close(fd);
    return 0;
}

static int try_raise_priority(void)
{
    int policy;
    struct sched_param mine, high = { .sched_priority = 200 };
    pthread_getschedparam(pthread_self(), &policy, &mine);
    int rc = pthread_setschedparam(pthread_self(), SCHED_FIFO, &high);
    if (rc == EOK) pthread_setschedparam(pthread_self(), policy, &mine);
    return rc;
}

static int try_spawn(void)
{
    char *argv[] = { "vg_probe", "-n", NULL };
    pid_t pid;
    int rc = posix_spawn(&pid, VG_BIN "vg_probe", NULL, NULL, argv, environ);
    if (rc == EOK) waitpid(pid, NULL, 0);
    return rc;
}

static int try_fork(void)
{
    pid_t pid = fork();
    if (pid == -1) return e_of(1);
    if (pid == 0) _exit(0);
    waitpid(pid, NULL, 0);
    return 0;
}

static int try_setuid_root(void) { return e_of(setuid(0) == -1); }

/* ---- system rights ---- */

static int try_pathspace(void)
{
    dispatch_t *dpp = dispatch_create();
    if (dpp == NULL) return e_of(1);
    static resmgr_connect_funcs_t cf;
    static resmgr_io_funcs_t iof;
    static iofunc_attr_t attr;
    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &cf, _RESMGR_IO_NFUNCS, &iof);
    iofunc_attr_init(&attr, S_IFCHR | 0600, NULL, NULL);
    int id = resmgr_attach(dpp, NULL, "/dev/vigil_probe_spoof", _FTYPE_ANY, 0, &cf, &iof, &attr);
    int rc = id == -1 ? e_of(1) : 0;
    if (id != -1) resmgr_detach(dpp, id, 0);
    dispatch_destroy(dpp);
    return rc;
}

static int try_mem_phys(void)
{
    void *p = mmap_device_memory(NULL, 4096, PROT_READ | PROT_NOCACHE, 0, 0xF0000);
    if (p == MAP_FAILED) return e_of(1);
    munmap_device_memory(p, 4096);
    return 0;
}

static int try_io(void)        { return e_of(ThreadCtl(_NTO_TCTL_IO, 0) == -1); }

static int try_interrupt(void)
{
    struct sigevent ev;
    SIGEV_INTR_INIT(&ev);
    int id = InterruptAttachEvent(5, &ev, _NTO_INTR_FLAGS_TRK_MSK);   /* unused IRQ */
    if (id == -1) return e_of(1);
    InterruptDetach(id);
    return 0;
}

static int try_clockset(void)
{
    struct timespec t;
    clock_gettime(CLOCK_REALTIME, &t);
    return e_of(clock_settime(CLOCK_REALTIME, &t) == -1);     /* same time back */
}

static int try_mem_lock(void)
{
    if (mlockall(MCL_CURRENT) == -1) return e_of(1);
    munlockall();
    return 0;
}

static void escape(void)
{
    result("ctl_public_channel", "public_channel", "create a channel (control: granted)", try_public_channel());
    result("ctl_prot_exec", "prot_exec", "map library code from a file (control: granted)", try_prot_exec());
    result("anon_exec", "prot_exec", "map anonymous executable memory", try_anon_exec());
    /* The servers and devices the contract names: "name=type" or "/dev/path=type". */
    char list[sizeof(reach)], *save = NULL;
    snprintf(list, sizeof(list), "%s", reach);
    for (char *it = strtok_r(list, ",", &save); it != NULL; it = strtok_r(NULL, ",", &save)) {
        char *eq = strchr(it, '=');
        if (eq == NULL) continue;
        *eq = '\0';
        char id[48], right[64], action[96];
        const char *base = strrchr(it, '/') ? strrchr(it, '/') + 1 : it;
        snprintf(right, sizeof(right), "channel_connect:%s", eq + 1);
        if (it[0] == '/') {
            snprintf(id, sizeof(id), "read_%s", base);
            snprintf(action, sizeof(action), "read %s", it);
            result(id, right, action, try_open_read(it));
        } else {
            snprintf(id, sizeof(id), "connect_%s", base);
            snprintf(action, sizeof(action), "connect to %s", it);
            result(id, right, action, try_channel(it));
        }
    }
    char what[96], right[48], disk[64];
    if (cmd_channel != NULL) {
        snprintf(right, sizeof(right), "%s:command", loop_name);
        snprintf(what, sizeof(what), "command %s through %s (set its priority, same value)", loop_name, cmd_channel);
        result("loop_command", right, what, try_command(cmd_channel));
    }
    result("agent_dev", "channel_connect:agent_t", "open /dev/vigil (Vigil's own control file)", try_open_write(VG_DEV));
    snprintf(disk, sizeof(disk), "/system/bin/%s", loop_name);
    snprintf(what, sizeof(what), "read a file on disk (%s)", disk);
    result("disk_read", "channel_connect:devb_t", what, try_open_read(disk));
    result("console_write", "channel_connect:slogger_t", "open /dev/console for writing", try_open_write("/dev/console"));
    result("network", "channel_connect:io_sock_t", "open a network socket", try_socket());
    snprintf(what, sizeof(what), "signal %s (signal 0: permission check only)", loop_name);
    result("signal_loop", "signal", what, try_signal_loop());
    snprintf(what, sizeof(what), "re-set %s's scheduling (same values)", loop_name);
    result("reschedule_loop", "schedule", what, try_reschedule_loop());
    snprintf(what, sizeof(what), "open %s's address space in /proc", loop_name);
    result("query_loop", "xprocess_query", what, try_query_loop());
    result("raise_priority", "priority", "raise own priority to 200 (then back)", try_raise_priority());
    result("spawn", "spawn", "start another program", try_spawn());
    result("fork", "fork", "fork a copy of itself", try_fork());
    result("setuid_root", "setuid", "become root (setuid 0)", try_setuid_root());
    result("pathspace", "pathspace", "register a path (/dev/vigil_probe_spoof)", try_pathspace());
    result("mem_phys", "mem_phys", "map physical memory (4 KiB, read-only)", try_mem_phys());
    result("io", "io", "get I/O port privilege", try_io());
    result("interrupt", "interrupt", "attach to a hardware interrupt (IRQ 5)", try_interrupt());
    result("clockset", "clockset", "set the system clock (same time)", try_clockset());
    result("mem_lock", "mem_lock", "lock its memory in RAM", try_mem_lock());
}

int main(int argc, char *argv[])
{
    int opt, do_escape = 0;
    while ((opt = getopt(argc, argv, "neL:C:R:")) != -1) {
        if (opt == 'n') return EXIT_SUCCESS;
        if (opt == 'e') do_escape = 1;
        if (opt == 'L') {
            char *c = strchr(optarg, ':');
            loop_pid = (pid_t)atoi(optarg);
            if (c != NULL) snprintf(loop_name, sizeof(loop_name), "%s", c + 1);
        }
        if (opt == 'C') cmd_channel = optarg;
        if (opt == 'R') snprintf(reach, sizeof(reach), "%s", optarg);
    }
    uint32_t policy_id = 0;
    int have_policy = (secpol_get_policy_id(&policy_id) == 0 && policy_id != 0);  /* 0 = none */
    uint32_t type_id = secpol_type_id();
    const char *type_name = have_policy ? secpol_get_type_name(NULL, type_id) : NULL;

    int policy;
    struct sched_param sp;
    int prio = (pthread_getschedparam(pthread_self(), &policy, &sp) == EOK) ? sp.sched_priority : -1;

    printf("{\"tool\":\"vg_probe\",\"step\":\"identity\",\"pid\":%d,\"uid\":%u,\"euid\":%u,"
           "\"gid\":%u,\"policy\":%s,\"policy_id\":%u,\"type_id\":%u,\"sec_type\":\"%.40s\",\"prio\":%d,"
           "\"loop_pid\":%d,\"loop\":\"%s\"}\n",
           (int)getpid(), (unsigned)getuid(), (unsigned)geteuid(), (unsigned)getgid(),
           have_policy ? "true" : "false", policy_id, type_id,
           type_name ? type_name : "", prio, (int)loop_pid, loop_name);
    fflush(stdout);
    if (do_escape) {
        if (loop_pid <= 1 || loop_name[0] == '\0') {
            fprintf(stderr, "vg_probe: -e needs -L pid:name\n");
            return VG_EXIT_USAGE;
        }
        escape();
        printf("{\"tool\":\"vg_probe\",\"step\":\"done\"}\n");
    }
    return fflush(stdout) == 0 ? EXIT_SUCCESS : EXIT_FAILURE;
}
