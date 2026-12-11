import { Nav, Footer } from '@/components/Chrome';
import EvidenceView from '@/components/EvidenceView';
import { loadEvidence } from '@/lib/evidence';
import { readPolicy } from '@/lib/policy';

export const dynamic = 'force-static';
export const metadata = { title: 'Evidence · Vigil' };

export default function EvidencePage() {
  const { ev, s } = loadEvidence();
  return <>
    <Nav current="/evidence" />
    <main id="main" className="page">
      <section className="phead"><span className="k muted">Evidence · captured {s.captured}</span>
        <h1>Every run, replayed from the raw capture.</h1>
        <p>Nothing on this page is generated. Each chart reads the agent&apos;s own output from QNX, saved line by line in docs/evidence.</p></section>
      <EvidenceView ev={ev} s={s} policy={readPolicy()} />
    </main>
    <Footer />
  </>;
}
