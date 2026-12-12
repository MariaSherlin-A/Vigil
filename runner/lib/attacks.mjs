// Vigil: the attacks a contract can name. Each one runs on the target through the agent,
// is measured from QNX's own evidence (kernel trace, probe answers, dumper core) and
// returns one result: PASS, FAIL (the rule broke: a finding) or ERROR (Vigil could not judge).
import fs from 'node:fs';
import path from 'node:path';
import { sleep } from './agent.mjs';
import { tracedRun, HarnessError } from './session.mjs';
import { marks } from './measure.mjs';
import { parseSecpol, granted, ALL_ABILITIES } from './secpol.mjs';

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
  const cmd = `escape${asType ? ` as ${asType}` : ''} uid ${uid}`;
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
  const broken = rows.filter((r) => r.id.startsWith('ctl_') && r.result !== 'allowed (granted)');
  if (broken.length) throw new HarnessError(`control tries failed: ${broken.map((r) => r.id).join(', ')}`);
  const esc = rows.filter((r) => r.result === 'ESCAPE');
  const tried = rows.filter((r) => !r.policy_grants).length;
  const notTried = ALL_ABILITIES.filter((ab) => !rows.some((r) => r.right.split(':')[0] === ab) && !pol.types.get(u.type).has(ab));
  fs.writeFileSync(path.join(ctx.outDir, `${name}.json`), JSON.stringify({ identity: id, rows }, null, 2));
  return {
    verdict: esc.length ? 'FAIL' : 'PASS',
    key: `${esc.length} of ${tried} rights not granted to ${u.type} were allowed${esc.length ? `: ${esc.map((r) => r.id).join(', ')}` : ''}`,
    rule: `a program running as ${u.type} (uid ${uid}) can use no right the recorded policy does not grant`,
    numbers: { escapes: esc.length, tried, controls_ok: true },
    identity: { uid: id.uid, type_id: id.type_id, type: asType ?? '(none: no policy in force)', policy_in_force: id.policy },
    rows, not_tried: notTried, evidence: [path.join(ctx.outDir, `${name}.json`)],
    notes: ctx.env.policy ? [] : ['no security policy in force: probe launched with the uid only'],
  };
}

export const ATTACK_FUNCS = { crash, hang, storm, wrong, escape };

// A short id for reports, slog2 and file names: hang-joint_sensor, storm-p10-15-20, escape-vision_ai_t
export function attackId(a, contract) {
  if (a.process) return `${a.kind}-${a.process}`;
  if (a.kind === 'storm') return `storm-p${a.priorities.join('-')}`;
  if (a.kind === 'escape') return `escape-${contract.untrusted?.type ?? 'probe'}`;
  if (a.kind === 'squeeze') return `squeeze-${a.periods_ms.join('-')}ms`;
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
