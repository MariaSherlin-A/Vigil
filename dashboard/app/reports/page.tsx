// Report viewer page. The viewer itself runs in the browser (any report.json, ?r=, ?vs=).
import { Suspense } from 'react';
import { Nav, Footer } from '@/components/Chrome';
import ReportViewer from '@/components/ReportViewer';

export const metadata = { title: 'Reports · Vigil' };

export default function Reports() {
  return <>
    <Nav current="/reports/" />
    <main id="main" className="page viewer-page">
      <div className="phead"><span className="k muted">Report viewer</span>
        <h1>What Vigil found.</h1>
        <p>Every report here came out of <code>vigil run</code> on QNX 8.0 in QEMU, unedited. Each attack shows its rule, its result,
          and the kernel trace behind it. Hover any number to see the file it came from.</p></div>
      <Suspense fallback={<div className="skeleton" aria-busy="true">Loading the report viewer...</div>}><ReportViewer /></Suspense>
    </main>
    <Footer />
  </>;
}
