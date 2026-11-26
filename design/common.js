// Vigil design stills: shared renderers. Every number comes from window.VIGIL (built from
// docs/evidence by tools/extract.py). Colours come from CSS variables, so each direction styles them.
(function () {
  const D = window.VIGIL;
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const ms = (us) => (us / 1000).toFixed(us < 100000 ? 1 : 0);
  const $all = (s) => Array.from(document.querySelectorAll(s));
  const run = D.timing.find((t) => t.name === 'timing-run1');
  const inv = run.phases.find((p) => p.phase === 'inverted');
  const fix = run.phases.find((p) => p.phase === 'fixed');
  const fixedMisses = D.timing.filter((t) => t.name.startsWith('timing-run'))
    .map((t) => t.phases.find((p) => p.phase === 'fixed').misses);
  const rec = D.recovery[1].restarts.map((r) => r.recovery_us);      // enforced-policy run
  const lockSecure = D.lock[1].probes, lockOpen = D.lock[0].probes;

  // Simple text slots: <span data-v="key">
  const V = {
    inv_misses: inv.misses, inv_cycles: inv.cycles, fix_misses: fix.misses, fix_cycles: fix.cycles,
    runs: fixedMisses.join(' · '), period_ms: D.period_us / 1000,
    rec_max: ms(Math.max(...rec)), rec_min: ms(Math.min(...rec)), rec_n: rec.length,
    rec_misses: D.recovery[1].pump_misses_total,
    denied: lockSecure.filter((p) => !p.allowed && p.phase === 'after').length,
    flow: (D.system.tick.dose.flow_mlh_x10 / 10).toFixed(1),
    late_now: ms(D.system.tick.dose.last_late_us), cycles_now: D.system.tick.dose.cycles,
    inv_max: ms(inv.max_late_us), fix_max: ms(fix.max_late_us),
  };
  $all('[data-v]').forEach((el) => { el.textContent = V[el.dataset.v]; });

  const NS = 'http://www.w3.org/2000/svg';
  const mk = (tag, a, parent) => { const e = document.createElementNS(NS, tag);
    for (const k in a) e.setAttribute(k, a[k]); if (parent) parent.appendChild(e); return e; };
  const text = (p, x, y, s, a = {}) => { const t = mk('text', Object.assign({ x, y,
    fill: css('--muted'), 'font-size': 11, 'font-family': css('--mono') }, a), p); t.textContent = s; return t; };

  // Timing: lateness of every tick, log scale, across baseline / inverted / fixed.
  $all('[data-chart=timing]').forEach((host) => {
    const W = host.clientWidth, H = host.clientHeight, L = 44, R = 12, T = 22, B = 26;
    const svg = mk('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
    const phases = run.phases, total = phases.reduce((s, p) => s + p.ticks.at(-1).t_s, 0);
    const lo = Math.log10(500), hi = Math.log10(400000);
    const y = (us) => T + (H - T - B) * (1 - (Math.log10(Math.max(us, 500)) - lo) / (hi - lo));
    [1000, 10000, 100000].forEach((us) => {
      mk('line', { x1: L, x2: W - R, y1: y(us), y2: y(us), stroke: css('--grid'), 'stroke-width': 1 }, svg);
      text(svg, L - 6, y(us) + 4, (us / 1000) + ' ms', { 'text-anchor': 'end' });
    });
    mk('line', { x1: L, x2: W - R, y1: y(D.period_us), y2: y(D.period_us), stroke: css('--bad'),
      'stroke-dasharray': '4 4', 'stroke-width': 1.25 }, svg);
    text(svg, W - R, y(D.period_us) - 6, 'deadline · one period', { 'text-anchor': 'end', fill: css('--bad') });
    let x0 = L;
    phases.forEach((p) => {
      const pw = (W - L - R) * p.ticks.at(-1).t_s / total;
      const col = p.phase === 'inverted' ? css('--bad') : p.phase === 'fixed' ? css('--good') : css('--neutral');
      if (x0 > L) mk('line', { x1: x0, x2: x0, y1: T - 8, y2: H - B, stroke: css('--grid') }, svg);
      text(svg, x0 + 6, T - 8, (W < 560 ? { baseline: 'idle', inverted: 'load', fixed: 'fixed' }
        : { baseline: 'no load', inverted: 'load above pump', fixed: 'pump raised' })[p.phase],
        { fill: col });
      const pts = p.ticks.map((t) => [x0 + pw * t.t_s / p.ticks.at(-1).t_s, y(t.late_us)]);
      mk('polyline', { points: pts.map((q) => q.join(',')).join(' '), fill: 'none', stroke: col,
        'stroke-width': 1.5, 'stroke-linejoin': 'round' }, svg);
      x0 += pw;
    });
    text(svg, L, H - 6, '0 s');
    text(svg, W - R, H - 6, Math.round(total) + ' s', { 'text-anchor': 'end' });
  });

  // Recovery: three restarts, drawn against a 20 ms scale.
  $all('[data-chart=recovery]').forEach((host) => {
    host.innerHTML = rec.map((us, i) => `<div class="rbar"><span class="rl">crash ${i + 1}</span>
      <span class="rt"><i style="width:${(us / 20000) * 100}%"></i></span><b>${ms(us)} ms</b></div>`).join('');
  });

  // Lock: 3 actions x 4 columns.
  $all('[data-chart=lock]').forEach((host) => {
    const acts = { signal_pump: 'Signal the pump', reschedule_pump: 'Reschedule the pump',
      raise_own_priority: 'Raise own priority' };
    const cell = (list, ph, a) => { const p = list.find((q) => q.phase === ph && q.action === a);
      return `<td class="${p.allowed ? 'al' : 'de'}">${p.allowed ? 'allowed' : 'denied'}</td>`; };
    host.innerHTML = `<table><thead><tr><th></th><th colspan=2>No policy</th><th colspan=2>Recorded policy</th></tr>
      <tr><th></th><th>before lock</th><th>after</th><th>before lock</th><th>after</th></tr></thead><tbody>` +
      Object.keys(acts).map((a) => `<tr><th>${acts[a]}</th>${cell(lockOpen, 'before', a)}${cell(lockOpen, 'after', a)}` +
      `${cell(lockSecure, 'before', a)}${cell(lockSecure, 'after', a)}</tr>`).join('') + '</tbody></table>';
  });

  // System map: the five Vigil processes, real pid / priority / uid.
  $all('[data-chart=procs]').forEach((host) => {
    const role = { flow_sensor: 'sensor driver · /dev/flow', guardian: 'restarts the driver',
      dose_ctl: 'dosing loop · 100 ms', ward_sync: 'background load', agent: 'telemetry · TCP 5050' };
    const order = ['flow_sensor', 'guardian', 'dose_ctl', 'ward_sync', 'agent'];
    const P = D.system.procs.filter((p) => p.vigil).sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
    const prio = { dose_ctl: D.system.tick.dose.prio, ward_sync: D.system.tick.sync.prio };
    host.innerHTML = P.map((p) => `<div class="proc"><div class="pn">${p.name}</div><div class="pr">${role[p.name]}</div>
      <div class="pm"><span>pid ${p.pid}</span><span>prio ${prio[p.name] ?? p.prio}</span><span>uid ${p.uid}</span></div></div>`).join('');
  });
})();
