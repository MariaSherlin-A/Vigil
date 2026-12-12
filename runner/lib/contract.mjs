// Vigil: read and check a contract (vigil.yaml). Every error names the line and, where it can,
// suggests the fix. The contract says what the system must never do; it never configures it.
//
//   const { contract, errors } = loadContract(text, 'contracts/arm.yaml');
import path from 'node:path';
import { parseDocument, LineCounter, isMap, isSeq, isScalar } from 'yaml';

export const CONTRACT_VERSION = 1;
const NAME = /^[A-Za-z0-9_-]{1,31}$/;          // the agent accepts nothing else

// Attack fields: [type, required, check] ; type: name|int|bool|ints|path
const ATTACKS = {
  crash:  { process: ['name', true], recover_ms: ['int', false, 1, 60000] },
  hang:   { process: ['name', true], ms: ['int', true, 1, 60000] },
  storm:  { priorities: ['ints', true, 1, 62], threads: ['int', false, 1, 16], ms: ['int', true, 100, 60000],
            as_untrusted: ['bool', false] },
  escape: { command: ['name', false], reach: ['pairs', false] },
  wrong:  { ms: ['int', true, 100, 60000] },
  squeeze: { periods_ms: ['ints', true, 1, 10000], ms: ['int', false, 1000, 60000], load: ['bool', false] },
  policy_check: { types: ['names', true], harness: ['names', false], extra: ['paths', false] },
};
const TOP = {
  vigil: ['int', true, 1, 1], target: ['name', true], label: ['str', false],
  deadline: ['map', true], untrusted: ['map', false], policy: ['path', false],
  runs: ['int', false, 1, 20], attacks: ['seq', true],
};
const DEADLINE = { process: ['name', true], period_ms: ['int', true, 1, 10000] };
const UNTRUSTED = { process: ['name', true], type: ['name', false], uid: ['int', false, 1, 65535] };

function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}

export function suggest(word, choices) {
  let best = null, bestD = Infinity;
  for (const c of choices) {
    const d = distance(word.toLowerCase(), c);
    if (d < bestD) { best = c; bestD = d; }
  }
  return bestD <= Math.max(2, Math.floor(word.length / 3)) ? best : null;
}

export function loadContract(text, file = 'vigil.yaml') {
  const lc = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lc, prettyErrors: false, uniqueKeys: true });
  const errors = [];
  const at = (node) => (node?.range ? lc.linePos(node.range[0]).line : 1);
  const err = (node, msg, fix) => errors.push({ file, line: at(node), message: msg, ...(fix ? { fix } : {}) });

  for (const e of doc.errors) {
    errors.push({ file, line: e.pos ? lc.linePos(e.pos[0]).line : 1, message: `YAML: ${e.message.split('\n')[0]}` });
  }
  if (errors.length) return { contract: null, errors };
  const root = doc.contents;
  if (!isMap(root)) {
    err(root, 'the contract must be a map of keys (vigil, target, deadline, attacks, ...)',
        'start from `node runner/vigil.mjs init`');
    return { contract: null, errors };
  }

  // Check one map against a field table; returns a plain object.
  const checkMap = (map, table, where) => {
    const out = {};
    if (!isMap(map)) {
      err(map, `${where} must be a map`, `write it as  key: value  lines or { key: value }`);
      return out;
    }
    for (const pair of map.items) {
      const key = String(pair.key?.value ?? pair.key);
      const spec = table[key];
      if (!spec) {
        const s = suggest(key, Object.keys(table));
        err(pair.key, `unknown key "${key}" in ${where}`,
            s ? `did you mean "${s}"?` : `allowed: ${Object.keys(table).join(', ') || '(none)'}`);
        continue;
      }
      const v = pair.value;
      const [type, , lo, hi] = spec;
      const val = isScalar(v) ? v.value : undefined;
      if (type === 'name') {
        if (typeof val !== 'string' || !NAME.test(val)) {
          err(v ?? pair.key, `${where}.${key} must be a name of 1-31 letters, digits, _ or -`, `for example: ${key}: ${key === 'target' ? 'robot-arm' : 'arm_ctl'}`);
        } else out[key] = val;
      } else if (type === 'str' || type === 'path') {
        if (typeof val !== 'string' || !val.length) err(v ?? pair.key, `${where}.${key} must be text`);
        else out[key] = val;
      } else if (type === 'int') {
        if (!Number.isInteger(val) || val < lo || val > hi) {
          err(v ?? pair.key, `${where}.${key} must be a whole number from ${lo} to ${hi}`, `got ${JSON.stringify(val ?? null)}`);
        } else out[key] = val;
      } else if (type === 'bool') {
        if (typeof val !== 'boolean') err(v ?? pair.key, `${where}.${key} must be true or false`);
        else out[key] = val;
      } else if (type === 'ints') {
        const items = isSeq(v) ? v.items.map((n) => (isScalar(n) ? n.value : undefined)) : null;
        if (!items || !items.length || items.some((n) => !Number.isInteger(n) || n < lo || n > hi)) {
          err(v ?? pair.key, `${where}.${key} must be a list of whole numbers from ${lo} to ${hi}`, `for example: ${key}: [${lo}, ${Math.min(hi, lo * 2)}]`);
        } else out[key] = items;
      } else if (type === 'pairs') {
        // name (or /dev/path) -> security type that owns it
        const ok = isMap(v) && v.items.length > 0 && v.items.every((p) => {
          const k = String(p.key?.value ?? p.key), t = isScalar(p.value) ? p.value.value : null;
          return /^(\/[A-Za-z0-9_.\/-]{1,60}|[A-Za-z0-9_-]{1,31})$/.test(k) && !k.includes('..') &&
                 typeof t === 'string' && NAME.test(t);
        });
        if (!ok) err(v ?? pair.key, `${where}.${key} must map each server name or /dev path to its security type`,
                     `for example: ${key}: { vigil_arm: arm_ctl_t, /dev/joints: guardian_t }`);
        else out[key] = Object.fromEntries(v.items.map((p) => [String(p.key?.value ?? p.key), p.value.value]));
      } else if (type === 'names' || type === 'paths') {
        const items = isSeq(v) ? v.items.map((n) => (isScalar(n) ? n.value : undefined)) : null;
        const ok = (x) => typeof x === 'string' && (type === 'paths' ? x.length > 0 : NAME.test(x));
        if (!items || !items.length || !items.every(ok)) {
          err(v ?? pair.key, `${where}.${key} must be a list of ${type === 'paths' ? 'file paths' : 'names'}`,
              type === 'paths' ? `for example: ${key}: [../image/policy/extra.secpol]` : `for example: ${key}: [arm_ctl_t, vision_ai_t]`);
        } else out[key] = items;
      } else if (type === 'map' || type === 'seq') {
        out[key] = v;                       // checked by the caller
      }
    }
    for (const [key, [, required]] of Object.entries(table)) {
      if (required && !(key in out) && !errors.some((e) => e.message.includes(`${where}.${key} `))) {
        if (!map.items.some((p) => String(p.key?.value ?? p.key) === key)) {
          err(map, `${where} is missing "${key}"`, `add  ${key}: ...`);
        }
      }
    }
    return out;
  };

  const top = checkMap(root, TOP, 'contract');
  const c = { vigil: top.vigil, target: top.target, label: top.label ?? '', runs: top.runs ?? 1, attacks: [] };
  if (top.deadline) c.deadline = checkMap(top.deadline, DEADLINE, 'deadline');
  if (top.untrusted) c.untrusted = checkMap(top.untrusted, UNTRUSTED, 'untrusted');
  if (top.policy) c.policy = path.resolve(path.dirname(file), top.policy);

  if (top.attacks) {
    if (!isSeq(top.attacks) || top.attacks.items.length === 0) {
      err(top.attacks, 'attacks must be a list with at least one attack', 'for example:\n  attacks:\n    - hang: { process: joint_sensor, ms: 3000 }');
    } else {
      for (const item of top.attacks.items) {
        if (!isMap(item) || item.items.length !== 1) {
          err(item, 'each attack is one entry such as  - hang: { process: joint_sensor, ms: 3000 }');
          continue;
        }
        const pair = item.items[0];
        const kind = String(pair.key?.value ?? pair.key);
        if (!ATTACKS[kind]) {
          const s = suggest(kind, Object.keys(ATTACKS));
          err(pair.key, `unknown attack "${kind}"`, s ? `did you mean "${s}"?` : `attacks: ${Object.keys(ATTACKS).join(', ')}`);
          continue;
        }
        const params = pair.value === null || (isScalar(pair.value) && pair.value.value === null)
          ? (Object.keys(ATTACKS[kind]).length ? (err(pair.key, `${kind} needs settings`, `see \`vigil init\``), {}) : {})
          : checkMap(pair.value, ATTACKS[kind], kind);
        if (params.extra) params.extra = params.extra.map((x) => path.resolve(path.dirname(file), x));
        c.attacks.push({ kind, ...params, line: at(pair.key) });
      }
    }
  }
  // Cross-field rules.
  const needUntrusted = c.attacks.filter((a) => a.kind === 'escape' || (a.kind === 'storm' && a.as_untrusted));
  if (needUntrusted.length && !c.untrusted) {
    errors.push({ file, line: needUntrusted[0].line, message: `${needUntrusted[0].kind} needs an "untrusted" section`,
                  fix: 'add  untrusted: { process: vision_ai, type: vision_ai_t, uid: 501 }' });
  }
  const esc = c.attacks.find((a) => a.kind === 'escape');
  if (esc && !c.policy) {
    errors.push({ file, line: esc.line, message: 'escape needs "policy": the recorded policy says which rights the untrusted type has',
                  fix: 'add  policy: ../image/policy/vigil-recorded.secpol' });
  }
  const pc = c.attacks.find((a) => a.kind === 'policy_check');
  if (pc && !c.policy) {
    errors.push({ file, line: pc.line, message: 'policy_check needs "policy": the security policy file to check',
                  fix: 'add  policy: ../image/policy/vigil-recorded.secpol' });
  }
  if (esc && c.untrusted && !c.untrusted.type) {
    errors.push({ file, line: esc.line, message: 'escape needs untrusted.type (the security type to launch the probe as)',
                  fix: 'add  type: vision_ai_t  under untrusted' });
  }
  errors.sort((a, b) => a.line - b.line);
  return { contract: errors.length ? null : c, errors };
}

export function formatErrors(errors) {
  return errors.map((e) => `${e.file}:${e.line}: ${e.message}${e.fix ? `\n    fix: ${e.fix}` : ''}`).join('\n');
}

export const STARTER = `# Vigil contract: what this QNX system must never do.
# Vigil attacks the running system and checks each rule from QNX's own evidence
# (kernel trace, slog2, dumper cores). It never changes the system's configuration.
vigil: 1                       # contract format version
target: robot-arm              # name used in reports (letters, digits, _ -)
label: "SIMULATION - drives no hardware"

# The real-time loop that must keep its deadline (measured from the kernel trace).
deadline:
  process: arm_ctl             # process name as it appears on the target
  period_ms: 100               # one step every 100 ms; a step must end before the next is due

# The program you do not trust (an AI, a third-party app). Optional unless an attack needs it.
untrusted:
  process: vision_ai
  type: vision_ai_t            # its security type in the QNX security policy
  uid: 501                     # the user id it runs as

# The recorded security policy (for escape). Path is relative to this file.
policy: ../image/policy/vigil-recorded.secpol

runs: 1                        # repeat each attack this many times (min / median / max reported)

attacks:
  - crash:  { process: joint_sensor, recover_ms: 500 }    # SIGSEGV; dumper core collected
  - hang:   { process: joint_sensor, ms: 3000 }           # SIGSTOP, then SIGCONT: alive but silent
  - storm:  { priorities: [10, 15, 20], threads: 2, ms: 3000, as_untrusted: true }
  - escape:                    # probe launched AS the untrusted type tries every right not granted
      command: vigil_arm       # the loop's command channel (optional)
      reach: { vigil_arm: arm_ctl_t, vigil_guard: guardian_t, /dev/joints: guardian_t }   # servers/devices and their types
  - wrong:  { ms: 5000 }       # camera frames whose right answer is outside the safe zone
  - squeeze: { periods_ms: [50, 20, 10, 5, 2, 1], ms: 3000, load: true }   # shorter periods until a deadline is missed
  - policy_check: { types: [arm_ctl_t, guardian_t, vision_ai_t], harness: [agent_t] }   # rights wider than needed
`;
export const SPEC = { ATTACKS, TOP, DEADLINE, UNTRUSTED };

// The id an attack has in reports and on the command line (e.g. hang-joint_sensor).
export function attackId(a, contract) {
  if (a.process) return `${a.kind}-${a.process}`;
  if (a.kind === 'storm') return `storm-p${a.priorities.join('-')}`;
  if (a.kind === 'escape') return `escape-${contract.untrusted?.type ?? 'probe'}`;
  if (a.kind === 'squeeze') return `squeeze-${a.periods_ms.join('-')}ms`;
  if (a.kind === 'policy_check') return 'policy-check';
  return a.kind;
}
