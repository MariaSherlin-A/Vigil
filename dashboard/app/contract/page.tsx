// The contract format (F5): the annotated starter that `vigil init` writes, a field reference
// generated from the parser's own spec, and a checker that runs the CLI's parser in the browser.
import { Nav, Footer } from '@/components/Chrome';
import ContractCheck from '@/components/ContractCheck';
import { STARTER, SPEC } from '../../../runner/lib/contract.mjs';
import { ATTACK } from '@/lib/report';

export const metadata = { title: 'Contract · Vigil' };

const TYPE: Record<string, string> = { name: 'name', int: 'whole number', bool: 'true / false', ints: 'list of numbers', names: 'list of names',
  path: 'file path', paths: 'list of file paths', pairs: 'map name: type', str: 'text', map: 'section', seq: 'list' };

function Rows({ spec }: { spec: Record<string, [string, boolean, number?, number?]> }) {
  return <>{Object.entries(spec).map(([k, [t, req, lo, hi]]) => <tr key={k}><td className="mono">{k}</td><td>{TYPE[t] ?? t}</td>
    <td>{req ? 'required' : 'optional'}</td><td className="mono small">{lo !== undefined ? `${lo} to ${hi}` : ''}</td></tr>)}</>;
}

function Annotated({ text }: { text: string }) {
  return <pre className="code ann" aria-label="vigil.yaml written by vigil init"><code>{text.split('\n').map((l, i) => {
    const h = l.indexOf('#');
    return <span key={i} className="ln"><span className="no" aria-hidden="true">{i + 1}</span>
      {h < 0 ? l : <>{l.slice(0, h)}<span className="cm">{l.slice(h)}</span></>}{'\n'}</span>;
  })}</code></pre>;
}

export default function Contract() {
  return <>
    <Nav current="/contract/" />
    <main id="main" className="page">
      <div className="phead"><span className="k muted">The contract</span>
        <h1>What your system must never do, in one file.</h1>
        <p>A Vigil contract names the loop that must keep its deadline, the program you do not trust, and the attacks to run.
          <code> vigil init</code> writes this starter; <code>vigil check</code> tells you what is wrong, with the line and the fix.</p></div>

      <section className="panel"><h2>The starter, annotated</h2>
        <p className="sub">Exactly what <code>vigil init</code> writes. The comments are part of the file.</p>
        <Annotated text={STARTER} /></section>

      <section className="panel"><h2>Check a contract</h2>
        <p className="sub">Paste or edit a contract. It is checked here, in your browser, by the same parser the CLI uses
          (runner/lib/contract.mjs), so the messages match <code>vigil check</code> word for word. Nothing is sent anywhere.</p>
        <ContractCheck starter={STARTER} /></section>

      <section className="panel"><h2>Every field</h2>
        <p className="sub">Generated from the parser&apos;s own field list, so it cannot drift from what the CLI accepts.
          Names are letters, digits, _ and - (up to 31), because the agent on the target accepts nothing else.</p>
        <div className="reftables">
          <div><h3>Top level</h3><table><thead><tr><th>Field</th><th>Type</th><th>Need</th><th>Range</th></tr></thead><tbody><Rows spec={SPEC.TOP} /></tbody></table>
            <h3>deadline</h3><table><thead><tr><th>Field</th><th>Type</th><th>Need</th><th>Range</th></tr></thead><tbody><Rows spec={SPEC.DEADLINE} /></tbody></table>
            <h3>untrusted</h3><table><thead><tr><th>Field</th><th>Type</th><th>Need</th><th>Range</th></tr></thead><tbody><Rows spec={SPEC.UNTRUSTED} /></tbody></table></div>
          <div>{Object.entries(SPEC.ATTACKS).map(([k, f]) => <div key={k} className="refatk"><h3>{k}</h3>
            <p className="small muted">{ATTACK[k]?.does}</p>
            <table><thead><tr><th>Field</th><th>Type</th><th>Need</th><th>Range</th></tr></thead><tbody><Rows spec={f} /></tbody></table></div>)}</div>
        </div></section>
    </main>
    <Footer />
  </>;
}
