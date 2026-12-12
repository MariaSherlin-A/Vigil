'use client';
// Paste a contract; it is checked in the browser by the CLI's own parser (runner/lib/contract.mjs),
// so the messages are exactly what `vigil check` prints.
import { useMemo, useState } from 'react';
import { loadContract, formatErrors, attackId } from '../../runner/lib/contract.mjs';

const BROKEN = `vigil: 1
target: robot-arm
deadline:
  proces: arm_ctl
  period_ms: 100
attacks:
  - hang: { process: joint_sensor }
  - storm: { priorities: [10, 70], ms: 3000 }
`;

export default function ContractCheck({ starter }: { starter: string }) {
  const [text, setText] = useState(starter);
  const out = useMemo(() => {
    try {
      const { contract, errors } = loadContract(text, 'vigil.yaml');
      if (!contract) return { ok: false, msg: formatErrors(errors) };
      const c = contract as { target: string; deadline: { process: string; period_ms: number }; attacks: Record<string, unknown>[] };
      return { ok: true, msg: `vigil.yaml: ok. target ${c.target}, deadline ${c.deadline.process} ${c.deadline.period_ms} ms, ` +
        `${c.attacks.length} attacks: ${c.attacks.map((a) => attackId(a, c)).join(', ')}` };
    } catch (e) { return { ok: false, msg: `vigil.yaml:1: ${(e as Error).message}` }; }
  }, [text]);
  return <div className="cc">
    <div className="cchead">
      <label htmlFor="cc-text" className="k muted">Your contract</label>
      <div className="seg sm" role="group" aria-label="Examples">
        <button onClick={() => setText(starter)}>Starter</button><button onClick={() => setText(BROKEN)}>One with mistakes</button>
        <button onClick={() => setText('')}>Empty</button></div>
    </div>
    <textarea id="cc-text" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} rows={22}
      aria-describedby="cc-out" />
    <div className="k muted cclabel">$ vigil check vigil.yaml</div>
    <pre id="cc-out" className={'ccout ' + (out.ok ? 'ok' : 'err')} aria-live="polite">{out.msg || 'vigil.yaml:1: empty'}</pre>
  </div>;
}
