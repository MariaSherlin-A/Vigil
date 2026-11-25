/*
 * agent.c - Vigil's reporter: streams live system data to the laptop.
 *
 * SIMULATION - not a medical device.
 *
 * Speaks line-delimited JSON over TCP (default port 5050), one client at a
 * time. Every 250 ms it asks each Vigil program for its numbers using QNX
 * message passing; every second it sends the process map.
 *
 * Commands from the laptop, one per line:
 *   prio dose N | prio sync N | load on | load off | reset
 *   crash sensor | lock test
 *
 * Commands need no password, so this is a lab tool only: run-qemu forwards
 * the port to 127.0.0.1 on the laptop and nowhere else.
 *
 * Usage: agent [-P port]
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
#include "agent_sys.h"

static int client = -1;             /* the connected laptop, or -1 */
static char big[32768];             /* process-map line */

static unsigned long long now_ms(void)
{
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (unsigned long long)ts.tv_sec * 1000ULL + (unsigned long long)ts.tv_nsec / 1000000ULL;
}

static void drop_client(void)
{
    close(client);
    client = -1;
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

static void event(const char *what, int err)
{
    char line[256];
    snprintf(line, sizeof(line),
             "{\"type\":\"event\",\"t_ms\":%llu,\"what\":\"%s\",\"ok\":%s,\"err\":\"%s\"}\n",
             now_ms(), what, err == EOK ? "true" : "false", err == EOK ? "" : strerror(err));
    put(line);
}

/* One "tick" line: the latest numbers from all three servers. */
static void send_tick(void)
{
    vigil_dose_stats_t d;
    vigil_sync_stats_t s;
    vigil_guard_stats_t g;
    char line[1024];            /* comfortably larger than the longest line */
    int n = snprintf(line, sizeof(line), "{\"type\":\"tick\",\"t_ms\":%llu", now_ms());

    if (sys_send(VIGIL_DOSE_NAME, VIGIL_GET_STATS, 0, &d, sizeof(d)) == EOK) {
        n += snprintf(line + n, sizeof(line) - n,
            ",\"dose\":{\"pid\":%d,\"period_us\":%u,\"prio\":%u,\"cycles\":%llu,\"misses\":%llu,"
            "\"last_late_us\":%u,\"max_late_us\":%u,\"flow_mlh_x10\":%u,\"sensor_errors\":%u,\"hist\":[",
            d.pid, d.period_us, d.priority, (unsigned long long)d.cycles,
            (unsigned long long)d.misses, d.last_late_us, d.max_late_us,
            d.flow_mlh_x10, d.sensor_errors);
        for (int i = 0; i < VIGIL_HIST_BUCKETS; i++) {
            n += snprintf(line + n, sizeof(line) - n, "%s%u", i ? "," : "", d.hist[i]);
        }
        n += snprintf(line + n, sizeof(line) - n, "]}");
    }
    if (sys_send(VIGIL_SYNC_NAME, VIGIL_GET_STATS, 0, &s, sizeof(s)) == EOK) {
        n += snprintf(line + n, sizeof(line) - n,
            ",\"sync\":{\"pid\":%d,\"prio\":%u,\"load_on\":%u,\"threads\":%u,\"locked\":%u}",
            s.pid, s.priority, s.load_on, s.threads, s.locked);
    }
    if (sys_send(VIGIL_GUARD_NAME, VIGIL_GET_STATS, 0, &g, sizeof(g)) == EOK) {
        n += snprintf(line + n, sizeof(line) - n,
            ",\"guard\":{\"sensor_pid\":%d,\"restarts\":%u,\"last_recovery_us\":%u,"
            "\"alarm\":%u,\"alarm_limit_us\":%u}",
            g.sensor_pid, g.restarts, g.last_recovery_us, g.alarm, g.alarm_limit_us);
    }
    snprintf(line + n, sizeof(line) - n, "}\n");
    put(line);
}

/* Ask ward_sync to try the forbidden actions and report each answer. */
static int send_probe(const char *phase, int pump_pid)
{
    vigil_probe_reply_t r;
    int rc = sys_send(VIGIL_SYNC_NAME, VIGIL_PROBE, pump_pid, &r, sizeof(r));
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
    vigil_dose_stats_t d;
    int rc = sys_send(VIGIL_DOSE_NAME, VIGIL_GET_STATS, 0, &d, sizeof(d));
    if (rc == EOK) {
        rc = send_probe("before", d.pid);
    }
    if (rc == EOK) {
        rc = sys_send(VIGIL_SYNC_NAME, VIGIL_LOCKDOWN, 0, NULL, 0);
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

static void command(char *c)
{
    int v, rc;
    char name[32];
    if (sscanf(c, "prio dose %d", &v) == 1) {
        rc = sys_send(VIGIL_DOSE_NAME, VIGIL_SET_PRIO, v, NULL, 0);
        snprintf(name, sizeof(name), "prio dose %d", v);
    } else if (sscanf(c, "prio sync %d", &v) == 1) {
        rc = sys_send(VIGIL_SYNC_NAME, VIGIL_SET_PRIO, v, NULL, 0);
        snprintf(name, sizeof(name), "prio sync %d", v);
    } else if (strcmp(c, "load on") == 0 || strcmp(c, "load off") == 0) {
        rc = sys_send(VIGIL_SYNC_NAME, VIGIL_SET_LOAD, c[6] == 'n', NULL, 0);
        snprintf(name, sizeof(name), "load %s", c[6] == 'n' ? "on" : "off");
    } else if (strcmp(c, "reset") == 0) {
        rc = sys_send(VIGIL_DOSE_NAME, VIGIL_RESET, 0, NULL, 0);
        snprintf(name, sizeof(name), "reset");
    } else if (strcmp(c, "crash sensor") == 0) {
        rc = crash_sensor();
        snprintf(name, sizeof(name), "crash sensor");
    } else if (strcmp(c, "lock test") == 0) {
        rc = lock_test();
        snprintf(name, sizeof(name), "lock test");
    } else {
        rc = EINVAL;                /* never echo raw input into JSON */
        snprintf(name, sizeof(name), "unknown command");
    }
    event(name, rc);
}

/* Collect bytes into lines; a line that is too long is thrown away. */
static void read_commands(void)
{
    static char buf[128];
    static size_t used;
    char in[128];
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
            command(buf);
        } else if (in[i] != '\r') {
            if (used >= sizeof(buf) - 1) {
                used = 0;
            }
            buf[used++] = in[i];
        }
    }
}

int main(int argc, char *argv[])
{
    int port = 5050, opt, on = 1;
    while ((opt = getopt(argc, argv, "P:")) != -1) {
        if (opt == 'P') {
            port = atoi(optarg);
        }
    }
    signal(SIGPIPE, SIG_IGN);       /* a vanished client must not kill us */
    struct sched_param sp = { .sched_priority = 40 };   /* stay responsive */
    pthread_setschedparam(pthread_self(), SCHED_RR, &sp);

    int srv = socket(AF_INET, SOCK_STREAM, 0);
    setsockopt(srv, SOL_SOCKET, SO_REUSEADDR, &on, sizeof(on));
    struct sockaddr_in a = { .sin_family = AF_INET, .sin_port = htons((uint16_t)port),
                             .sin_addr.s_addr = htonl(INADDR_ANY) };
    if (srv < 0 || bind(srv, (struct sockaddr *)&a, sizeof(a)) == -1 || listen(srv, 1) == -1) {
        perror("agent: listen");
        return EXIT_FAILURE;
    }
    printf("agent: listening on port %d (SIMULATION - not a medical device)\n", port);

    unsigned long long next_tick = 0, next_map = 0;
    for (;;) {
        fd_set rd;
        FD_ZERO(&rd);
        int watch = (client >= 0) ? client : srv;
        FD_SET(watch, &rd);
        struct timeval tv = { 0, 50000 };
        if (select(watch + 1, &rd, NULL, NULL, &tv) > 0) {
            if (watch == srv) {
                client = accept(srv, NULL, NULL);
                put("{\"type\":\"hello\",\"label\":\"SIMULATION - not a medical device\"}\n");
            } else {
                read_commands();
            }
        }
        unsigned long long t = now_ms();
        if (client >= 0 && t >= next_tick) {
            next_tick = t + 250;
            send_tick();
        }
        if (client >= 0 && t >= next_map) {
            next_map = t + 1000;
            if (sys_proc_json(big, sizeof(big)) == EOK) {
                put(big);
            }
        }
    }
}
