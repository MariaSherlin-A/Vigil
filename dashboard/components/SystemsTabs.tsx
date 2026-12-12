'use client';
// The three systems Vigil tested, one tab each instead of three long tables. Rows are passed in
// from the reports at build time; each figure keeps its source.
import { useState } from 'react';
import Link from 'next/link';
import Src from './Src';

export type SysRow = { attack: string; before?: { text: string; pass: boolean; src: string }; after: { text: string; pass: boolean; src: string } };
export type SysTab = { id: string; label: string; sub: string; headline: string; rows: SysRow[]; note?: string; href: string; single?: boolean };

export default function SystemsTabs({ tabs }: { tabs: SysTab[] }) {
  const [i, setI] = useState(0);
  const t = tabs[i];
  return <div className="systabs">
    <div className="seg big" role="tablist" aria-label="Systems tested">
      {tabs.map((x, k) => <button key={x.id} role="tab" aria-selected={k === i} className={k === i ? 'on' : ''} onClick={() => setI(k)}>{x.label}</button>)}
    </div>
    <div className="systab" role="tabpanel">
      <div className="sthead"><span className="k muted">{t.sub}</span><h3>{t.headline}</h3>
        {t.note && <p className="muted">{t.note}</p>}<Link className="btn2 sm" href={t.href}>Open the report{t.single ? '' : 's'}</Link></div>
      <div className="strows">
        {!t.single && <div className="strow h"><span>Attack</span><span>Before the fixes</span><span>After</span></div>}
        {t.rows.map((r) => <div key={r.attack} className="strow">
          <span className="sta">{r.attack}</span>
          {!t.single && <span className={r.before?.pass ? 'ok' : 'no'}>{r.before ? <Src s={r.before.src}>{r.before.text}</Src> : 'not run'}</span>}
          <span className={r.after.pass ? 'ok' : 'no'}><Src s={r.after.src}>{r.after.text}</Src></span>
        </div>)}
      </div>
    </div>
  </div>;
}
