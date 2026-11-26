// Server-sent events: the agent's live JSON, line by line, plus connection status.
import { subscribe } from '@/lib/agent';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request) {
  const enc = new TextEncoder();
  let stop = () => {};
  const stream = new ReadableStream({
    start(ctl) {
      const put = (event: string, data: string) => {
        try { ctl.enqueue(enc.encode(`event: ${event}\ndata: ${data}\n\n`)); } catch { stop(); }
      };
      const off = subscribe((l) => put('line', l), (up) => put('status', up ? 'up' : 'down'));
      const ping = setInterval(() => put('ping', '1'), 15000);
      stop = () => { off(); clearInterval(ping); };
      req.signal.addEventListener('abort', () => { stop(); try { ctl.close(); } catch {} });
    },
    cancel() { stop(); },
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' },
  });
}
