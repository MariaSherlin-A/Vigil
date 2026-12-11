import type { Phase } from './types';

export type SeriesPhase = 'baseline' | 'inverted' | 'fixed';
export type Series = { phase: SeriesPhase; pts: { t: number; late_us: number; misses: number; cycles: number }[] };

/** One recorded timing run as chart series, phase by phase. */
export const seriesOf = (phases: Phase[]): Series[] =>
  phases.map((p) => ({ phase: p.phase, pts: p.ticks.map((k) => ({ t: k.t_s, late_us: k.late_us, misses: k.misses, cycles: k.cycles })) }));
