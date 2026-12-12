// Vigil: unit tests for the kernel-trace reader and the deadline rule (node --test runner/test).
// The inputs are small hand-written excerpts in traceprinter's format; each test pins one rule
// that a real capture taught us (G1, G3 in docs/NOTES.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTrace, findPid } from '../lib/kev.mjs';
import { collect, stepRecords, summarize } from '../lib/steps.mjs';
import { marks } from '../lib/measure.mjs';

// 1 tick = 1 cycle per us, so times below read directly as microseconds.
const HEADER = ` -- HEADER FILE INFORMATION -- \n  TRACE_CYCLES_PER_SEC:: 1000000\n         TRACE_CPU_NUM:: 1\n -- KERNEL EVENTS -- \n`;
const hex = (n) => '0x' + n.toString(16).padStart(8, '0');
const ev = (t, cls, name, rest = '') => `t:${hex(t)} CPU:00 ${cls.padEnd(15)} :${name.padEnd(18)} ${rest}`;
const time = (t, msb = 0) => ev(t, 'CONTROL', 'TIME', `msb:${hex(msb)} lsb(offset):${hex(t)}`);
const proc = (t, pid, name) => [ev(t, 'PROCESS', 'PROCCREATE_NAME', ''), `                      ppid:1`, `                       pid:${pid}`, `                      name:system/bin/${name}`];
const P = 100000;   // 100 ms period, in us
const ARM = 7;

// One periodic step: timer fires at t, pulse received, work, blocks again.
function step(t, workUs = 300) {
  return [
    ev(t, 'SYSTEM', 'TIMER', `pid:${ARM} tid:0 timer_id:0 flags:0x00000011`),
    ev(t + 5, 'COMM', 'SND_PULSE_EXE', `scoid:0x00010001 pid:${ARM}`),
    ev(t + 10, 'THREAD', 'THRUNNING', `pid:${ARM} tid:1 priority:12 policy:1`),
    ev(t + 12, 'COMM', 'REC_PULSE', `scoid:0x00010001 pid:${ARM}`),
    ev(t + 20, 'COMM', 'SND_MESSAGE', `rcvid:0x00000001 pid:9`),
    ev(t + workUs, 'THREAD', 'THRECEIVE', `pid:${ARM} tid:1 priority:12 policy:1`),
  ];
}
// A timer expiry that delivers the loop's pulse (queued if the thread is busy).
const fire = (t) => [ev(t, 'SYSTEM', 'TIMER', `pid:${ARM} tid:0 timer_id:0 flags:0x00000011`),
                     ev(t + 5, 'COMM', 'SND_PULSE_EXE', `scoid:0x00010001 pid:${ARM}`)];
function trace(lines) { return HEADER + [time(1), ...proc(2, ARM, 'arm_ctl'), ...lines].join('\n') + '\n'; }
function measure(text) {
  const { events } = parseTrace(text);
  const pid = findPid(events, 'arm_ctl')[0];
  const c = collect(events, pid, 1000000);
  const { recs } = stepRecords(c.steps, c.fires, BigInt(P), 1, c.settimes);
  return { c, s: summarize(recs, 0n, 1n << 62n) };
}

test('finds a process by program name', () => {
  const { events } = parseTrace(trace([]));
  assert.deepEqual(findPid(events, 'arm_ctl'), [ARM]);
  assert.deepEqual(findPid(events, 'ctl'), []);
});

test('ten on-time steps: ten cycles, no misses', () => {
  const lines = [];
  for (let k = 1; k <= 10; k++) lines.push(...step(1000 + k * P));
  const { s } = measure(trace(lines));
  assert.equal(s.cycles, 10);
  assert.equal(s.misses, 0);
});

test('the low 32 bits wrap: events after the wrap get the next high word', () => {
  const near = 0xffffff00;
  const text = HEADER + [time(near, 0), ev(near + 0x10, 'THREAD', 'THREADY', 'pid:1 tid:1 priority:1 policy:1'),
                         ev(0x20, 'THREAD', 'THREADY', 'pid:1 tid:1 priority:1 policy:1')].join('\n');
  const { events } = parseTrace(text);
  assert.equal(events[1].t - events[0].t, 0x110n);
});

test('a skipped period is a miss', () => {
  const lines = [...step(1000 + P), ...step(1000 + 2 * P)];
  // period 3 fires but the thread never gets a step for it; period 4 runs late, 30 ms after its expiry
  // period 3 fires but its step only runs at period 4 + 30 ms (the thread was held); the queued
  // pulse for period 4 is taken straight after. Expiry 3's step ends 130 ms after it: a miss.
  lines.push(...fire(1000 + 3 * P));
  lines.push(...step(1000 + 4 * P).map((l, i) => (i >= 2 ? l.replace(/^t:0x([0-9a-f]+)/, (m, h) => `t:${hex(parseInt(h, 16) + 30000)}`) : l)));
  const t5 = 1000 + 4 * P + 30400;
  lines.push(ev(t5, 'COMM', 'REC_PULSE', `scoid:0x00010001 pid:${ARM}`), ev(t5 + 300, 'THREAD', 'THRECEIVE', `pid:${ARM} tid:1 priority:12 policy:1`));
  lines.push(...fire(1000 + 5 * P));                          // a later expiry, so 4 is not the last
  const { s } = measure(trace(lines));
  assert.equal(s.misses, 1);
  assert.equal(s.cycles, 4);
});

test('a disconnect pulse is not a step (G3)', () => {
  const lines = [...step(1000 + P)];
  lines.push(ev(1000 + P + 50000, 'THREAD', 'THRUNNING', `pid:${ARM} tid:1 priority:40 policy:1`));
  lines.push(ev(1000 + P + 50010, 'COMM', 'REC_PULSE', `scoid:0x00010002 pid:${ARM}`));
  lines.push(ev(1000 + P + 50020, 'THREAD', 'THRECEIVE', `pid:${ARM} tid:1 priority:40 policy:1`));
  lines.push(...step(1000 + 2 * P));
  const { c } = measure(trace(lines));
  assert.equal(c.steps.length, 2);
});

test('a step that runs straight on into a queued pulse ends there (G3 hang)', () => {
  // step for period 1 blocks on a frozen driver for 250 ms; when it returns, pulses are queued
  const t = 1000 + P;
  const lines = [
    ...step(t).slice(0, 5),                                   // received the pulse, sent to the driver
    ...fire(t + P), ...fire(t + 2 * P),
    ev(t + 250000, 'COMM', 'REC_PULSE', `scoid:0x00010001 pid:${ARM}`),   // next pulse at once
    ev(t + 250100, 'THREAD', 'THRECEIVE', `pid:${ARM} tid:1 priority:12 policy:1`),
  ];
  const { c, s } = measure(trace(lines));
  assert.notEqual(c.steps[0].end, null);
  assert.equal(c.steps[0].end, BigInt(1 + t + 250000 - 1));
  assert.ok(s.misses >= 2, `finished late and skipped periods: ${s.misses}`);
});

test('preempted before doing anything: the step starts when the thread runs again (G1)', () => {
  const t = 1000 + P;
  const lines = [
    ev(t, 'SYSTEM', 'TIMER', `pid:${ARM} tid:0 timer_id:0 flags:0x00000011`),
    ev(t + 5, 'COMM', 'SND_PULSE_EXE', `scoid:0x00010001 pid:${ARM}`),
    ev(t + 10, 'THREAD', 'THRUNNING', `pid:${ARM} tid:1 priority:12 policy:1`),
    ev(t + 12, 'COMM', 'REC_PULSE', `scoid:0x00010001 pid:${ARM}`),
    ev(t + 15, 'THREAD', 'THREADY', `pid:${ARM} tid:1 priority:12 policy:1`),
    ev(t + 16, 'THREAD', 'THRUNNING', `pid:5 tid:1 priority:50 policy:1`),
    ev(t + 40000, 'THREAD', 'THRUNNING', `pid:${ARM} tid:1 priority:12 policy:1`),
    ev(t + 40010, 'COMM', 'SND_MESSAGE', `rcvid:0x00000001 pid:9`),
    ev(t + 40300, 'THREAD', 'THRECEIVE', `pid:${ARM} tid:1 priority:12 policy:1`),
  ];
  const { c } = measure(trace(lines));
  assert.equal(c.steps[0].resume, BigInt(1 + t + 40000 - 1));
});

test('a mark whose label is a multiple of 4 bytes is decoded from its data words (G3)', () => {
  const text = HEADER + [time(1),
    ev(10, 'USREVENT', 'EVENT:86', 'STR:"storm", d0:0x726f7473 d1:0x0000006d'),
    ev(20, 'USREVENT', 'EVENT:86', ', d0:0x65736162 d1:0x656e696c')].join('\n');
  const { events } = parseTrace(text);
  assert.deepEqual(marks(events).map((m) => m.label), ['storm', 'baseline']);
});

// A 10 ms loop whose timer runs 0.13 % slow (10.013 ms), every step on time after its own expiry.
// Against a fixed 10 ms grid the drift added up and on-time steps became "misses" (G8, brake).
test('a timer slightly off its nominal period: the grid follows the timer, no false misses (G8)', () => {
  const p = 10013, lines = [];
  for (let i = 1; i <= 2000; i++) lines.push(...step(1000 + i * p, 300));
  const { events } = parseTrace(trace(lines));
  const pid = findPid(events, 'arm_ctl')[0];
  const c = collect(events, pid, 1000000);
  const { recs, periods_us } = stepRecords(c.steps, c.fires, 10000n, 1, c.settimes);
  const s = summarize(recs, 0n, 1n << 62n);
  assert.equal(s.misses, 0);
  assert.equal(s.cycles, 2000);
  assert.ok(Math.abs(periods_us[0] - 10013) < 1, `fitted ${periods_us[0]}`);
});

// A TimerTimeout limit on a driver call expires as a TIMER event of the same process, but it
// delivers no pulse: it is not a loop tick and must not move the grid (G8, brake crash run).
test('a time-limit expiry (TIMER with no pulse) is not a tick (G8)', () => {
  const lines = [];
  for (let i = 1; i <= 12; i++) {
    lines.push(...step(1000 + i * P));
    lines.push(ev(1000 + i * P + 60000, 'SYSTEM', 'TIMER', `pid:${ARM} tid:1 timer_id:1 flags:0x00000001`));
  }
  const { c, s } = measure(trace(lines));
  assert.equal(c.fires.length, 12);
  assert.equal(s.misses, 0);
  assert.equal(s.lateness_us.max < 1000, true, `lateness ${s.lateness_us.max}`);
});

// Timer jitter under load: a 15.2 ms gap then a 4.8 ms gap is two periods, not three (G8 storm).
test('a jittery timer is numbered against the fitted period, not gap by gap (G8)', () => {
  const p = 10000, lines = [];
  let t = 1000;
  for (let i = 1; i <= 300; i++) {
    t = 1000 + i * p + (i === 150 ? 5200 : 0) + (i % 7 === 0 ? 1800 : 0) - (i % 11 === 0 ? 1500 : 0);
    lines.push(...step(t, 300));
  }
  const { events } = parseTrace(trace(lines));
  const pid = findPid(events, 'arm_ctl')[0];
  const c = collect(events, pid, 1000000);
  const { recs } = stepRecords(c.steps, c.fires, 10000n, 1, c.settimes);
  const s = summarize(recs, 0n, 1n << 62n);
  assert.equal(s.cycles, 300);
  assert.equal(s.misses, 0);
});
