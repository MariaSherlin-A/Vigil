// The two node:path functions the CLI's contract parser uses, for the browser. Paths there are
// only echoed back (policy files are not opened in the browser), so POSIX joining is enough.
function norm(parts) {
  const out = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p !== '.' && p !== '') out.push(p); }
  return out.join('/');
}
export function dirname(p) { const i = p.lastIndexOf('/'); return i > 0 ? p.slice(0, i) : '.'; }
export function resolve(...ps) { return norm(ps.join('/').split('/')); }
export default { dirname, resolve };
