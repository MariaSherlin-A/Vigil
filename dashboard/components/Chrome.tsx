// Site navigation and footer, shared by every page.
import Link from 'next/link';

const LINKS = [
  { href: '/', label: 'Overview' }, { href: '/evidence', label: 'Evidence' },
  { href: '/console', label: 'Live console' }, { href: '/report', label: 'Report' },
];

export function Nav({ current, over = false }: { current: string; over?: boolean }) {
  return <>
    <header className={'nav' + (over ? '' : ' solid')}>
      <Link className="logo" href="/" aria-label="Vigil home"><i />vigil</Link>
      <nav className="pill" aria-label="Main">{LINKS.map((l) =>
        <Link key={l.href} href={l.href} className={current === l.href ? 'on' : ''} aria-current={current === l.href ? 'page' : undefined}>{l.label}</Link>)}</nav>
      <Link className="cta" href="/console">Run Vigil</Link>
    </header>
    {!over && <nav className="mnav" aria-label="Main (mobile)">{LINKS.map((l) =>
      <Link key={l.href} href={l.href} className={current === l.href ? 'on' : ''}>{l.label}</Link>)}</nav>}
  </>;
}

export function Footer() {
  return <footer className="foot"><div className="big">vigil</div>
    <p>SIMULATION. Vigil&apos;s arm is simulated and drives no hardware. The AI is a stand-in workload, and no model runs.
      Footage is illustrative, from Pexels (<a href="/media/CREDITS.md">credits</a>), and shows other robots, not Vigil.
      QNX 8.0 runs in QEMU on one laptop; the numbers are the app&apos;s own deadlines, not a QNX benchmark. MIT licence.</p></footer>;
}
