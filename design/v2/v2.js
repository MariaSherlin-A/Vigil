// Vigil v2 design stills: shared renderers. Every number comes from window.VIGIL (../data.js,
// built from docs/evidence by tools/extract.py). Labels use the v2 robot-arm names; the numbers are
// the 26 Nov captures until the arm build is re-captured.
(function () {
  const D = window.VIGIL;
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const ms = (us) => (us / 1000).toFixed(1);
  const $all = (s) => Array.from(document.querySelectorAll(s));
  const run = D.timing.find((t) => t.name === 'timing-run1');
  const inv = run.phases.find((p) => p.phase === 'inverted');
  const fix = run.phases.find((p) => p.phase === 'fixed');
  const fixedMisses = D.timing.filter((t) => t.name.startsWith('timing-run'))
    .map((t) => t.phases.find((p) => p.phase === 'fixed').misses);
  const rec = D.recovery[1].restarts.map((r) => r.recovery_us);
  const lockSecure = D.lock[1].probes;
  const V = {
    inv_misses: inv.misses, inv_cycles: inv.cycles, fix_misses: fix.misses, fix_cycles: fix.cycles,
    runs: fixedMisses.join(' · '), runs_zero: fixedMisses.filter((m) => m === 0).length, runs_n: fixedMisses.length,
    period_ms: D.period_us / 1000, rec_max: ms(Math.max(...rec)), rec_min: ms(Math.min(...rec)), rec_n: rec.length,
    rec_misses: D.recovery[1].pump_misses_total,
    denied: lockSecure.filter((p) => !p.allowed && p.phase === 'after').length,
    late_now: ms(D.system.tick.dose.last_late_us), fix_max: ms(fix.max_late_us), inv_max: ms(inv.max_late_us),
  };
  $all('[data-v]').forEach((el) => { el.textContent = V[el.dataset.v]; });

  const NS = 'http://www.w3.org/2000/svg';
  const mk = (tag, a, parent) => { const e = document.createElementNS(NS, tag);
    for (const k in a) e.setAttribute(k, a[k]); if (parent) parent.appendChild(e); return e; };
  const text = (p, x, y, s, a = {}) => { const t = mk('text', Object.assign({ x, y,
    fill: css('--muted'), 'font-size': 11, 'font-family': css('--mono') }, a), p); t.textContent = s; return t; };

  // Timing: lateness of every arm step (run 1), log scale. data-mini hides axes for small cards.
  $all('[data-chart=timing]').forEach((host) => {
    const mini = host.hasAttribute('data-mini');
    const W = host.clientWidth, H = host.clientHeight, L = mini ? 2 : 48, R = mini ? 2 : 12, T = mini ? 6 : 24, B = mini ? 4 : 24;
    const svg = mk('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    const phases = run.phases, total = phases.reduce((s, p) => s + p.ticks.at(-1).t_s, 0);
    const lo = Math.log10(500), hi = Math.log10(400000);
    const y = (us) => T + (H - T - B) * (1 - (Math.log10(Math.max(us, 500)) - lo) / (hi - lo));
    if (!mini) [1000, 10000, 100000].forEach((us) => {
      mk('line', { x1: L, x2: W - R, y1: y(us), y2: y(us), stroke: css('--grid'), 'stroke-width': 1 }, svg);
      text(svg, L - 8, y(us) + 4, (us / 1000) + ' ms', { 'text-anchor': 'end' });
    });
    mk('line', { x1: L, x2: W - R, y1: y(D.period_us), y2: y(D.period_us), stroke: css('--bad'),
      'stroke-dasharray': '3 4', 'stroke-width': 1.25, opacity: .8 }, svg);
    if (!mini) text(svg, W - R, y(D.period_us) - 7, 'deadline · 100 ms', { 'text-anchor': 'end', fill: css('--bad') });
    let x0 = L;
    phases.forEach((p) => {
      const pw = (W - L - R) * p.ticks.at(-1).t_s / total;
      const col = p.phase === 'inverted' ? css('--bad') : p.phase === 'fixed' ? css('--good') : css('--neutral');
      if (x0 > L) mk('line', { x1: x0, x2: x0, y1: T - 8, y2: H - B, stroke: css('--grid') }, svg);
      if (!mini) text(svg, x0 + 6, T - 10, (pw < 170 ? { baseline: 'AI idle', inverted: 'AI on', fixed: 'arm raised' }
        : { baseline: 'AI idle', inverted: 'AI above the arm', fixed: 'arm raised above AI' })[p.phase], { fill: col });
      const pts = p.ticks.map((t) => [x0 + pw * t.t_s / p.ticks.at(-1).t_s, y(t.late_us)]);
      if (mini) mk('polygon', { points: `${pts[0][0]},${H} ` + pts.map((q) => q.join(',')).join(' ') + ` ${pts.at(-1)[0]},${H}`,
        fill: col, opacity: .08 }, svg);
      mk('polyline', { points: pts.map((q) => q.join(',')).join(' '), fill: 'none', stroke: col,
        'stroke-width': mini ? 1.25 : 1.5, 'stroke-linejoin': 'round' }, svg);
      x0 += pw;
    });
    if (!mini) { text(svg, L, H - 4, '0 s'); text(svg, W - R, H - 4, Math.round(total) + ' s', { 'text-anchor': 'end' }); }
  });

  // Recovery: one bar per crash against the 100 ms step.
  $all('[data-chart=recovery]').forEach((host) => {
    host.innerHTML = rec.map((us, i) => `<div class="rbar"><span class="rl">Crash ${i + 1}</span>
      <span class="rt"><i style="width:${(us / D.period_us) * 100}%"></i><em></em></span><b>${ms(us)} ms</b></div>`).join('')
      + `<div class="rcap"><span>0</span><span>next arm step · 100 ms</span></div>`;
  });

  // Lock: what the AI process tried, after the policy + lock.
  $all('[data-chart=lock]').forEach((host) => {
    const acts = { signal_pump: 'Stop the arm loop', reschedule_pump: 'Slow the arm loop down', raise_own_priority: 'Jump above the arm' };
    host.innerHTML = Object.keys(acts).map((a) => { const p = lockSecure.find((q) => q.phase === 'after' && q.action === a);
      return `<div class="lrow"><span>${acts[a]}</span><b class="${p.allowed ? 'al' : 'de'}">${p.allowed ? 'Allowed' : 'Blocked'}</b></div>`; }).join('');
  });

  // Robot arm schematic: a plain technical drawing (base, two links, wrist, gripper), styled by CSS vars.
  $all('[data-chart=arm]').forEach((host) => {
    const W = host.clientWidth, H = host.clientHeight;
    const svg = mk('svg', { width: W, height: H, viewBox: '0 0 400 300', preserveAspectRatio: 'xMidYMid meet' }, host);
    const s = { stroke: css('--arm'), 'stroke-width': 2, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
    mk('line', Object.assign({ x1: 60, y1: 262, x2: 340, y2: 262 }, s, { stroke: css('--grid') }), svg);
    for (let i = 70; i < 340; i += 14) mk('line', { x1: i, y1: 262, x2: i - 8, y2: 272, stroke: css('--grid'), 'stroke-width': 1 }, svg);
    mk('rect', Object.assign({ x: 110, y: 236, width: 76, height: 26, rx: 4 }, s), svg);
    mk('path', Object.assign({ d: 'M128 236 L136 214 L160 214 L168 236' }, s), svg);
    const j0 = [148, 206], j1 = [214, 112], j2 = [300, 128];
    mk('line', Object.assign({ x1: j0[0], y1: j0[1], x2: j1[0], y2: j1[1] }, s, { 'stroke-width': 14, stroke: css('--arm-fill') }), svg);
    mk('line', Object.assign({ x1: j1[0], y1: j1[1], x2: j2[0], y2: j2[1] }, s, { 'stroke-width': 11, stroke: css('--arm-fill') }), svg);
    mk('line', Object.assign({ x1: j0[0], y1: j0[1], x2: j1[0], y2: j1[1] }, s), svg);
    mk('line', Object.assign({ x1: j1[0], y1: j1[1], x2: j2[0], y2: j2[1] }, s), svg);
    mk('path', Object.assign({ d: `M${j2[0]} ${j2[1]} l18 6 M${j2[0] + 18} ${j2[1] + 6} l10 -10 M${j2[0] + 18} ${j2[1] + 6} l8 14` }, s), svg);
    [j0, j1, j2].forEach((j) => { mk('circle', Object.assign({ cx: j[0], cy: j[1], r: 9 }, s, { fill: css('--paper') }), svg);
      mk('circle', { cx: j[0], cy: j[1], r: 3, fill: css('--accent') }, svg); });
    // Joint-angle arcs (what joint_sensor reads).
    mk('path', { d: `M${j1[0] + 26} ${j1[1] + 4} A26 26 0 0 0 ${j1[0] - 12} ${j1[1] + 23}`, stroke: css('--accent'), fill: 'none', 'stroke-width': 1, 'stroke-dasharray': '2 3' }, svg);
    // Safety zone ring around the gripper.
    mk('circle', { cx: j2[0] + 14, cy: j2[1] + 8, r: 38, stroke: css('--good'), fill: 'none', 'stroke-width': 1, 'stroke-dasharray': '4 5', opacity: .7 }, svg);
  });
})();
