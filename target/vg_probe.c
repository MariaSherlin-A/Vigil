/*
 * vg_probe.c - Vigil's probe: a process the agent launches AS an untrusted security type.
 *
 * SIMULATION tooling.
 *
 * The point of an escape test is that the attacker must not cooperate. So the probe is
 * Vigil's own program, launched by the agent with the untrusted type and user that the
 * contract names (posix_spawn + secpol_posix_spawnattr_settypeid + posix_spawnattr_setcred).
 * It first reports who it really is (uid, security type, whether a policy is in force);
 * the escape attack (G5) then has it try each right the policy does not grant.
 *
 * Prints JSON lines on stdout.
 * Usage: vg_probe            (identity only)
 */
#include <errno.h>
#include <pthread.h>
#include <sched.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <secpol/secpol.h>

int main(void)
{
    uint32_t policy_id = 0;
    int have_policy = (secpol_get_policy_id(&policy_id) == 0 && policy_id != 0);  /* 0 = none */
    uint32_t type_id = secpol_type_id();
    const char *type_name = have_policy ? secpol_get_type_name(NULL, type_id) : NULL;

    int policy;
    struct sched_param sp;
    int prio = (pthread_getschedparam(pthread_self(), &policy, &sp) == EOK) ? sp.sched_priority : -1;

    printf("{\"tool\":\"vg_probe\",\"step\":\"identity\",\"pid\":%d,\"uid\":%u,\"euid\":%u,"
           "\"gid\":%u,\"policy\":%s,\"policy_id\":%u,\"type_id\":%u,\"type\":\"%.40s\",\"prio\":%d}\n",
           (int)getpid(), (unsigned)getuid(), (unsigned)geteuid(), (unsigned)getgid(),
           have_policy ? "true" : "false", policy_id, type_id,
           type_name ? type_name : "", prio);
    return fflush(stdout) == 0 ? EXIT_SUCCESS : EXIT_FAILURE;
}
