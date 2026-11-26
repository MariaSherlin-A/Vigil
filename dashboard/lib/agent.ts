// Server only. Holds the ONE connection to the Vigil agent on QNX (the agent serves one client
// at a time) and fans its JSON lines out to every open browser tab. SIMULATION.
import net from 'node:net';
import { EventEmitter } from 'node:events';

const HOST = process.env.VIGIL_AGENT_HOST ?? '127.0.0.1';
const PORT = Number(process.env.VIGIL_AGENT_PORT ?? 5050);

// The only commands the agent understands. Anything else is refused here, before it leaves the host.
export const COMMAND = /^(prio (dose|sync) ([1-9]|[1-5][0-9]|6[0-3])|load (on|off)|reset|crash sensor|lock test)$/;

type State = { sock: net.Socket | null; connected: boolean; bus: EventEmitter; retry: NodeJS.Timeout | null };
const g = globalThis as unknown as { __vigil?: State };
const st: State = (g.__vigil ??= { sock: null, connected: false, bus: new EventEmitter().setMaxListeners(50), retry: null });

function connect() {
  if (st.sock) return;
  const sock = net.connect(PORT, HOST);
  st.sock = sock;
  let buf = '';
  sock.setEncoding('utf8');
  sock.on('connect', () => { st.connected = true; st.bus.emit('status', true); });
  sock.on('data', (d: string) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) st.bus.emit('line', line);
    }
  });
  const down = () => {
    if (st.sock !== sock) return;
    st.sock = null;
    if (st.connected) st.bus.emit('status', false);
    st.connected = false;
    if (!st.retry) st.retry = setTimeout(() => { st.retry = null; if (st.bus.listenerCount('line')) connect(); }, 2000);
  };
  sock.on('error', down);
  sock.on('close', down);
}

export function subscribe(onLine: (l: string) => void, onStatus: (up: boolean) => void) {
  st.bus.on('line', onLine);
  st.bus.on('status', onStatus);
  connect();
  onStatus(st.connected);
  return () => {
    st.bus.off('line', onLine);
    st.bus.off('status', onStatus);
  };
}

export function send(cmd: string): boolean {
  if (!COMMAND.test(cmd) || !st.sock || !st.connected) return false;
  st.sock.write(cmd + '\n');
  return true;
}
