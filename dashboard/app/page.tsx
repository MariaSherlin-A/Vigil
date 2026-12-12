// Home: what Vigil is, and its real result. Every figure is read at build time from the reports
// that `vigil run` wrote (public/reports, copied from docs/evidence by tools/site-data.mjs).
import Link from 'next/link';
import { preload } from 'react-dom';
import { Nav, Footer } from '@/components/Chrome';
import Video from '@/components/Video';
import Src from '@/components/Src';
import FeaturedTimeline from '@/components/FeaturedTimeline';
import { loadReports, readContract } from '@/lib/data';
import { ATTACK, asset, attackName, shortResult, type Report } from '@/lib/report';

export const dynamic = 'force-static';

const QNX = [
  { what: 'Kernel tracing', api: 'tracelogger, TraceEvent()', file: 'target/agent_atk.c', proves: 'Deadlines are measured from QNX\'s own kernel trace (.kev), with no change to the program under test.' },
  { what: 'Security policy types', api: 'secpol_posix_spawnattr_settypeid()', file: 'target/agent_atk.c, target/vg_probe.c', proves: 'The escape probe runs as the untrusted program\'s own type, so it has exactly its rights.' },
  { what: 'Resource manager', api: 'resmgr_attach(), iofunc', file: 'target/agent_rm.c', proves: 'Vigil\'s agent is /dev/vigil: echo "hang joint_sensor 3000" > /dev/vigil works from the QNX shell.' },
  { what: 'Native message passing', api: 'name_attach(), MsgSend(), MsgReceive()', file: 'target/agent_sys.c, target/arm_ctl.c', proves: 'The agent commands the loop and its supervisor over QNX channels.' },
  { what: 'Time limits on blocking calls', api: 'TimerTimeout()', file: 'target/arm_ctl.c, target/brake_ctl.c', proves: 'The fix for the hang and crash findings: the loop never waits on a driver past its budget.' },
  { what: 'Priority scheduling', api: 'pthread_setschedparam(), SCHED_FIFO', file: 'target/arm_ctl.c, target/vg_storm.c', proves: 'The storm attack and its fix: the loop above the AI\'s priority.' },
  { what: 'Process restart, core files', api: 'posix_spawn(), dumper', file: 'target/guardian.c, target/brake_sup.c', proves: 'A crashed driver is restarted; dumper writes the core Vigil keeps as evidence.' },
  { what: 'Policy recording', api: 'secpolgenerate, mkqnximage --policy', file: 'tools/record-target.sh, image.ps1, image/policy/', proves: 'Each program\'s policy is recorded from its real behaviour, then enforced.' },
];

function Pair({ before, after, bDir, aDir }: { before: Report; after: Report; bDir: string; aDir: string }) {
  return <table className="pair">
    <thead><tr><th>Attack</th><th>Before</th><th>After</th></tr></thead>
    <tbody>{after.results.map((a, i) => {
      const b = before.results.find((x) => x.id === a.id);
      const bi = before.results.indexOf(b!);
      return <tr key={a.id}><td>{attackName(a.attack)}</td>
        <td className={b?.verdict === 'PASS' ? 'good' : 'bad'}>{b ? <Src s={`${bDir}/report.json · results[${bi}].key`}>{shortResult(b)}</Src> : 'n/a'}</td>
        <td className={a.verdict === 'PASS' ? 'good' : 'bad'}><Src s={`${aDir}/report.json · results[${i}].key`}>{shortResult(a)}</Src></td></tr>;
    })}</tbody></table>;
}

export default function Home() {
  preload(asset('/media/hero-cobot.jpg'), { as: 'image', fetchPriority: 'high' });   // the first screen's largest image
  const { index, reports } = loadReports();
  const e = Object.fromEntries(index.map((x) => [x.id, x]));
  const ab = reports['arm-before'], aa = reports['arm-after'];
  const bb = reports['brake-before'], ba = reports['brake-after'], qs = reports['qnx-services'];
  const contract = readContract(aa.contract.file).split('\n');
  const excerpt = contract.slice(contract.findIndex((l) => l.startsWith('deadline:')), contract.findIndex((l) => l.startsWith('  - wrong:')) + 1)
    .filter((l) => !l.startsWith('policy:') && !l.startsWith('runs:')).join('\n').replace(/\n{3,}/g, '\n\n');
  const kinds = [...new Set(index.flatMap((x) => reports[x.id].results.map((r) => r.attack)))];
  const steps = index.reduce((s, x) => s + reports[x.id].results.reduce((a, r) => a + (r.runs[0]?.phases ?? []).reduce((p, q) => p + q.cycles, 0), 0), 0);
  const findingsFixed = ab.summary.failed + bb.summary.failed;
  const hang = ab.results.find((r) => r.attack === 'hang')!;
  const hangA = aa.results.find((r) => r.attack === 'hang')!;

  return <>
    <Nav current="/" over />
    <main id="main">
      <section className="hero">
        <Video wide src={asset('/media/hero-cobot.mp4')} poster={asset('/media/hero-cobot.jpg')} />
        <span className="footage">ILLUSTRATIVE FOOTAGE · NOT VIGIL&apos;S SYSTEM</span>
        <div className="copy"><span className="eyebrow"><b />FAULT-INJECTION TESTING FOR QNX 8.0</span>
          <h1>Find where your robot breaks, before it does.</h1>
          <p>Write down what your QNX system must never do. Vigil attacks it until it finds where that breaks, with evidence in QNX&apos;s own formats.</p>
          <div className="acts"><Link className="cta" href="/run/">Run it on your system</Link><Link className="btn4" href="/reports/?r=arm-before">Open a report</Link></div></div>
        <Link className="verdict" href="/reports/?r=arm-after&vs=arm-before">
          <span className="k" style={{ color: 'var(--muted)' }}>Real result · simulated robot arm</span>
          <div className="ba">
            <div><span className="k muted">Before fixes</span><b className="bad"><Src s={`${e['arm-before'].dir}/report.json · summary.failed`}>{ab.summary.failed}</Src></b><span>findings · exit {ab.summary.exit_code}</span></div>
            <i aria-hidden="true">→</i>
            <div><span className="k muted">After fixes</span><b className="good"><Src s={`${e['arm-after'].dir}/report.json · summary.failed`}>{aa.summary.failed}</Src></b><span>findings · exit {aa.summary.exit_code}</span></div>
          </div>
          <div className="row">Sensor frozen<b><span className="bad">{shortResult(hang)}</span> → {shortResult(hangA)}</b></div>
          <div className="row">AI&apos;s type escapes<b><span className="bad">{shortResult(ab.results.find((r) => r.attack === 'escape')!).split(' ')[0]}</span> → {shortResult(aa.results.find((r) => r.attack === 'escape')!).split(' ')[0]}</b></div>
          <span className="more">Open both reports →</span></Link>
      </section>

      <section className="strip"><p>Built on QNX&apos;s own instruments</p>
        <ul className="tiles"><li>Kernel tracing</li><li>Security policies</li><li>Resource managers</li><li>Message passing</li><li>Priority scheduling</li></ul></section>

      <section className="sec"><h2>AI now runs next to safety code.<br />Test what happens when it goes wrong.</h2>
        <p className="lede">Robots, cars and medical devices put neural networks beside the loop that must never be late. Vigil freezes, crashes,
          floods and impersonates the parts around that loop, and records exactly what the loop did.</p></section>

      <section className="how" aria-label="How Vigil works">
        <article><span className="n">1</span><h3>Write the contract</h3><p>What must never happen: the loop&apos;s deadline, the program you do not trust, the attacks to run.</p>
          <pre className="code" aria-label="Excerpt of contracts/arm.yaml"><code>{excerpt}</code></pre>
          <Link href="/contract/" className="more">The contract format →</Link></article>
        <article><span className="n">2</span><h3>Vigil attacks</h3><p>On the running QNX system, one attack at a time, each with a time limit and a cleanup step.</p>
          <ul className="atk">{kinds.map((k) => <li key={k}><b>{attackName(k)}</b><span>{ATTACK[k]?.does.split('. ')[0]}.</span></li>)}</ul></article>
        <article><span className="n">3</span><h3>You get evidence</h3><p>Judged from the kernel trace, not from what the program says about itself.</p>
          <ul className="out"><li><code>report.json</code><span>versioned schema, every number</span></li><li><code>junit.xml</code><span>findings as failed tests in CI</span></li>
            <li><code>*.kev</code><span>QNX kernel traces, open in QNX tools</span></li><li><code>*.core</code><span>dumper core of a crashed process</span></li>
            <li><code>slog2</code><span>VIGIL PASS / FINDING lines on the target</span></li><li><code>exit code</code><span>0 held, 1 finding, 2 harness error</span></li></ul></article>
      </section>

      <section className="sec"><h2>The sensor froze. The arm waited for it.</h2>
        <p className="lede">The kernel trace of the hang attack on the simulated robot arm, before and after the fix: a time limit on every sensor call
          (<code>TimerTimeout</code>) and a heartbeat watchdog that restarts the frozen driver.</p></section>
      <section className="featwrap">
        <FeaturedTimeline label="hang" file="hang-joint_sensor.timeline.json"
          runs={[{ id: 'arm-before', title: `Before: ${hang.key}`, dir: e['arm-before'].dir }, { id: 'arm-after', title: `After: ${hangA.key}`, dir: e['arm-after'].dir }]} />
      </section>

      <section className="sec"><h2>Two systems. One tool.</h2>
        <p className="lede">One Vigil, one contract per system: a robot arm, a vehicle brake loop, then the QNX services in the arm&apos;s own image.
          Both systems are simulated. The findings are real.</p></section>
      <section className="systems">
        <article className="sys"><span className="k muted">Robot arm · 100 ms loop · real CNN beside it</span><h3>{ab.summary.failed} findings, then 0.</h3>
          <Pair before={ab} after={aa} bDir={e['arm-before'].dir} aDir={e['arm-after'].dir} />
          <Link className="more" href="/reports/?r=arm-after&vs=arm-before">Compare the reports →</Link></article>
        <article className="sys"><span className="k muted">Brake loop · 10 ms loop · infotainment AI with no path to it</span><h3>{bb.summary.failed} findings, then 0.</h3>
          <Pair before={bb} after={ba} bDir={e['brake-before'].dir} aDir={e['brake-after'].dir} />
          <Link className="more" href="/reports/?r=brake-after&vs=brake-before">Compare the reports →</Link></article>
        <article className="sys"><span className="k muted">QNX services in the arm image</span><h3>{qs.summary.failed} image setup findings.</h3>
          <table className="pair"><thead><tr><th>Attack</th><th>Result</th></tr></thead><tbody>{qs.results.map((r, i) =>
            <tr key={r.id}><td className="mono">{r.id}</td><td className={r.verdict === 'PASS' ? 'good' : 'bad'}><Src s={`${e['qnx-services'].dir}/report.json · results[${i}].key`}>{r.key}</Src></td></tr>)}</tbody></table>
          <p className="small muted">This image starts slogger2 and random once, with nothing to restart them. The arm loop kept every deadline. A product image would supervise the services it depends on.</p>
          <Link className="more" href="/reports/?r=qnx-services">Open the report →</Link></article>
      </section>

      <section className="band" aria-label="What was measured">
        <div><b><Src s="public/reports/*/report.json · results[].runs[0].phases[].cycles, summed">{steps.toLocaleString('en-US')}</Src></b><span>loop deadlines judged from kernel traces across these {index.length} reports</span></div>
        <div><b><Src s={`${e['arm-before'].dir}, ${e['brake-before'].dir} · summary.failed`}>{findingsFixed}</Src></b><span>findings in the two systems, each fixed and re-run to PASS</span></div>
        <div><b><Src s="public/reports/*/report.json · results[].attack">{kinds.length}</Src></b><span>kinds of attack, all set in one contract file</span></div>
        <div><b><Src s={`${e['arm-after'].dir}/report.json · summary.exit_code`}>exit {aa.summary.exit_code}</Src></b><span>after the fixes: ready for a CI gate (JUnit)</span></div>
      </section>

      <section className="sec"><h2>Where QNX is used.</h2>
        <p className="lede">Vigil only works because QNX gives it these. Each row names the code that uses it.</p></section>
      <section className="qnx"><div className="tablewrap"><table>
        <thead><tr><th>QNX feature</th><th>API</th><th>File</th><th>What it proves</th></tr></thead>
        <tbody>{QNX.map((q) => <tr key={q.what}><td><b>{q.what}</b></td><td className="mono">{q.api}</td><td className="mono small">{q.file}</td><td>{q.proves}</td></tr>)}</tbody>
      </table></div></section>

      <section className="world" aria-label="Where this matters">
        <article className="wc big"><Video lazy src={asset('/media/factory-arm.mp4')} poster={asset('/media/factory-arm.jpg')} />
          <div className="t"><span className="k">Factories · illustrative</span><h3>An arm can&apos;t wait for its vision model.</h3></div></article>
        <article className="wc"><Video lazy src={asset('/media/car-welding.mp4')} poster={asset('/media/car-welding.jpg')} />
          <div className="t"><span className="k">Car plants · illustrative</span><h3>Weld, then stop. On time.</h3></div></article>
        <article className="wc"><Video lazy src={asset('/media/surgery-arm.mp4')} poster={asset('/media/surgery-arm.jpg')} />
          <div className="t"><span className="k">Hospitals · illustrative</span><h3>Precision with no second try.</h3></div></article>
      </section>

      <section className="endcta">
        <h2>Point it at your system.</h2>
        <p>One contract file, a QNX 8.0 image with Vigil&apos;s agent, and <code>vigil run</code>.</p>
        <div className="acts"><Link className="cta" href="/run/">Run it on your system</Link><Link className="btn2" href="/reports/">Open a report</Link></div>
      </section>
    </main>
    <Footer />
  </>;
}
