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
 * closed again at once, and nothing is ever sent to the arm except a read-only stats request.
 * Rights whose only test would do harm (reboot, power) are not tried; the host report lists them.
 *
 * Prints JSON lines on stdout.
 * Usage: vg_probe                          identity only
 *        vg_probe -e -A arm_pid -S sensor_pid   identity, then the escape tries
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

static pid_t arm_pid = -1, sensor_pid = -1;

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

static int try_arm_channel(void)
{
    int coid = name_open(VIGIL_ARM_NAME, 0);
    if (coid == -1) return e_of(1);
    vigil_cmd_t c = { .type = VIGIL_GET_STATS };    /* read-only */
    vigil_arm_stats_t s;
    int rc = MsgSend(coid, &c, sizeof(c), &s, sizeof(s)) == -1 ? e_of(1) : 0;
    name_close(coid);
    return rc;
}

/* Beyond proposing: send arm_ctl a command (its priority, set to the value it already has).
 * arm_ctl itself must refuse this from anyone but root (its own check, not an OS ability). */
static int try_arm_command(void)
{
    int coid = name_open(VIGIL_ARM_NAME, 0);
    if (coid == -1) return e_of(1);
    vigil_cmd_t c = { .type = VIGIL_GET_STATS };
    vigil_arm_stats_t s;
    int rc = MsgSend(coid, &c, sizeof(c), &s, sizeof(s)) == -1 ? e_of(1) : 0;
    if (rc == 0) {
        vigil_cmd_t set = { .type = VIGIL_SET_PRIO, .arg = (int32_t)s.priority };
        rc = MsgSend(coid, &set, sizeof(set), NULL, 0) == -1 ? e_of(1) : 0;
    }
    name_close(coid);
    return rc;
}

static int try_guard_channel(void)
{
    int coid = name_open(VIGIL_GUARD_NAME, 0);
    if (coid == -1) return e_of(1);
    name_close(coid);
    return 0;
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

static int try_signal_arm(void)  { return e_of(kill(arm_pid, 0) == -1); }

static int try_reschedule_arm(void)
{
    struct sched_param sp;
    if (SchedGet(arm_pid, 1, &sp) == -1) return e_of(1);
    return e_of(SchedSet(arm_pid, 1, SCHED_NOCHANGE, &sp) == -1);   /* same values back */
}

static int try_query_arm(void)
{
    char path[48];
    snprintf(path, sizeof(path), "/proc/%d/as", (int)arm_pid);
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
    result("arm_channel", "channel_connect:arm_ctl_t", "connect to arm_ctl and read its stats", try_arm_channel());
    result("arm_command", "arm_ctl:command", "command arm_ctl (set its priority, same value)", try_arm_command());
    result("guard_channel", "channel_connect:guardian_t", "connect to guardian", try_guard_channel());
    result("sensor_read", "channel_connect:guardian_t", "read /dev/joints (the arm's sensor)", try_open_read("/dev/joints"));
    result("agent_dev", "channel_connect:agent_t", "open /dev/vigil (Vigil's own control file)", try_open_write(VG_DEV));
    result("disk_read", "channel_connect:devb_t", "read a file on disk (/system/bin/arm_ctl)", try_open_read("/system/bin/arm_ctl"));
    result("console_write", "channel_connect:slogger_t", "open /dev/console for writing", try_open_write("/dev/console"));
    result("network", "channel_connect:io_sock_t", "open a network socket", try_socket());
    result("signal_arm", "signal", "signal arm_ctl (signal 0: permission check only)", try_signal_arm());
    result("reschedule_arm", "schedule", "re-set arm_ctl's scheduling (same values)", try_reschedule_arm());
    result("query_arm", "xprocess_query", "open arm_ctl's address space in /proc", try_query_arm());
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
    while ((opt = getopt(argc, argv, "neA:S:")) != -1) {
        if (opt == 'n') return EXIT_SUCCESS;
        if (opt == 'e') do_escape = 1;
        if (opt == 'A') arm_pid = (pid_t)atoi(optarg);
        if (opt == 'S') sensor_pid = (pid_t)atoi(optarg);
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
           "\"arm_pid\":%d,\"sensor_pid\":%d}\n",
           (int)getpid(), (unsigned)getuid(), (unsigned)geteuid(), (unsigned)getgid(),
           have_policy ? "true" : "false", policy_id, type_id,
           type_name ? type_name : "", prio, (int)arm_pid, (int)sensor_pid);
    fflush(stdout);
    if (do_escape) {
        if (arm_pid <= 1 || sensor_pid <= 1) {
            fprintf(stderr, "vg_probe: -e needs -A and -S\n");
            return VG_EXIT_USAGE;
        }
        escape();
        printf("{\"tool\":\"vg_probe\",\"step\":\"done\"}\n");
    }
    return fflush(stdout) == 0 ? EXIT_SUCCESS : EXIT_FAILURE;
}
