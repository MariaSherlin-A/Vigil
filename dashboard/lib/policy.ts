// Server only. Reads the policy that secpolgenerate recorded (image/policy/vigil-recorded.secpol)
// and keeps the rules for Vigil's own four security types.
import fs from 'node:fs';
import path from 'node:path';

export type PolicyRule = { type: string; program: string; attach: string[]; abilities: string[] };

const PROGRAM: Record<string, string> = {
  guardian_t: 'guardian (+ joint_sensor)', arm_ctl_t: 'arm_ctl', vision_ai_t: 'vision_ai (simulated AI)', agent_t: 'agent',
};

export function readPolicy(): { rules: PolicyRule[]; lines: number } | null {
  const file = path.join(process.cwd(), '..', 'image', 'policy', 'vigil-recorded.secpol');
  let text: string;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const rules = Object.keys(PROGRAM).map((type) => {
    const block = (kind: string) => {
      const m = text.match(new RegExp(`${kind} ${type}(?: self:ability)? \\{([^}]*)\\};`));
      return m ? m[1].split('\n').map((s) => s.trim()).filter(Boolean) : [];
    };
    return { type, program: PROGRAM[type], attach: block('allow_attach'), abilities: block('allow') };
  });
  return { rules, lines: text.trimEnd().split('\n').length };
}
