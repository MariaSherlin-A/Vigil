import { Nav, Footer } from '@/components/Chrome';
import Console from '@/components/Console';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Live console · Vigil' };

export default function ConsolePage() {
  return <>
    <Nav current="/console" />
    <main id="main" className="page">
      <section className="phead"><span className="k muted">Live console · simulated arm on QNX 8.0</span>
        <h1>Break it yourself.</h1>
        <p>Attack the running system and watch QNX keep the arm on time. The arm below follows the joint angle QNX reports, and its rings turn orange when a step misses its deadline.</p></section>
      <Console />
    </main>
    <Footer />
  </>;
}
