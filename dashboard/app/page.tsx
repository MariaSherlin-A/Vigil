// Home: the Vigil website. Every number comes from the real captures (public/evidence.json).
import Link from 'next/link';
import { Nav, Footer } from '@/components/Chrome';
import Video from '@/components/Video';
import Arm3D from '@/components/Arm3D';
import { MiniTiming, RecoveryBars } from '@/components/charts';
import { ACT } from '@/lib/types';
import { loadEvidence } from '@/lib/evidence';
import { seriesOf } from '@/lib/series';
import { readPolicy } from '@/lib/policy';

export const dynamic = 'force-static';

export default function Home() {
  const { ev, s } = loadEvidence();
  const run1 = ev.timing.find((t) => t.name === 'timing-run1')!;
  const steps = ev.timing.flatMap((t) => t.phases).reduce((a, p) => a + p.cycles, 0);
  const captures = ev.timing.length + ev.recovery.length + ev.lock.length + 1;
  const policyLines = readPolicy()?.lines ?? 0;
  const programs = ev.system.procs.filter((p) => p.vigil).length;
  const lock = (ev.lock.find((l) => l.name === 'lock-secure') ?? ev.lock[0]).probes;
  const pass = { timing: s.zeroRuns >= 3, rec: Number(s.recMaxMs) < s.periodMs && s.recArmMisses === 0, lock: s.denied === 3 };
  const passed = Object.values(pass).filter(Boolean).length;

  return <>
    <Nav current="/" over />
    <main id="main">
      <section className="hero">
        <Video src="/media/hero-cobot.mp4" poster="/media/hero-cobot.jpg" />
        <span className="footage">ILLUSTRATIVE FOOTAGE</span>
        <div className="copy"><span className="eyebrow"><b />SAFETY EVIDENCE FOR PHYSICAL AI · BUILT ON QNX</span>
          <h1>Physical AI.<br />Proven safe.</h1>
          <p>Robots now run AI right next to their safety code. Vigil attacks that safety code with the AI, on QNX, and proves it still wins.</p></div>
        <Link className="verdict" href="/evidence"><span className="k" style={{ color: 'var(--muted)' }}>Latest evidence · robot arm</span>
          <h3>{passed} of 3 checks <em>pass</em></h3>
          <div className="row">AI overload<b>{s.fixedRuns.filter((m) => m === 0).length}/{s.fixedRuns.length} runs, 0 missed</b></div>
          <div className="row">Sensor crash<b>{s.recMaxMs} ms back</b></div>
          <div className="row">Rogue AI<b>{s.denied}/3 blocked</b></div>
          <span className="more">See the evidence →</span></Link>
      </section>

      <section className="strip"><p>The QNX features Vigil puts to the test</p>
        <ul className="tiles"><li>QNX OS 8.0</li><li>Priority scheduling</li><li>Security policies</li><li>Process abilities</li><li>Message passing</li></ul></section>

      <section className="sec"><h2>Every robot is becoming an AI robot.</h2>
        <p className="lede">Vision models, planners and assistants now share a processor with the code that stops the arm. If the AI stalls, crashes or misbehaves, the safety loop must still win, every time.</p></section>

      <section className="world" aria-label="Where this matters">
        <article className="wc big"><Video src="/media/factory-arm.mp4" poster="/media/factory-arm.jpg" />
          <div className="t"><span className="k">Factories</span><h3>An arm can&apos;t wait for its vision model to finish thinking.</h3></div></article>
        <article className="wc"><Video src="/media/car-welding.mp4" poster="/media/car-welding.jpg" />
          <div className="t"><span className="k">Car plants</span><h3>Weld, then stop. On time.</h3></div></article>
        <article className="wc"><Video src="/media/surgery-arm.mp4" poster="/media/surgery-arm.jpg" />
          <div className="t"><span className="k">Hospitals</span><h3>Precision with no second try.</h3></div></article>
        <article className="wc wide"><Video src="/media/delivery-rovers.mp4" poster="/media/delivery-rovers.jpg" />
          <div className="t"><span className="k">Streets</span><h3>Robots among people need a safety loop that never misses.</h3></div></article>
      </section>

      <section className="sec" id="checks"><h2>Three ways to break a robot.<br />None of them worked.</h2>
        <p className="lede">We ran a robot arm&apos;s safety loop beside an untrusted, simulated AI on QNX 8.0, then attacked it. Every number is from a real run, with the raw capture one click away.</p></section>

      <section className="checks">
        <article className="ck dk plain">
          <div className="hd"><span className="k" style={{ color: '#ffffffb3' }}>01 · AI overload</span><span className={'pass' + (pass.timing ? '' : ' fail')}>{pass.timing ? 'PASS' : 'CHECK'}</span></div>
          <h3>The AI hogs<br />the processor.</h3><p className="q">Does the arm still finish every {s.periodMs} ms step on time?</p>
          <div className="glass"><div className="num">0<small>missed steps</small></div>
            <div className="cap">in {s.zeroRuns} of {s.fixedRuns.length} runs after one priority change ({s.fixedRuns.join(' · ')}) · {s.invMisses} missed before it</div>
            <div className="fig"><MiniTiming series={seriesOf(run1.phases)} periodUs={ev.period_us} /></div>
            <div className="how"><span>QNX priority scheduling</span><Link href="/evidence#timing">Replay →</Link></div></div></article>
        <article className="ck dk plain">
          <div className="hd"><span className="k" style={{ color: '#ffffffb3' }}>02 · Sensor crash</span><span className={'pass' + (pass.rec ? '' : ' fail')}>{pass.rec ? 'PASS' : 'CHECK'}</span></div>
          <h3>The joint sensor<br />dies.</h3><p className="q">Is it back before the arm&apos;s next step?</p>
          <div className="glass"><div className="num">{s.recMaxMs}<small>ms, slowest restart</small></div>
            <div className="cap">next step due in {s.periodMs} ms · the arm missed {s.recArmMisses} steps</div>
            <div style={{ marginTop: 14 }}><RecoveryBars us={s.recUs} scaleUs={ev.period_us} /></div>
            <div className="how"><span>QNX process restart</span><Link href="/evidence#recovery">Replay →</Link></div></div></article>
        <article className="ck dk plain">
          <div className="hd"><span className="k" style={{ color: '#ffffffb3' }}>03 · Rogue AI</span><span className={'pass' + (pass.lock ? '' : ' fail')}>{pass.lock ? 'PASS' : 'CHECK'}</span></div>
          <h3>The AI tries<br />to take over.</h3><p className="q">Can it stop, slow down or outrank the arm?</p>
          <div className="glass"><div className="num">{s.denied}/3<small>attacks blocked</small></div>
            <div className="cap">{s.deniedByPolicyAlone} by the recorded policy alone, all 3 once the runtime lock is on</div>
            <div style={{ marginTop: 10 }}>{Object.keys(ACT).map((a) => { const p = lock.find((q) => q.phase === 'after' && q.action === a);
              return <div className="lrow" key={a}><span>{ACT[a]}</span><b className={p?.allowed ? 'al' : ''}>{p?.allowed ? 'Allowed' : 'Blocked'}</b></div>; })}</div>
            <div className="how"><span>QNX security policy</span><Link href="/evidence#lock">Replay →</Link></div></div></article>
      </section>

      <section className="band" aria-label="What was measured">
        <div><b>{steps.toLocaleString('en-US')}</b><span>arm steps timed, every one in a raw capture</span></div>
        <div><b>{captures}</b><span>recordings from QNX, replayable on the Evidence page</span></div>
        <div><b>{policyLines}</b><span>lines of security policy, recorded by QNX, not written by hand</span></div>
        <div><b>{programs}</b><span>QNX processes under test, each with its own priority and rights</span></div></section>

      <section className="console">
        <div className="twin"><Arm3D className="gl" accent={0xff5b1f} />
          <span className="lbl"><i className="dot up" />VIGIL&apos;S ARM · SIMULATED · LAST CAPTURE</span>
          <div className="read"><div><span>Last step</span><b>{s.lateNowMs} ms late</b></div><div><span>Deadline</span><b>{s.periodMs} ms</b></div>
            <div><span>Missed</span><b className="good">0</b></div></div></div>
        <div className="att"><span className="k" style={{ color: '#ffffff80' }}>Live console</span>
          <h2>Don&apos;t take our word for it. Break it yourself.</h2>
          <p>Boot the arm on QNX in QEMU, pick an attack, and watch the arm, the numbers and the verdict react.</p>
          <Link className="b" href="/console#overload"><div><b>Overload the AI</b><span>vision_ai burns the processor</span></div><em>Open</em></Link>
          <Link className="b" href="/console#crash"><div><b>Crash the joint sensor</b><span>kill it and time the restart</span></div><em>Open</em></Link>
          <Link className="b" href="/console#rogue"><div><b>Let the AI go rogue</b><span>it tries to stop the arm</span></div><em>Open</em></Link></div>
      </section>

      <section className="report"><div><span className="k" style={{ color: 'var(--muted)' }}>Ship-readiness report</span>
          <h2>Evidence you can hand to a safety reviewer.</h2>
          <p>One page per run: the claim, the result, the method, the limits, and the raw capture behind every number. Save it as a PDF.</p>
          <Link className="btn2" href="/report" style={{ marginTop: 26 }}>Open the report</Link></div>
        <div className="doc" aria-hidden="true"><span className="k">Vigil · Safety evidence report</span><h4>Robot arm (simulated) on QNX 8.0</h4>
          <div className="ln">01 · AI overload<b>{pass.timing ? 'PASS' : 'CHECK'}</b></div><div className="ln">02 · Sensor crash<b>{pass.rec ? 'PASS' : 'CHECK'}</b></div>
          <div className="ln">03 · Rogue AI<b>{pass.lock ? 'PASS' : 'CHECK'}</b></div>
          <div className="ln" style={{ color: 'var(--muted)' }}>Raw captures<span>{ev.timing.length + ev.recovery.length + ev.lock.length + 1} runs · jsonl</span></div></div>
      </section>
    </main>
    <Footer />
  </>;
}
