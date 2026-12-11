// Ship-readiness report: one printable page built from the same captures as the rest of the site.
import { Nav, Footer } from '@/components/Chrome';
import PrintButton from '@/components/PrintButton';
import { TimingChart, RecoveryBars, LockTable } from '@/components/charts';
import { loadEvidence } from '@/lib/evidence';
import { seriesOf } from '@/lib/series';
import { ms } from '@/lib/types';

export const dynamic = 'force-static';
export const metadata = { title: 'Safety evidence report · Vigil' };

export default function Report() {
  const { ev, s } = loadEvidence();
  const run1 = ev.timing.find((t) => t.name === 'timing-run1')!;
  const sec = ev.timing.find((t) => t.name === 'timing-secure');
  const recSecure = ev.recovery.find((r) => r.name === 'recovery-secure') ?? ev.recovery[0];
  const pass = { timing: s.zeroRuns >= 3, rec: Number(s.recMaxMs) < s.periodMs && s.recArmMisses === 0, lock: s.denied === 3 };
  const passed = Object.values(pass).filter(Boolean).length;
  const runs = ev.timing.length + ev.recovery.length + ev.lock.length + 1;

  return <>
    <Nav current="/report" />
    <main id="main" className="page">
      <div className="toolbar"><span className="k muted">Ship-readiness report · print or save as PDF</span><PrintButton /></div>
      <article className="sheet">
        <section className="cover"><div><span className="k muted">Vigil · Safety evidence report</span>
          <h1>A robot arm&apos;s safety loop, attacked three ways by its own AI.</h1>
          <p className="muted">Vigil runs the arm&apos;s {s.periodMs} ms loop beside an untrusted, simulated AI process on QNX 8.0, attacks it, and records what really happened. Every figure below comes from a raw capture in docs/evidence.</p></div>
          <div className="stamp"><div><b>{passed}/3</b><span>CHECKS PASS</span></div></div></section>
        <section className="meta">
          <div><span className="k muted">System</span><b>3-joint arm (simulated)</b></div><div><span className="k muted">Platform</span><b>QNX 8.0 · QEMU</b></div>
          <div><span className="k muted">Captured</span><b>{s.captured}</b></div><div><span className="k muted">Recordings</span><b>{runs} runs</b></div></section>

        <section><div className="two"><div><span className="k muted">Check 01 · AI overload</span>
            <h2>The AI hogs the processor. The arm keeps time.</h2>
            <p><b>Claim:</b> with the arm above the AI in priority, every {s.periodMs} ms arm step finishes on time.</p>
            <p><b>Method:</b> the simulated AI burns both CPUs; first above the arm, then the arm is raised to priority 24 (one QNX call). Four identical runs.</p>
            <p><b>Result:</b> {s.invMisses} of {s.invCycles} steps missed with the AI above the arm; after the fix {s.fixedRuns.join(' · ')} missed (runs 0 to 3), worst lateness {s.fixMaxMs} ms.{sec && <> With the recorded policy enforced: {sec.phases.find((p) => p.phase === 'fixed')?.misses} missed after the fix.</>}</p>
            <span className="res">{pass.timing ? 'PASS' : 'NOT YET'} · 0 MISSED IN {s.zeroRuns} OF {s.fixedRuns.length} RUNS</span></div>
          <div><TimingChart series={seriesOf(run1.phases)} periodUs={ev.period_us} height={230} />
            <p className="small">Fig. 1 · lateness of every arm step, run 1, log scale</p></div></div></section>

        <section><div className="two"><div><span className="k muted">Check 02 · Sensor crash</span>
            <h2>The joint sensor dies. It&apos;s back before the next step.</h2>
            <p><b>Claim:</b> when the sensor driver crashes, it is serving again before the arm&apos;s next step, and the arm misses nothing.</p>
            <p><b>Method:</b> SIGKILL joint_sensor three times; guardian (its parent) restarts it and times death to first good read. Policy enforced.</p>
            <p><b>Result:</b> restarts in {recSecure.restarts.map((r) => ms(r.recovery_us)).join(', ')} ms; the arm missed {recSecure.arm_misses_total} steps.</p>
            <span className="res">{pass.rec ? 'PASS' : 'NOT YET'} · {recSecure.restarts.length} OF {recSecure.restarts.length} CRASHES</span></div>
          <div><RecoveryBars us={recSecure.restarts.map((r) => r.recovery_us)} scaleUs={ev.period_us} />
            <p className="small">Fig. 2 · death-to-restart time, against one {s.periodMs} ms arm step</p></div></div></section>

        <section><div className="two"><div><span className="k muted">Check 03 · Rogue AI</span>
            <h2>The AI tries to take over. QNX says no.</h2>
            <p><b>Claim:</b> the AI process cannot stop, slow down or outrank the arm.</p>
            <p><b>Method:</b> vision_ai runs as uid 501 under a least-privilege policy recorded by secpolgenerate; it then tries three forbidden actions, before and after a runtime ability lock.</p>
            <p><b>Result:</b> {s.deniedByPolicyAlone} of 3 blocked by the policy alone; {s.denied} of 3 blocked with the lock on.</p>
            <span className="res">{pass.lock ? 'PASS' : 'NOT YET'} · {s.denied} OF 3 BLOCKED</span></div>
          <div><LockTable cols={ev.lock.map((l) => ({ title: l.name.endsWith('secure') ? 'Recorded policy' : 'No policy', probes: l.probes }))} />
            <p className="small">Fig. 3 · what vision_ai tried, and QNX&apos;s answer</p></div></div></section>

        <section><span className="k muted">Method and limits</span>
          <ul style={{ margin: '12px 0 0 18px', color: 'var(--muted)', fontSize: 14, lineHeight: 1.7 }}>
            <li>SIMULATION. The arm, its sensor and its AI are simulated and drive no hardware. No AI model runs: the AI is a CPU-heavy stand-in.</li>
            <li>QNX 8.0 runs in QEMU (software emulation, 2 CPUs) on one Windows laptop. The host adds stalls of tens of milliseconds, so the arm step is {s.periodMs} ms, not a faster real-world rate.</li>
            <li>These are the app&apos;s own deadlines, not a QNX benchmark, and no comparison with any other OS.</li>
            <li>Pass rules: timing passes with 0 misses in at least 3 of 4 runs; recovery passes when every restart beats one step and the arm misses nothing; rogue AI passes with 3 of 3 blocked.</li>
            <li>Raw captures: docs/evidence/*.jsonl, written by bridge/bridge.js exactly as the agent sent them.</li></ul></section>
      </article>
    </main>
    <Footer />
  </>;
}
