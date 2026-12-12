// Vigil: read a QNX security policy source file (.secpol) well enough to answer
// "which abilities does type T have?". Only `allow T self:ability { ... };` blocks matter here.
//
//   const pol = parseSecpol(text);
//   granted(pol, 'vision_ai_t', 'channel_connect:arm_ctl_t')  -> { granted: false }
//   granted(pol, 'agent_t', 'xprocess_query')                 -> { granted: true, range: '20-22,...' }

export function parseSecpol(text) {
  const types = new Map();       // type -> Map(ability -> [range strings])
  const noComments = text.replace(/#[^\n]*/g, '');
  const re = /allow\s+(\w+)\s+self:ability\s*\{([^}]*)\}\s*;/g;
  let m;
  while ((m = re.exec(noComments))) {
    const [, type, body] = m;
    if (!types.has(type)) types.set(type, new Map());
    const abil = types.get(type);
    for (const tok of body.split(/\s+/).filter(Boolean)) {
      const i = tok.indexOf(':');
      const name = i < 0 ? tok : tok.slice(0, i);
      const range = i < 0 ? '' : tok.slice(i + 1);
      if (!abil.has(name)) abil.set(name, []);
      abil.get(name).push(range);
    }
  }
  return { types };
}

// right: an ability name, or "channel_connect:<type>" for a connection to that type's servers.
export function granted(pol, type, right) {
  const abil = pol.types.get(type);
  if (!abil) return { granted: false, known_type: false };
  const [name, target] = right.split(':');
  const ranges = abil.get(name);
  if (!ranges) return { granted: false };
  if (name === 'channel_connect' && target) {
    const ok = ranges.some((r) => r === '' || r.split(',').includes(target));
    return { granted: ok };
  }
  const range = ranges.filter(Boolean).join(',');
  return range ? { granted: true, range } : { granted: true };
}

// Every ability QNX SDP 8.0 defines (sys/procmgr.h, PROCMGR_AID_*), as policies spell them.
export const ALL_ABILITIES = [
  'spawn_setuid', 'spawn_setgid', 'setuid', 'setgid', 'getid', 'pathspace', 'reboot', 'cpumode',
  'runstate', 'confset', 'rsrcdbmgr', 'session', 'umask', 'event', 'rlimit', 'mem_add', 'mem_phys',
  'mem_special', 'mem_global', 'mem_peer', 'mem_lock', 'spawn', 'fork', 'prot_exec', 'wait',
  'msg_queue', 'clockset', 'dumper', 'interrupt', 'kpipe_create', 'io', 'trace', 'priority',
  'connection', 'schedule', 'signal', 'timer', 'pgrp', 'map_fixed', 'path_trust', 'swap',
  'rconstraint', 'child_newapp', 'public_channel', 'aps_root', 'able_create', 'runstate_burst',
  'default_timer_tolerance', 'xprocess_query', 'chroot', 'power', 'prot_write_and_exec', 'srandom',
  'hyp', 'rlimit_peer', 'channel_connect', 'mac_policy', 'settypeid', 'able_priv', 'xprocess_able',
  'xprocess_debug', 'xprocess_mem_read', 'high_resolution_timer', 'untrusted_exec',
  'server_monitor', 'sigev_thread', 'privreg', 'mountifs', 'container_create',
  'container_destroy', 'container_query', 'setcontainerid',
];
