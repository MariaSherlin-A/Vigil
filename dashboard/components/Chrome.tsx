// Site navigation and footer, shared by every page.
import Link from 'next/link';

const LINKS = [
  { href: '/', label: 'Overview' }, { href: '/reports/', label: 'Reports' },
  { href: '/contract/', label: 'Contract' }, { href: '/run/', label: 'Run it' },
];

export function Nav({ current, over = false }: { current: string; over?: boolean }) {
  return <>
    <header className={'nav' + (over ? '' : ' solid')}>
      <Link className="logo" href="/" aria-label="Vigil home"><i />vigil</Link>
      <nav className="pill" aria-label="Main">{LINKS.map((l) =>
        <Link key={l.href} href={l.href} className={current === l.href ? 'on' : ''} aria-current={current === l.href ? 'page' : undefined}>{l.label}</Link>)}</nav>
      <Link className="cta" href="/reports/">Open a report</Link>
    </header>
    <nav className={'mnav' + (over ? ' over' : '')} aria-label="Main (mobile)">{LINKS.map((l) =>
      <Link key={l.href} href={l.href} className={current === l.href ? 'on' : ''}>{l.label}</Link>)}</nav>
  </>;
}

export function Footer() {
  return <footer className="foot"><div className="big">vigil</div>
    <p>SIMULATION. The robot arm and the brake loop are simulated and drive no hardware; the camera frames are
      synthetic. The neural network is real: 11,825 parameters, 46.2 KB, mean error 0.615 deg on 2,000 held-out
      frames (docs/evidence/g5b). QNX 8.0 runs in QEMU on one laptop: the numbers are these programs&apos; own
      deadlines, not a QNX benchmark, and no other OS is compared. Vigil supports fault-injection testing; it
      certifies nothing. Footage is illustrative, from Pexels (<a href="https://www.pexels.com/license/">licence</a>),
      and shows other robots, not Vigil. MIT licence.</p></footer>;
}
