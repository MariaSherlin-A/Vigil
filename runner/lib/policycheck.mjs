// Vigil: static check of a QNX security policy source (.secpol): which rights are wider than
// the program needs? It reads the policy files only; nothing runs on the target.
//
//   const r = checkPolicy([{ file, text }], { types: ['arm_ctl_t'], harness: ['agent_t'] });
//
// A finding is a right in an `allow T self:ability { ... };` block that lets a program reach
// past itself: hardware, other processes' memory, other user ids, any server at all.
// Severity: high (a program holding it can affect the whole system), medium (worth a look),
// info (narrow or expected). A range (e.g. setuid:501) lowers the severity one step.
// These are review findings for the person who owns the policy, not a certification.

// ability -> [severity, what it lets a program do]. Only abilities named here are reported.
const RISKY = {
  mem_phys: ['high', 'map physical memory'],
  mem_add: ['high', 'add physical memory to the system'],
  io: ['high', 'use I/O port privileges'],
  interrupt: ['high', 'attach interrupt handlers'],
  xprocess_debug: ['high', 'debug other processes'],
  xprocess_mem_read: ['high', "read other processes' memory"],
  reboot: ['high', 'reboot the system'],
  clockset: ['high', 'set the system clock'],
  setuid: ['high', 'change its own user id'],
  setgid: ['high', 'change its own group id'],
  spawn_setuid: ['high', 'start children with another user id'],
  spawn_setgid: ['high', 'start children with another group id'],
  settypeid: ['high', 'start children as another security type'],
  mac_policy: ['high', 'change the security policy'],
  able_priv: ['high', 'create privileged abilities'],
  privreg: ['high', 'use privileged registers'],
  hyp: ['high', 'make hypervisor calls'],
  path_trust: ['high', 'mark file systems as trusted for execution'],
  prot_write_and_exec: ['high', 'map memory both writable and executable'],
  mountifs: ['high', 'mount image file systems'],
  rlimit_peer: ['medium', "raise other processes' resource limits"],
  xprocess_query: ['medium', 'query details of other processes'],
  priority: ['medium', 'raise thread priority above the unprivileged limit'],
  signal: ['medium', 'signal processes owned by another user'],
  trace: ['medium', 'run the kernel tracer, which sees every process'],
  rlimit: ['medium', 'raise its own resource limits'],
};
// Abilities that only matter for the program we do not trust.
const UNTRUSTED_ONLY = {
  spawn: ['medium', 'start other programs'],
  fork: ['medium', 'fork copies of itself'],
};
const LOWER = { high: 'medium', medium: 'info', info: 'info' };

// Every ability block with its file and line.
export function parseBlocks(file, text) {
  const blocks = [];
  const re = /allow\s+(\w+)\s+self:ability\s*\{([^}]*)\}\s*;/g;
  const clean = text.replace(/#[^\n]*/g, (c) => ' '.repeat(c.length));   // keep offsets
  let m;
  while ((m = re.exec(clean))) {
    const line = clean.slice(0, m.index).split('\n').length;
    const toks = m[2].split(/\s+/).filter(Boolean).map((t) => {
      const i = t.indexOf(':');
      return i < 0 ? { name: t, range: '' } : { name: t.slice(0, i), range: t.slice(i + 1) };
    });
    blocks.push({ file, line, type: m[1], nonroot: toks.some((t) => t.name === 'nonroot'),
                  abilities: toks.filter((t) => t.name !== 'nonroot' && t.name !== 'root') });
  }
  return blocks;
}

export function checkPolicy(files, { types, harness = [], untrusted = null, testOnly = [] }) {
  const blocks = files.flatMap((f) => parseBlocks(f.file, f.text));
  const known = new Set(blocks.map((b) => b.type));
  const missing = [...types, ...harness].filter((t) => !known.has(t));
  const findings = [];
  for (const b of blocks) {
    const role = types.includes(b.type) ? 'app' : harness.includes(b.type) ? 'harness' : null;
    if (!role) continue;
    for (const ab of b.abilities) {
      let rule = RISKY[ab.name] ?? (b.type === untrusted ? UNTRUSTED_ONLY[ab.name] : undefined);
      let why = rule?.[1];
      if (ab.name === 'channel_connect' && !ab.range) rule = ['high', ''], why = 'connect to any server on the system';
      if (!rule) continue;
      const severity = ab.range ? LOWER[rule[0]] : rule[0];
      findings.push({
        severity, type: b.type, role, right: ab.range ? `${ab.name}:${ab.range}` : ab.name, why,
        ...(ab.range ? { limited_to: ab.range } : {}),
        ...(b.nonroot ? { nonroot: true } : {}),
        ...(testOnly.includes(b.file) ? { test_only: true } : {}),
        file: b.file, line: b.line,
      });
    }
  }
  const order = { high: 0, medium: 1, info: 2 };
  findings.sort((a, b) => (a.role === b.role ? 0 : a.role === 'app' ? -1 : 1) ||
                          order[a.severity] - order[b.severity] || a.type.localeCompare(b.type));
  // What each checked type may connect to: the servers a compromise could reach.
  const reach = {};
  for (const t of [...types, ...harness]) {
    const r = blocks.filter((b) => b.type === t).flatMap((b) => b.abilities)
      .filter((a) => a.name === 'channel_connect').flatMap((a) => (a.range ? a.range.split(',') : ['(any)']));
    reach[t] = [...new Set(r)];
  }
  return { findings, reach, missing, blocks: blocks.length };
}
