// Server only. Reads the evidence that tools/extract.py built from docs/evidence/*.jsonl.
import fs from 'node:fs';
import path from 'node:path';
import { summarize, type Evidence, type Summary } from './types';

export function loadEvidence(): { ev: Evidence; s: Summary } {
  const ev = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public', 'evidence.json'), 'utf8')) as Evidence & { captured?: string };
  const s = summarize(ev);
  if (ev.captured) s.captured = ev.captured;
  return { ev, s };
}
