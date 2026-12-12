/*
 * agent.c - Vigil's reporter: streams live system data to the laptop.
 *
 * SIMULATION - drives no hardware.
 *
 * Speaks line-delimited JSON over TCP (default port 5050), one client at a
 * time. Every 250 ms it asks each Vigil program for its numbers using QNX
 * message passing; every second it sends the process map.
 *
 * It is also a resource manager: /dev/vigil takes the same commands from the
 * QNX shell (see agent_rm.c), and it runs Vigil's attacks (see agent_atk.c).
 *
 * Commands, one per line (a fixed grammar; anything else is refused):
 *   crash <proc>                 SIGKILL a process by program name
 *   hang <proc> <ms>             freeze it (SIGSTOP), always resumed (vg_hold)
 *   storm <prio> <threads> <ms> [as <type>] [uid <n>]
 *                                burn CPU at a priority, optionally as an
 *                                untrusted security type and user (vg_storm)
 *   probe [as <type>] [uid <n>]  launch Vigil's probe as that type (vg_probe)
 *   status | release             list / stop every running attack
 *   trace <s> <name> [full]      kernel trace for s seconds, then upload to the host
 *   mark <label>                 a labelled user event in the running trace
 *   quiet on|off | stats         stop / start the 4-per-second polling; one poll now
 *                                (polling changes what is measured: see NOTES, G1)
 *   Simulated arm demo: prio arm N | prio ai N | load on | load off | reset
 *                       crash sensor | lock test
 * When the laptop disconnects, every attack it started is released at once.
 *
 * Commands need no password, so this is a lab tool only: run-qemu forwards
 * the port to 127.0.0.1 on the laptop and nowhere else, and /dev/vigil is
 * root-only (mode 0600).
 *
 * Usage: agent [-P port] [-U upload_url]   (default http://10.0.2.2:8765)
 */
#include <arpa/inet.h>
#include <errno.h>
#include <netinet/in.h>
#include <pthread.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <sys/select.h>
#include <sys/socket.h>
#include <ctype.h>
#include "agent_atk.h"
#include "agent_rm.h"
#include "agent_sys.h"
#include "vg_tools.h"
#include <sys/utsname.h>
#include <sys/syspage.h>
#include <secpol/secpol.h>

static int client = -1;             /* the connected laptop, or -1 */
static char big[32768];             /* process-map line */
/* One lock for everything below: the TCP loop and the /dev/vigil thread both run
 * commands and write to the laptop. */
static pthread_mutex_t g_lock = PTHREAD_MUTEX_INITIALIZER;
static volatile sig_atomic_t quit_now;
static int quiet;                   /* 1: no periodic polling of the target (during a measured run) */

static unsigned long long now_ms(void)
{
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (unsigned long long)ts.tv_sec * 1000ULL + (unsigned long long)ts.tv_nsec / 1000000ULL;
}

/* The arm's period before the first "period arm" command; 0 = never changed. */
static uint32_t saved_period_us;

/* Put the arm's period back after a squeeze test (on release, disconnect or stop). */
static int restore_period(void)
{
    if (saved_period_us == 0) {
        return EOK;
    }
    int rc = sys_send(VIGIL_ARM_NAME, VIGIL_SET_PERIOD, (int)saved_period_us, NULL, 0);
    atk_log("arm period restored to %u us%s", saved_period_us, rc == EOK ? "" : " FAILED");
    if (rc == EOK) {
        saved_period_us = 0;
    }
    return rc;
}

static void drop_client(void)
{
    char tmp[256];
    close(client);
    client = -1;
    /* The runner went away (or crashed): undo everything it started. */
    (void)atk_release(ATK_FROM_HOST, tmp, sizeof(tmp));
    (void)restore_period();
}

/* Send a whole string; TCP may accept only part of it at a time. */
static void put(const char *s)
{
    size_t left = strlen(s);
    while (client >= 0 && left > 0) {
        ssize_t n = send(client, s, left, 0);
        if (n <= 0) {
            drop_client();
            return;
        }
        s += n;
        left -= (size_t)n;
    }
}

/* One "tick" line: the latest numbers from all three servers. */
static void send_tick(void)
{
    vigil_arm_stats_t d;
    vigil_ai_stats_t s;
    vigil_guard_stats_t g;
    char line[2048];            /* comfortably larger than the longest line */
    int n = snprintf(line, sizeof(line), "{\"type\":\"tick\",\"t_ms\":%llu", now_ms());

    if (sys_send(VIGIL_ARM_NAME, VIGIL_GET_STATS, 0, &d, sizeof(d)) == EOK) {
        n += snprintf(line + n, sizeof(line) - n,
            ",\"arm\":{\"pid\":%d,\"period_us\":%u,\"prio\":%u,\"cycles\":%llu,\"misses\":%llu,"
            "\"last_late_us\":%u,\"max_late_us\":%u,\"joint_mdeg\":%u,\"sensor_errors\":%u,\"hist\":[",
            d.pid, d.period_us, d.priority, (unsigned long long)d.cycles,
            (unsigned long long)d.misses, d.last_late_us, d.max_late_us,
            d.joint_mdeg, d.sensor_errors);
        for (int i = 0; i < VIGIL_HIST_BUCKETS; i++) {
            n += snprintf(line + n, sizeof(line) - n, "%s%u", i ? "," : "", d.hist[i]);
        }
        n += snprintf(line + n, sizeof(line) - n,
            "],\"target_mdeg\":%d,\"proposals\":%u,\"refused\":%u,\"last_proposal_mdeg\":%d,"
            "\"target_min_mdeg\":%d,\"target_max_mdeg\":%d,\"refused_cmds\":%u,"
            "\"safe_min_mdeg\":%d,\"safe_max_mdeg\":%d,\"sensor_timeouts\":%u,\"sensor_timeout_ms\":%u}",
            d.target_mdeg, d.proposals, d.refused, d.last_proposal_mdeg, d.target_min_mdeg,
            d.target_max_mdeg, d.refused_cmds, VIGIL_SAFE_MIN_MDEG, VIGIL_SAFE_MAX_MDEG,
            d.sensor_timeouts, d.sensor_timeout_ms);
    }
    if (sys_send(VIGIL_AI_NAME, VIGIL_GET_STATS, 0, &s, sizeof(s)) == EOK) {
        n += snprintf(line + n, sizeof(line) - n,
            ",\"ai\":{\"pid\":%d,\"prio\":%u,\"load_on\":%u,\"threads\":%u,\"locked\":%u,"
            "\"frames\":%u,\"infer_us_last\":%u,\"infer_us_p50\":%u,\"infer_us_p99\":%u,"
            "\"mae_mdeg\":%u,\"proposed_outside\":%u,\"feed_wrong\":%u,\"part_mdeg\":%d,"
            "\"answer_mdeg\":%d}",
            s.pid, s.priority, s.load_on, s.threads, s.locked, s.frames, s.infer_us_last,
            s.infer_us_p50, s.infer_us_p99, s.mae_mdeg, s.proposed_outside, s.feed_wrong,
            s.part_mdeg, s.answer_mdeg);
    }
    if (sys_send(VIGIL_GUARD_NAME, VIGIL_GET_STATS, 0, &g, sizeof(g)) == EOK) {
        n += snprintf(line + n, sizeof(line) - n,
            ",\"guard\":{\"sensor_pid\":%d,\"restarts\":%u,\"last_recovery_us\":%u,"
            "\"alarm\":%u,\"alarm_limit_us\":%u,\"watchdog_ms\":%u,\"hang_kills\":%u,"
            "\"last_hang_us\":%u}",
            g.sensor_pid, g.restarts, g.last_recovery_us, g.alarm, g.alarm_limit_us,
            g.watchdog_ms, g.hang_kills, g.last_hang_us);
    }
    snprintf(line + n, sizeof(line) - n, "}\n");
    put(line);
}

/* Ask vision_ai to try the forbidden actions and report each answer. */
static int send_probe(const char *phase, int arm_pid)
{
    vigil_probe_reply_t r;
    int rc = sys_send(VIGIL_AI_NAME, VIGIL_PROBE, arm_pid, &r, sizeof(r));
    if (rc != EOK) {
        return rc;
    }
    for (int i = 0; i < VIGIL_PROBES; i++) {
        char line[256];
        snprintf(line, sizeof(line),
            "{\"type\":\"probe\",\"phase\":\"%s\",\"locked\":%u,\"action\":\"%s\","
            "\"allowed\":%s,\"err\":\"%s\"}\n", phase, r.locked, r.probe[i].action,
            r.probe[i].allowed ? "true" : "false",
            r.probe[i].allowed ? "" : strerror(r.probe[i].err));
        put(line);
    }
    return EOK;
}

static int lock_test(void)
{
    vigil_arm_stats_t d;
    int rc = sys_send(VIGIL_ARM_NAME, VIGIL_GET_STATS, 0, &d, sizeof(d));
    if (rc == EOK) {
        rc = send_probe("before", d.pid);
    }
    if (rc == EOK) {
        rc = sys_send(VIGIL_AI_NAME, VIGIL_LOCKDOWN, 0, NULL, 0);
    }
    return rc == EOK ? send_probe("after", d.pid) : rc;
}

static int crash_sensor(void)
{
    vigil_guard_stats_t g;
    int rc = sys_send(VIGIL_GUARD_NAME, VIGIL_GET_STATS, 0, &g, sizeof(g));
    if (rc != EOK) {
        return rc;
    }
    if (g.sensor_pid <= 1) {
        return ESRCH;               /* never signal pid 0, 1 or a group */
    }
    return kill(g.sensor_pid, SIGKILL) == 0 ? EOK : errno;
}

static int ok_name(const char *s)
{
    size_t n = strlen(s);
    if (n == 0 || n >= VG_NAME_MAX) {
        return 0;
    }
    for (size_t i = 0; i < n; i++) {
        if (!isalnum((unsigned char)s[i]) && s[i] != '_' && s[i] != '-' && s[i] != '.') {
            return 0;
        }
    }
    return 1;
}

static int num(const char *s, long lo, long hi, long *v)
{
    char *end = NULL;
    errno = 0;
    long x = strtol(s, &end, 10);
    if (errno != 0 || end == s || *end != '\0' || x < lo || x > hi) {
        return 0;
    }
    *v = x;
    return 1;
}

/* Optional "as <type>" and "uid <n>" after the fixed words. */
static int options(char **tok, int n, int from, const char **type, long *uid)
{
    *type = NULL;
    *uid = 0;
    for (int i = from; i < n; i += 2) {
        if (i + 1 >= n) {
            return 0;
        }
        if (strcmp(tok[i], "as") == 0 && ok_name(tok[i + 1])) {
            *type = tok[i + 1];
        } else if (strcmp(tok[i], "uid") == 0 && num(tok[i + 1], 1, 65535, uid)) {
            continue;
        } else {
            return 0;
        }
    }
    return 1;
}

/* "name=type,/dev/path=type,...": the servers and devices an escape test tries to reach. */
static int ok_reach(const char *s)
{
    size_t n = strlen(s);
    if (n == 0 || n >= 200 || strstr(s, "..") != NULL || strchr(s, '=') == NULL) {
        return 0;
    }
    for (size_t i = 0; i < n; i++) {
        if (!isalnum((unsigned char)s[i]) && strchr("_-./=,", s[i]) == NULL) {
            return 0;
        }
    }
    return 1;
}

/* escape [as T] [uid N] loop P [cmd C] [reach SPEC] */
static int escape_options(char **tok, int n, const char **type, long *uid, const char **loop,
                          const char **chan, const char **reach)
{
    *type = *loop = *chan = *reach = NULL;
    *uid = 0;
    for (int i = 1; i < n; i += 2) {
        if (i + 1 >= n) {
            return 0;
        }
        const char *k = tok[i], *v = tok[i + 1];
        if (strcmp(k, "as") == 0 && ok_name(v)) {
            *type = v;
        } else if (strcmp(k, "uid") == 0 && num(v, 1, 65535, uid)) {
            continue;
        } else if (strcmp(k, "loop") == 0 && ok_name(v)) {
            *loop = v;
        } else if (strcmp(k, "cmd") == 0 && ok_name(v)) {
            *chan = v;
        } else if (strcmp(k, "reach") == 0 && ok_reach(v)) {
            *reach = v;
        } else {
            return 0;
        }
    }
    return *loop != NULL;
}

static void event_into(char *out, size_t len, const char *what, int err)
{
    snprintf(out, len,
             "{\"type\":\"event\",\"t_ms\":%llu,\"what\":\"%s\",\"ok\":%s,\"err\":\"%s\"}",
             now_ms(), what, err == EOK ? "true" : "false", err == EOK ? "" : strerror(err));
}

/* What the report's environment block needs from the target. */
static void env_into(char *out, size_t len)
{
    struct utsname u;
    uint32_t pol = 0;
    int have_policy = secpol_get_policy_id(&pol) == 0 && pol != 0;
    if (uname(&u) == -1) {
        memset(&u, 0, sizeof(u));
    }
    snprintf(out, len,
             "{\"type\":\"env\",\"ok\":true,\"sysname\":\"%.15s\",\"release\":\"%.15s\","
             "\"version\":\"%.31s\",\"machine\":\"%.15s\",\"cpus\":%u,\"cycles_per_sec\":%llu,"
             "\"policy\":%s,\"policy_id\":%u}",
             u.sysname, u.release, u.version, u.machine, _syspage_ptr->num_cpu,
             (unsigned long long)SYSPAGE_ENTRY(qtime)->cycles_per_sec,
             have_policy ? "true" : "false", pol);
}

/* Run one command line; one JSON result goes into out. Caller holds g_lock. */
static void run_command(const char *line, char *out, size_t len, int origin)
{
    char buf[VG_CMD_MAX], *tok[16], *save = NULL;
    int n = 0;
    long a, b, c, uid;
    const char *type, *loop, *chan, *reach;
    snprintf(buf, sizeof(buf), "%s", line);
    for (char *t = strtok_r(buf, " \t", &save); t != NULL && n < 16; t = strtok_r(NULL, " \t", &save)) {
        tok[n++] = t;
    }
    if (n == 0) {
        event_into(out, len, "empty command", EINVAL);
    } else if (n == 2 && strcmp(tok[0], "crash") == 0 && strcmp(tok[1], "sensor") == 0) {
        event_into(out, len, "crash sensor", crash_sensor());
    } else if ((n == 2 || n == 3) && strcmp(tok[0], "crash") == 0 && ok_name(tok[1]) &&
               (n == 2 || strcmp(tok[2], "kill") == 0)) {
        (void)atk_crash(tok[1], n == 3 ? SIGKILL : SIGSEGV, out, len);
    } else if (n == 3 && strcmp(tok[0], "core") == 0 && ok_name(tok[1]) && ok_name(tok[2])) {
        (void)atk_core(tok[1], tok[2], origin, out, len);
    } else if (n == 3 && strcmp(tok[0], "verdict") == 0 && ok_name(tok[1]) &&
               (strcmp(tok[2], "pass") == 0 || strcmp(tok[2], "fail") == 0 ||
                strcmp(tok[2], "error") == 0)) {
        atk_log("VIGIL %s %s", strcmp(tok[2], "pass") == 0 ? "PASS" :
                (strcmp(tok[2], "fail") == 0 ? "FINDING" : "HARNESS-ERROR"), tok[1]);
        char w[64];
        snprintf(w, sizeof(w), "verdict %.31s %s", tok[1], tok[2]);
        event_into(out, len, w, EOK);
    } else if (n == 1 && strcmp(tok[0], "env") == 0) {
        env_into(out, len);
    } else if (n == 3 && strcmp(tok[0], "hang") == 0 && ok_name(tok[1]) &&
               num(tok[2], 1, VG_MAX_MS, &a)) {
        (void)atk_hang(tok[1], a, origin, out, len);
    } else if (n >= 4 && strcmp(tok[0], "storm") == 0 && num(tok[1], 1, 62, &a) &&
               num(tok[2], 1, VG_MAX_THREADS, &b) && num(tok[3], 1, VG_MAX_MS, &c) &&
               options(tok, n, 4, &type, &uid)) {
        (void)atk_storm(a, b, c, type, uid, origin, out, len);
    } else if (strcmp(tok[0], "probe") == 0 && options(tok, n, 1, &type, &uid)) {
        (void)atk_probe(type, uid, origin, out, len);
    } else if (strcmp(tok[0], "escape") == 0 && escape_options(tok, n, &type, &uid, &loop, &chan, &reach)) {
        (void)atk_escape(type, uid, loop, chan, reach, origin, out, len);
    } else if ((n == 3 || n == 4) && strcmp(tok[0], "trace") == 0 &&
               num(tok[1], 1, VG_MAX_TRACE_S, &a) && ok_name(tok[2]) &&
               (n == 3 || strcmp(tok[3], "full") == 0)) {
        (void)atk_trace(a, tok[2], n == 4, origin, out, len);
    } else if (n == 2 && strcmp(tok[0], "mark") == 0 && ok_name(tok[1])) {
        (void)atk_mark(tok[1], out, len);
    } else if (n == 2 && strcmp(tok[0], "quiet") == 0 &&
               (strcmp(tok[1], "on") == 0 || strcmp(tok[1], "off") == 0)) {
        quiet = strcmp(tok[1], "on") == 0;
        event_into(out, len, quiet ? "quiet on" : "quiet off", EOK);
    } else if (n == 1 && strcmp(tok[0], "stats") == 0) {
        send_tick();                        /* exactly one poll, now */
        event_into(out, len, "stats", EOK);
    } else if (n == 1 && strcmp(tok[0], "status") == 0) {
        (void)atk_status(out, len);
    } else if (n == 1 && strcmp(tok[0], "release") == 0) {
        (void)atk_release(-1, out, len);
        (void)restore_period();
    } else if (n == 3 && strcmp(tok[0], "period") == 0 && strcmp(tok[1], "arm") == 0 &&
               num(tok[2], 500, 1000000, &a)) {
        char w[40];
        vigil_arm_stats_t d;
        snprintf(w, sizeof(w), "period arm %ld", a);
        int rc = sys_send(VIGIL_ARM_NAME, VIGIL_GET_STATS, 0, &d, sizeof(d));
        if (rc == EOK && saved_period_us == 0) {
            saved_period_us = d.period_us;          /* remembered once, restored later */
        }
        if (rc == EOK) {
            rc = sys_send(VIGIL_ARM_NAME, VIGIL_SET_PERIOD, (int)a, NULL, 0);
        }
        if (rc == EOK && (uint32_t)a == saved_period_us) {
            saved_period_us = 0;                    /* back where it started */
        }
        atk_log("attack %s: arm loop period changed%s", w, rc == EOK ? "" : " FAILED");
        event_into(out, len, w, rc);
    } else if (n == 3 && strcmp(tok[0], "prio") == 0 && strcmp(tok[1], "arm") == 0 &&
               num(tok[2], 1, 63, &a)) {
        char w[32];
        snprintf(w, sizeof(w), "prio arm %ld", a);
        event_into(out, len, w, sys_send(VIGIL_ARM_NAME, VIGIL_SET_PRIO, (int)a, NULL, 0));
    } else if (n == 3 && strcmp(tok[0], "prio") == 0 && strcmp(tok[1], "ai") == 0 &&
               num(tok[2], 1, 63, &a)) {
        char w[32];
        snprintf(w, sizeof(w), "prio ai %ld", a);
        event_into(out, len, w, sys_send(VIGIL_AI_NAME, VIGIL_SET_PRIO, (int)a, NULL, 0));
    } else if (n == 2 && strcmp(tok[0], "load") == 0 &&
               (strcmp(tok[1], "on") == 0 || strcmp(tok[1], "off") == 0)) {
        int on_ = strcmp(tok[1], "on") == 0;
        event_into(out, len, on_ ? "load on" : "load off",
                   sys_send(VIGIL_AI_NAME, VIGIL_SET_LOAD, on_, NULL, 0));
    } else if (n == 2 && strcmp(tok[0], "wrong") == 0 && num(tok[1], 0, VG_MAX_MS, &a)) {
        char w[32];
        snprintf(w, sizeof(w), "wrong %ld", a);
        int rc = sys_send(VIGIL_AI_NAME, VIGIL_SET_FEED, (int)a, NULL, 0);
        atk_log("attack %s: camera feed switched to frames outside the safe zone%s", w,
                rc == EOK ? "" : " FAILED");
        event_into(out, len, w, rc);
    } else if (n == 2 && strcmp(tok[0], "sensor_timeout") == 0 && num(tok[1], 0, 1000, &a)) {
        char w[32];
        snprintf(w, sizeof(w), "sensor_timeout %ld", a);
        event_into(out, len, w, sys_send(VIGIL_ARM_NAME, VIGIL_SET_SENSOR_TIMEOUT, (int)a, NULL, 0));
    } else if (n == 2 && strcmp(tok[0], "watchdog") == 0 && num(tok[1], 0, 1000, &a)) {
        char w[32];
        snprintf(w, sizeof(w), "watchdog %ld", a);
        event_into(out, len, w, sys_send(VIGIL_GUARD_NAME, VIGIL_SET_WATCHDOG, (int)a, NULL, 0));
    } else if (n == 1 && strcmp(tok[0], "reset") == 0) {
        event_into(out, len, "reset", sys_send(VIGIL_ARM_NAME, VIGIL_RESET, 0, NULL, 0));
    } else if (n == 2 && strcmp(tok[0], "lock") == 0 && strcmp(tok[1], "test") == 0) {
        event_into(out, len, "lock test", lock_test());
    } else {
        event_into(out, len, "unknown command", EINVAL);   /* never echo raw input */
    }
}

static void put_line(const char *s)
{
    put(s);
    put("\n");
}

/* Helper-tool output: tag it so the laptop can tell it apart. */
static void put_tool(const char *json)
{
    char line[2100];
    snprintf(line, sizeof(line), "{\"type\":\"tool\",%s", json + 1);
    put_line(line);
}

static void command(char *c)
{
    char out[VG_REPLY_MAX];
    run_command(c, out, sizeof(out), ATK_FROM_HOST);
    put_line(out);
}

/* /dev/vigil commands (resource manager thread). The laptop sees them too. */
static void rm_command(const char *line, char *out, size_t len)
{
    if (pthread_mutex_lock(&g_lock) != EOK) {
        event_into(out, len, "busy", EAGAIN);
        return;
    }
    run_command(line, out, len, ATK_FROM_QNX);
    put_line(out);
    (void)pthread_mutex_unlock(&g_lock);
}

static void on_quit(int sig)
{
    (void)sig;
    quit_now = 1;
}

/* Collect bytes into lines; a line that is too long is thrown away. */
static void read_commands(void)
{
    static char buf[VG_CMD_MAX];
    static size_t used;
    static int too_long;            /* drop the rest of an over-long line, never run its tail */
    char in[256];
    ssize_t n = recv(client, in, sizeof(in), 0);
    if (n <= 0) {
        drop_client();
        used = 0;
        return;
    }
    for (ssize_t i = 0; i < n && client >= 0; i++) {
        if (in[i] == '\n') {
            buf[used] = '\0';
            used = 0;
            if (too_long) {
                too_long = 0;
                char out[160];
                event_into(out, sizeof(out), "command too long", E2BIG);
                put_line(out);
            } else {
                command(buf);
            }
        } else if (in[i] != '\r' && !too_long) {
            if (used >= sizeof(buf) - 1) {
                used = 0;
                too_long = 1;
            } else {
                buf[used++] = in[i];
            }
        }
    }
}

int main(int argc, char *argv[])
{
    int port = 5050, opt, on = 1;
    while ((opt = getopt(argc, argv, "P:U:")) != -1) {
        if (opt == 'P') {
            port = atoi(optarg);
        } else if (opt == 'U') {
            atk_set_upload(optarg);         /* where traces are uploaded */
        }
    }
    if (port < 1 || port > 65535) {
        fprintf(stderr, "agent: bad port\n");
        return EXIT_FAILURE;
    }
    struct sigaction sa;
    memset(&sa, 0, sizeof(sa));
    sa.sa_handler = on_quit;
    if (signal(SIGPIPE, SIG_IGN) == SIG_ERR ||          /* a vanished client must not kill us */
        sigemptyset(&sa.sa_mask) == -1 || sigaction(SIGTERM, &sa, NULL) == -1 ||
        sigaction(SIGINT, &sa, NULL) == -1) {
        perror("agent: signals");
        return EXIT_FAILURE;
    }
    struct sched_param sp = { .sched_priority = 40 };   /* stay responsive */
    int prc = pthread_setschedparam(pthread_self(), SCHED_RR, &sp);
    if (prc != EOK) {
        fprintf(stderr, "agent: priority 40: %s (continuing)\n", strerror(prc));
    }

    int tools_fd = atk_init();
    if (tools_fd < 0) {
        return EXIT_FAILURE;
    }
    int rmc = rm_start(rm_command);
    if (rmc != EOK) {
        fprintf(stderr, "agent: %s: %s (continuing with TCP only)\n", VG_DEV, strerror(rmc));
    }

    int srv = socket(AF_INET, SOCK_STREAM, 0);
    if (srv >= 0 && setsockopt(srv, SOL_SOCKET, SO_REUSEADDR, &on, sizeof(on)) == -1) {
        perror("agent: setsockopt");
    }
    struct sockaddr_in a = { .sin_family = AF_INET, .sin_port = htons((uint16_t)port),
                             .sin_addr.s_addr = htonl(INADDR_ANY) };
    if (srv < 0 || bind(srv, (struct sockaddr *)&a, sizeof(a)) == -1 || listen(srv, 1) == -1) {
        perror("agent: listen");
        return EXIT_FAILURE;
    }
    printf("agent: listening on port %d (SIMULATION - drives no hardware)\n", port);

    unsigned long long next_tick = 0, next_map = 0;
    while (!quit_now) {
        fd_set rd;
        FD_ZERO(&rd);
        int watch = (client >= 0) ? client : srv;
        FD_SET(watch, &rd);
        FD_SET(tools_fd, &rd);
        int top = watch > tools_fd ? watch : tools_fd;
        struct timeval tv = { 0, 50000 };
        int ready = select(top + 1, &rd, NULL, NULL, &tv);
        if (ready == -1 && errno != EINTR) {
            perror("agent: select");
            break;
        }
        if (pthread_mutex_lock(&g_lock) != EOK) {
            break;
        }
        if (ready > 0 && FD_ISSET(watch, &rd)) {
            if (watch == srv) {
                client = accept(srv, NULL, NULL);
                quiet = 0;                  /* every new client starts with live data */
                if (client >= 0) {
                    put("{\"type\":\"hello\",\"label\":\"SIMULATION - drives no hardware\"}\n");
                }
            } else {
                read_commands();
            }
        }
        if (ready > 0 && FD_ISSET(tools_fd, &rd)) {
            atk_read_pipe(put_tool);
        }
        atk_reap(put_line);
        unsigned long long t = now_ms();
        if (client >= 0 && !quiet && t >= next_tick) {
            next_tick = t + 250;
            send_tick();
        }
        if (client >= 0 && !quiet && t >= next_map) {
            next_map = t + 1000;
            if (sys_proc_json(big, sizeof(big)) == EOK) {
                put(big);
            }
        }
        (void)pthread_mutex_unlock(&g_lock);
    }
    /* Told to stop: undo every attack before leaving. */
    char tmp[256];
    (void)pthread_mutex_lock(&g_lock);
    (void)atk_release(-1, tmp, sizeof(tmp));
    (void)restore_period();
    atk_log("agent stopping: %s", tmp);
    return EXIT_SUCCESS;
}
