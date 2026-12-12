// Server only, at build time: the baked reports (public/reports, written by tools/site-data.mjs).
import fs from 'node:fs';
import path from 'node:path';
import type { IndexEntry, Report } from './report';

const DIR = path.join(process.cwd(), 'public', 'reports');

export function loadReports() {
  const index = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8')) as IndexEntry[];
  const reports = Object.fromEntries(index.map((e) =>
    [e.id, JSON.parse(fs.readFileSync(path.join(DIR, e.id, 'report.json'), 'utf8')) as Report]));
  return { index, reports };
}

export function readContract(file: string) {
  return fs.readFileSync(path.join(DIR, 'contracts', path.basename(file)), 'utf8');
}
