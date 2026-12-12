// Home: what Vigil is, and its real result. Every figure is read at build time from the reports
// that `vigil run` wrote (public/reports, copied from docs/evidence by tools/site-data.mjs).
import Link from 'next/link';
import { preload } from 'react-dom';
import { Nav, Footer } from '@/components/Chrome';
import Video from '@/components/Video';
import Src from '@/components/Src';
import AttackLab from '@/components/AttackLab';
import InsideVigil from '@/components/InsideVigil';
import SystemsTabs, { type SysTab } from '@/components/SystemsTabs';
import CountUp from '@/components/CountUp';
import { loadReports } from '@/lib/data';
import { asset, attackName, shortResult, type Report } from '@/lib/report';

export const dynamic = 'force-static';

const row = (r: Report['results'][number] | undefined, dir: string, rep: Report) => r && ({
  text: shortResult(r), pass: r.verdict === 'PASS', src: `${dir}/report.json · results[${rep.results.indexOf(r)}].key` });

export default function Home() {
  preload(asset('/media/factory-arm.jpg'), { as: 'image', fetchPriority: 'high' });   // the first screen's largest image
  const { index, reports } = loadReports();
  const e = Object.fromEntries(index.map((x) => [x.id, x]));
  const ab = reports['arm-before'], aa = reports['arm-after'];
  const bb = reports['brake-before'], ba = reports['brake-after'], qs = reports['qnx-services'];
  const kinds = [...new Set(index.flatMap((x) => reports[x.id].results.map((r) => r.attack)))];
  const steps = index.reduce((s, x) => s + reports[x.id].results.reduce((a, r) => a + (r.runs[0]?.phases ?? []).reduce((p, q) => p + q.cycles, 0), 0), 0);
  const findingsFixed = ab.summary.failed + bb.summary.failed;
  const hang = ab.results.find((r) => r.attack === 'hang')!;
  const hangA = aa.results.find((r) => r.attack === 'hang')!;
  const traceS = /-s (\d+)/.exec(hangA.runs[0]?.trace?.tracelogger ?? '')?.[1] ?? '';
  const pairRows = (b: Report, a: Report, bd: string, ad: string) => a.results.map((r) => ({
    attack: attackName(r.attack), before: row(b.results.find((x) => x.id === r.id), bd, b), after: row(r, ad, a)! }));
  const tabs: SysTab[] = [
    { id: 'arm', label: 'Robot arm', sub: 'Robot arm · 100 ms loop · real CNN beside it', headline: `${ab.summary.failed} findings, then 0.`,
      rows: pairRows(ab, aa, e['arm-before'].dir, e['arm-after'].dir), href: '/reports/?r=arm-after&vs=arm-before' },
    { id: 'brake', label: 'Brake loop', sub: 'Brake loop · 10 ms loop · infotainment AI with no path to it', headline: `${bb.summary.failed} findings, then 0.`,
      rows: pairRows(bb, ba, e['brake-before'].dir, e['brake-after'].dir), href: '/reports/?r=brake-after&vs=brake-before' },
    { id: 'qnx', label: 'QNX services', sub: 'QNX services in the arm image', headline: `${qs.summary.failed} image setup findings.`, single: true,
      rows: qs.results.map((r, i) => ({ attack: r.id, after: { text: r.key, pass: r.verdict === 'PASS', src: `${e['qnx-services'].dir}/report.json · results[${i}].key` } })),
      note: 'This image starts slogger2 and random once, with nothing to restart them. The arm loop kept every deadline. A product image would supervise the services it depends on.',
      href: '/reports/?r=qnx-services' },
  ];

  return <>
    <Nav current="/" over />
    <main id="main">
      <section className="hero">
        <Video wide src={asset('/media/factory-arm.mp4')} poster={asset('/media/factory-arm.jpg')} />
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

      <section className="world" aria-label="Where this matters">
        <article className="wc big"><Video lazy src={asset('/media/hero-cobot.mp4')} poster={asset('/media/hero-cobot.jpg')} />
          <div className="t"><span className="k">Factories · illustrative</span><p className="wt">An arm can&apos;t wait for its vision model.</p></div></article>
        <article className="wc"><Video lazy src={asset('/media/car-welding.mp4')} poster={asset('/media/car-welding.jpg')} />
          <div className="t"><span className="k">Car plants · illustrative</span><p className="wt">Weld, then stop. On time.</p></div></article>
        <article className="wc"><Video lazy src={asset('/media/surgery-arm.mp4')} poster={asset('/media/surgery-arm.jpg')} />
          <div className="t"><span className="k">Hospitals · illustrative</span><p className="wt">Precision with no second try.</p></div></article>
      </section>

      <section className="labsec" id="lab">
        <div className="labhead"><span className="k">Attack lab · real recorded runs</span>
          <h2>Pick an attack.<br />Watch the real kernel trace.</h2>
          <p>Every attack Vigil ran on two simulated QNX systems, before and after the fixes. The replay moves across the stored QNX kernel trace; nothing here is animated from made-up data.</p></div>
        <AttackLab />
      </section>

      <section className="sec"><h2>Inside Vigil.</h2>
        <p className="lede">The real parts, on your laptop and on the QNX target. Click any part to see its code and the QNX API it uses, or follow one attack from contract to verdict.</p></section>
      <section className="inswrap"><InsideVigil numbers={{ before: hang.key, after: hangA.key, traceS }} /></section>

      <section className="band" aria-label="What was measured">
        <div><b><Src s="public/reports/*/report.json · results[].runs[0].phases[].cycles, summed"><CountUp value={steps} /></Src></b><span>loop deadlines judged from kernel traces across these {index.length} reports</span></div>
        <div><b><Src s={`${e['arm-before'].dir}, ${e['brake-before'].dir} · summary.failed`}><CountUp value={findingsFixed} /></Src></b><span>findings in the two systems, each fixed and re-run to PASS</span></div>
        <div><b><Src s="public/reports/*/report.json · results[].attack"><CountUp value={kinds.length} /></Src></b><span>kinds of attack, all set in one contract file</span></div>
        <div><b><Src s={`${e['arm-after'].dir}/report.json · summary.exit_code`}>exit {aa.summary.exit_code}</Src></b><span>after the fixes: ready for a CI gate (JUnit)</span></div>
      </section>

      <section className="sec"><h2>Three systems. One tool.</h2>
        <p className="lede">A robot arm, a vehicle brake loop, and the QNX services in the arm&apos;s own image. The systems are simulated. The findings are real.</p></section>
      <section className="syswrap"><SystemsTabs tabs={tabs} /></section>

      <section className="endcta">
        <h2>Point it at your system.</h2>
        <p>One contract file, a QNX 8.0 image with Vigil&apos;s agent, and <code>vigil run</code>.</p>
        <div className="acts"><Link className="cta" href="/run/">Run it on your system</Link><Link className="btn2" href="/reports/">Open a report</Link></div>
      </section>
    </main>
    <Footer />
  </>;
}
