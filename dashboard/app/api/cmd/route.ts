// Send one whitelisted command to the agent (see COMMAND in lib/agent.ts).
import { send, COMMAND } from '@/lib/agent';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  let cmd = '';
  try { cmd = String((await req.json()).cmd ?? ''); } catch {}
  if (!COMMAND.test(cmd)) return Response.json({ ok: false, error: 'unknown command' }, { status: 400 });
  return send(cmd) ? Response.json({ ok: true }) : Response.json({ ok: false, error: 'agent not connected' }, { status: 503 });
}
