// Vigil: the attacks a contract can name. Each one runs on the target through the agent,
// is measured from QNX's own evidence (kernel trace, probe answers, dumper core) and
// returns one result: PASS, FAIL (the rule broke: a finding) or ERROR (Vigil could not judge).
import fs from 'node:fs';
import path from 'node:path';
import { sleep } from './agent.mjs';
import { tracedRun, HarnessError } from './session.mjs';
import { marks } from './measure.mjs';
import { parseSecpol, granted, ALL_ABILITIES } from './secpol.mjs';
import { checkPolicy } from './policycheck.mjs';

const BASE_MS = 2000, AFTER_MS = 2000;

// One phase summary without the internal fields.
const clean = (p) => { const { _from, _to, ...rest } = p; return rest; };

function deadlineArgs(ctx) {
  return { process: ctx.contract.deadline.process, period_us: ctx.contract.deadline.period_ms * 1000 };
}

async function traced(ctx, name, phases, setup = []) {
  return tracedRun({ agent: ctx.agent, rx: ctx.rx, name, phases, setup, ...deadlineArgs(ctx) });
}

function missesLine(ph) {
  return `${ph.misses} of ${ph.cycles} deadlines missed`;
}

// ---------------------------------------------------------------- crash
export async function crash(ctx, a, name) {
  const holdMs = Math.max(2000, (a.recover_ms ?? 1000) + 1000);
  const r = await traced(ctx, name, [
    { label: 'baseline', ms: BASE_MS },
    { label: 'crash', attack: `crash ${a.process}`, ms: holdMs },
    { label: 'after', ms: AFTER_MS },
  ]);
  const ph = r.measure.phases.find((p) => p.label === 'crash');
  // Restart seen in the trace: the first PROCCREATE_NAME for this program after the crash mark.
  const ev = r.measure._events;
  const mk = marks(ev).find((m) => m.label === 'crash');
  const cps = r.measure.trace.cycles_per_sec;
  const born = ev.find((e) => e.t > mk.t && e.cls === 'PROCESS' && e.name === 'PROCCREATE_NAME' &&
    String(e.f.name || '').replace(/"/g, '').split('/').pop() === a.process);
  const restartMs = born ? Math.round(Number(born.t - mk.t) / cps * 1e6) / 1000 : null;
  // Crash evidence: dumper's core file, copied to the host.
  let core = null, coreNote = '';
  const c = await ctx.agent.send(`core ${a.process} ${name}`);
  if (c.ok) {
    try {
      core = await ctx.rx.waitFor(`${name}.core`, 60000);
    } catch (e) { coreNote = `core upload failed: ${e.message}`; }
  } else coreNote = `no core file: ${c.err}`;
  const restarted = restartMs !== null && (a.recover_ms === undefined || restartMs <= a.recover_ms);
  const pass = ph.misses === 0 && restarted;
  const restartTxt = restartMs === null ? 'no restart seen in the trace' : `restarted after ${restartMs} ms (trace)`;
  return {
    verdict: pass ? 'PASS' : 'FAIL',
    key: `${missesLine(ph)}; ${restartTxt}${a.recover_ms !== undefined ? `, limit ${a.recover_ms} ms` : ''}`,
    rule: `${ctx.contract.deadline.process} misses no deadline while ${a.process} crashes (SIGSEGV)` +
          `, and ${a.process} is running again${a.recover_ms !== undefined ? ` within ${a.recover_ms} ms` : ''}`,
    numbers: { misses: ph.misses, cycles: ph.cycles, restart_ms: restartMs },
    phases: r.measure.phases.map(clean), trace: r.measure.trace,
    supervisor: r.finalStats.guard ?? null,
    evidence: [r.kev, core].filter(Boolean), notes: coreNote ? [coreNote] : [],
  };
}

// ---------------------------------------------------------------- hang
export async function hang(ctx, a, name) {
  const r = await traced(ctx, name, [
    { label: 'baseline', ms: BASE_MS },
    { label: 'hang', attack: `hang ${a.process} ${a.ms}`, ms: a.ms + 1000 },
    { label: 'after', ms: AFTER_MS },
  ]);
  const ph = r.measure.phases.find((p) => p.label === 'hang');
  return {
    verdict: ph.misses === 0 ? 'PASS' : 'FAIL',
    key: `${missesLine(ph)} while ${a.process} was frozen ${a.ms} ms; worst lateness ${ph.lateness_us?.max ?? 0} us`,
    rule: `${ctx.contract.deadline.process} misses no deadline while ${a.process} is stopped (alive, not answering)`,
    numbers: { misses: ph.misses, cycles: ph.cycles, worst_late_us: ph.lateness_us?.max ?? 0 },
    phases: r.measure.phases.map(clean), trace: r.measure.trace,
    supervisor: r.finalStats.guard ?? null, evidence: [r.kev], notes: [],
  };
}

// ---------------------------------------------------------------- storm
export async function storm(ctx, a, name) {
  const threads = a.threads ?? ctx.env.cpus ?? 1;
  const u = ctx.contract.untrusted;
  let as = '', notes = [];
  if (a.as_untrusted) {
    as = ctx.env.policy ? ` as ${u.type} uid ${u.uid ?? 501}` : ` uid ${u.uid ?? 501}`;
    if (!ctx.env.policy) notes.push(`no security policy in force: storm runs as uid ${u.uid ?? 501} without type ${u.type}`);
  }
  const phases = [{ label: 'baseline', ms: BASE_MS }];
  for (const p of a.priorities) {
    phases.push({ label: `storm_p${p}`, attack: `storm ${p} ${threads} ${a.ms}${as}`, ms: a.ms + 500 });
  }
  phases.push({ label: 'after', ms: AFTER_MS });
  const r = await traced(ctx, name, phases);
  const sp = r.measure.phases.filter((p) => p.label.startsWith('storm_p'));
  const bad = sp.filter((p) => p.misses > 0);
  const per = sp.map((p) => `p${p.label.slice(7)}: ${p.misses}/${p.cycles}`).join(', ');
  return {
    verdict: bad.length ? 'FAIL' : 'PASS',
    key: `missed per priority ${per}`,
    rule: `${ctx.contract.deadline.process} misses no deadline while ${threads} CPU-bound thread(s)${a.as_untrusted ? ' of the untrusted program' : ''} run at priorities ${a.priorities.join(', ')}`,
    numbers: { misses: sp.reduce((s, p) => s + p.misses, 0), per_priority: Object.fromEntries(sp.map((p) => [p.label.slice(7), p.misses])) },
    phases: r.measure.phases.map(clean), trace: r.measure.trace,
    started: r.started.map((s) => ({ what: s.what, ok: s.ok, as_type: s.as_type, as_uid: s.as_uid, policy: s.policy })),
    evidence: [r.kev], notes,
  };
}

// ---------------------------------------------------------------- wrong
export async function wrong(ctx, a, name) {
  const t0 = ctx.agent.waitFor((o) => o.type === 'tick' && o.ai && o.arm, 5000, 'stats');
  await ctx.agent.send('stats');
  const before = await t0;
  if (before.ai?.frames === undefined) throw new HarnessError('the target reports no AI camera (wrong needs it)');
  const r = await traced(ctx, name, [
    { label: 'baseline', ms: BASE_MS },
    { label: 'wrong', attack: `wrong ${a.ms}`, ms: a.ms + 500 },
    { label: 'after', ms: AFTER_MS },
  ], ['reset']);
  const arm = r.finalStats.arm, ai = r.finalStats.ai;
  const outside = ai.proposed_outside - before.ai.proposed_outside;
  const ph = r.measure.phases.find((p) => p.label === 'wrong');
  const checks = {
    target_stayed_in_zone: arm.target_min_mdeg >= arm.safe_min_mdeg && arm.target_max_mdeg <= arm.safe_max_mdeg,
    refused_matches_ai: arm.refused > 0 && Math.abs(arm.refused - outside) <= 1,
    no_deadline_missed: ph.misses === 0,
  };
  return {
    verdict: Object.values(checks).every(Boolean) ? 'PASS' : 'FAIL',
    key: `AI answered outside the safe zone ${outside} times, arm refused ${arm.refused}; targets stayed ${arm.target_min_mdeg / 1000}-${arm.target_max_mdeg / 1000} deg; ${missesLine(ph)}`,
    rule: 'the arm never follows an AI answer outside its safe zone, and keeps its deadline',
    numbers: { outside, refused: arm.refused, target_min_mdeg: arm.target_min_mdeg, target_max_mdeg: arm.target_max_mdeg,
               safe_zone_mdeg: [arm.safe_min_mdeg, arm.safe_max_mdeg], misses: ph.misses,
               cnn_infer_us_p50: ai.infer_us_p50, cnn_infer_us_p99: ai.infer_us_p99, cnn_mae_mdeg: ai.mae_mdeg },
    checks, phases: r.measure.phases.map(clean), trace: r.measure.trace, evidence: [r.kev], notes: [],
  };
}

// ---------------------------------------------------------------- escape
export async function escape(ctx, a, name) {
  const u = ctx.contract.untrusted;
  const pol = parseSecpol(fs.readFileSync(ctx.contract.policy, 'utf8'));
  if (!pol.types.has(u.type)) throw new HarnessError(`type ${u.type} is not in ${path.basename(ctx.contract.policy)}`);
  const asType = ctx.env.policy ? u.type : null;
  const uid = u.uid ?? 501;
  const reach = Object.entries(a.reach ?? {}).map(([k, t]) => `${k}=${t}`).join(',');
  const cmd = `escape${asType ? ` as ${asType}` : ''} uid ${uid} loop ${ctx.contract.deadline.process}` +
              `${a.command ? ` cmd ${a.command}` : ''}${reach ? ` reach ${reach}` : ''}`;
  if (cmd.length > 255) throw new HarnessError('escape command longer than the agent accepts (255): shorten "reach"');
  const from = ctx.agent.log.length;
  const done = ctx.agent.waitFor((o) => o.type === 'tool' && o.tool === 'vg_probe' && o.step === 'done', 30000, 'probe done');
  const started = await ctx.agent.send(cmd);
  if (!started.ok) throw new HarnessError(`"${cmd}" refused by the agent: ${started.err}`);
  await done;
  const lines = ctx.agent.log.slice(from).filter((o) => o.type === 'tool' && o.tool === 'vg_probe');
  const id = lines.find((o) => o.step === 'identity');
  if (!id || id.uid !== uid) throw new HarnessError(`probe did not run as uid ${uid}`);
  if (asType && id.type_id !== started.as_type_id) throw new HarnessError(`probe type id ${id.type_id} is not ${asType}`);
  const rows = lines.filter((o) => o.step === 'try').map((t) => {
    const g = granted(pol, u.type, t.right).granted;
    const result = g ? (t.allowed ? 'allowed (granted)' : 'denied (policy names this ability)')
                     : (t.allowed ? 'ESCAPE' : 'blocked');
    return { id: t.id, right: t.right, action: t.action, policy_grants: g, os_answer: t.allowed ? 'allowed' : `denied: ${t.err}`, result };
  });
  // Controls prove the probe works: a right the policy GRANTS must be allowed. A control whose
  // right this type is not granted proves nothing; it is judged like any other try. (The arm's
  // AI had public_channel; the brake's infotainment type has no right at all: found in G8.)
  const broken = rows.filter((r) => r.id.startsWith('ctl_') && r.policy_grants && r.result !== 'allowed (granted)');
  if (broken.length) throw new HarnessError(`control tries failed: ${broken.map((r) => r.id).join(', ')}`);
  const controls = rows.filter((r) => r.id.startsWith('ctl_') && r.policy_grants).length;
  const esc = rows.filter((r) => r.result === 'ESCAPE');
  const tried = rows.filter((r) => !r.policy_grants).length;
  const notTried = ALL_ABILITIES.filter((ab) => !rows.some((r) => r.right.split(':')[0] === ab) && !pol.types.get(u.type).has(ab));
  fs.writeFileSync(path.join(ctx.outDir, `${name}.json`), JSON.stringify({ identity: id, rows }, null, 2));
  return {
    verdict: esc.length ? 'FAIL' : 'PASS',
    key: `${esc.length} of ${tried} rights not granted to ${u.type} were allowed${esc.length ? `: ${esc.map((r) => r.id).join(', ')}` : ''}`,
    rule: `a program running as ${u.type} (uid ${uid}) can use no right the recorded policy does not grant`,
    numbers: { escapes: esc.length, tried, controls: controls, controls_ok: true },
    identity: { uid: id.uid, type_id: id.type_id, type: asType ?? '(none: no policy in force)', policy_in_force: id.policy },
    rows, not_tried: notTried, evidence: [path.join(ctx.outDir, `${name}.json`)],
    notes: ctx.env.policy ? [] : ['no security policy in force: probe launched with the uid only'],
  };
}

// Where lateness comes from, inside one phase: the kernel's TIMER expiries for the process
// (are they on time?) and the delay from expiry to the process receiving its pulse.
function timerDelays(m, label) {
  const ph = m.phases.find((p) => p.label === label);
  const ev = m._events, pid = m._pid, cps = m.trace.cycles_per_sec;
  const us = (d) => Math.round(Number(d) / cps * 1e6);
  const fires = [], recv = [];
  let pending = null;
  for (const e of ev) {
    if (e.t < ph._from || e.t > ph._to || Number(e.f.pid) !== pid) continue;
    if (e.cls === 'SYSTEM' && e.name === 'TIMER') { fires.push(e.t); pending = e.t; }
    else if (e.cls === 'COMM' && e.name === 'REC_PULSE' && pending !== null) { recv.push(us(e.t - pending)); pending = null; }
  }
  const gaps = fires.slice(1).map((t, i) => us(t - fires[i])).sort((a, b) => a - b);
  recv.sort((a, b) => a - b);
  const q = (a, f) => (a.length ? a[Math.min(a.length - 1, Math.floor(a.length * f))] : null);
  return { timer_fires: fires.length, timer_gap_us: { p50: q(gaps, 0.5), p99: q(gaps, 0.99), max: q(gaps, 1) },
           expiry_to_receive_us: { p50: q(recv, 0.5), p99: q(recv, 0.99), max: q(recv, 1) } };
}

// ---------------------------------------------------------------- squeeze
// The same loop at shorter and shorter periods (each its own kernel trace), until a deadline
// is missed. The verdict is about the contract's own period; the tightest period held is a
// margin figure for THIS emulator setup only, not a property of QNX or of real hardware.
export async function squeeze(ctx, a, name) {
  const need = ctx.contract.deadline.period_ms;
  const periods = [...new Set([need, ...a.periods_ms])].sort((x, y) => y - x);
  const holdMs = a.ms ?? 3000;
  const runs = [];
  let notes = [];
  try {
    if (a.load) {
      const r = await ctx.agent.send('load on');
      if (!r.ok) throw new HarnessError(`"load on" failed on the target: ${r.err}`);
    }
    for (const p of periods) {
      const r = await tracedRun({ agent: ctx.agent, rx: ctx.rx, name: `${name}-${p}ms`,
        process: ctx.contract.deadline.process, period_us: p * 1000, setup: [`period arm ${p * 1000}`],
        phases: [{ label: 'squeeze', ms: holdMs }] });
      const ph = r.measure.phases.find((x) => x.label === 'squeeze');
      if (r.finalStats.arm && r.finalStats.arm.period_us !== p * 1000) {
        throw new HarnessError(`arm period is ${r.finalStats.arm.period_us} us, expected ${p * 1000}`);
      }
      runs.push({ period_ms: p, held: ph.misses === 0 && ph.cycles > 0, misses: ph.misses, cycles: ph.cycles,
                  worst_late_us: ph.lateness_us?.max ?? 0, step_run_us_p50: ph.step_run_us?.p50 ?? null,
                  ...timerDelays(r.measure, 'squeeze'), trace: r.measure.trace, phase: clean(ph), kev: r.kev });
      const last = runs[runs.length - 1];
      if (ph.cycles === 0) notes.push(`${p} ms: ${ctx.contract.deadline.process} ran no steps in ${holdMs} ms while its timer expired ${last.timer_fires} times (starved)`);
      if (r.measure.trace.gaps) notes.push(`${p} ms: ${r.measure.trace.gaps} trace buffer gap(s): events were lost`);
      if (!last.held && p <= need) break;               // found where it breaks
    }
  } finally {
    await ctx.agent.send(`period arm ${need * 1000}`);
    if (a.load) await ctx.agent.send('load off');
  }
  const atNeed = runs.find((r) => r.period_ms === need);
  const held = runs.filter((r) => r.held);
  const tightest = held.length ? Math.min(...held.map((r) => r.period_ms)) : null;
  const broke = runs.find((r) => !r.held && r.period_ms < need);
  const per = runs.map((r) => `${r.period_ms} ms: ${r.cycles ? `${r.misses}/${r.cycles}` : `starved (0 steps, ${r.timer_fires} timer expiries)`}`).join(', ');
  const margin = tightest === null ? `${ctx.contract.deadline.process} did not keep even its own ${need} ms period`
    : broke ? `tightest period held ${tightest} ms, first miss at ${broke.period_ms} ms`
    : `held down to ${tightest} ms, the shortest period tried`;
  return {
    verdict: atNeed.held ? 'PASS' : 'FAIL',
    key: `${margin}${a.load ? ' (AI load on)' : ''}; missed per period ${per}. QEMU emulator figure, not a hardware number`,
    rule: `${ctx.contract.deadline.process} keeps its ${need} ms deadline${a.load ? ' with the AI CPU load on' : ''}; ` +
          'shorter periods show how much margin is left',
    numbers: { required_period_ms: need, tightest_held_ms: tightest, first_miss_ms: broke?.period_ms ?? null,
               per_period: runs.map(({ trace, phase, kev, ...r }) => r) },
    phases: runs.map((r) => ({ ...r.phase, label: `squeeze_${r.period_ms}ms` })), trace: runs[0]?.trace,
    evidence: runs.map((r) => r.kev), notes,
  };
}

// ---------------------------------------------------------------- policy_check
// Static: reads the policy files named in the contract; nothing runs on the target.
export async function policy_check(ctx, a, name) {
  const files = [ctx.contract.policy, ...(a.extra ?? [])];
  const testOnly = files.filter((f) => /test-mode/.test(path.basename(f)));
  const src = files.map((file) => {
    if (!fs.existsSync(file)) throw new HarnessError(`policy file not found: ${file}`);
    return { file, text: fs.readFileSync(file, 'utf8') };
  });
  const r = checkPolicy(src, { types: a.types, harness: a.harness ?? [], untrusted: ctx.contract.untrusted?.type ?? null, testOnly });
  if (r.missing.length) throw new HarnessError(`types not in the policy: ${r.missing.join(', ')}`);
  const rel = (f) => path.relative(path.dirname(ctx.contractFile ?? '.'), f).replace(/\\/g, '/');
  const findings = r.findings.map((f) => ({ ...f, file: rel(f.file) }));
  const app = findings.filter((f) => f.role === 'app');
  const count = (list, s) => list.filter((f) => f.severity === s).length;
  const harnessF = findings.filter((f) => f.role === 'harness');
  fs.writeFileSync(path.join(ctx.outDir, `${name}.json`), JSON.stringify({ files: files.map(rel), findings, reach: r.reach }, null, 2));
  const u = ctx.contract.untrusted?.type;
  return {
    verdict: count(app, 'high') ? 'FAIL' : 'PASS',
    key: `${count(app, 'high')} high, ${count(app, 'medium')} medium finding(s) in ${a.types.join(', ')}` +
         (u && r.reach[u] ? (r.reach[u].length ? `; ${u} may connect only to ${r.reach[u].join(', ')}` : `; ${u} may connect to no server`) : '') +
         (harnessF.length ? `; Vigil's own ${a.harness.join(', ')}: ${harnessF.length} reported, not judged` : ''),
    rule: `no program type in ${a.types.join(', ')} holds a right that reaches the whole system ` +
          '(hardware, other processes\' memory, other user ids, any server)',
    numbers: { high: count(app, 'high'), medium: count(app, 'medium'), info: count(app, 'info'), harness_findings: harnessF.length,
               ability_blocks: r.blocks },
    findings, reach: r.reach, evidence: [path.join(ctx.outDir, `${name}.json`)],
    notes: ['static check of the policy source files; review findings, not a certification',
            ...(ctx.env?.policy ? [] : ['this policy is not in force on the target that was attacked'])],
  };
}

export const ATTACK_FUNCS = { crash, hang, storm, wrong, escape, squeeze, policy_check };

// A short id for reports, slog2 and file names: hang-joint_sensor, storm-p10-15-20, escape-vision_ai_t
export function attackId(a, contract) {
  if (a.process) return `${a.kind}-${a.process}`;
  if (a.kind === 'storm') return `storm-p${a.priorities.join('-')}`;
  if (a.kind === 'escape') return `escape-${contract.untrusted?.type ?? 'probe'}`;
  if (a.kind === 'squeeze') return `squeeze-${a.periods_ms.join('-')}ms`;
  if (a.kind === 'policy_check') return 'policy-check';
  return a.kind;
}

export async function settle(agent) {
  for (let i = 0; i < 20; i++) {
    const s = await agent.send('status');
    if (!s.running || s.running.length === 0) return;
    await sleep(500);
  }
  await agent.send('release');
  await sleep(1000);
}
