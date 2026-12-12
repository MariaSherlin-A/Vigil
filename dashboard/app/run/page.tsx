// "Run it on your system": the real steps, in the order they work, with the repo's own scripts.
import Link from 'next/link';
import { Nav, Footer } from '@/components/Chrome';

export const metadata = { title: 'Run it · Vigil' };

const STEPS: { h: string; p: React.ReactNode; code?: string }[] = [
  { h: 'What you need', p: <>QNX Software Development Platform 8.0 with its licence (the <code>qcc</code> toolchain and <code>mkqnximage</code>),
    QEMU for x86_64, Node.js 20 or newer, and Git Bash. The scripts are written for a Windows host; the target is QNX 8.0 on QEMU x86_64.
    No QNX files are in this repository: point the scripts at your own SDP with <code>QNX_SDP</code>.</> },
  { h: '1. Build the QNX programs', p: <>Compiles the target programs, Vigil&apos;s agent and its attack tools with <code>qcc</code> for x86_64.
    Warnings are errors (<code>-Wall -Wextra -Werror</code>).</>, code: '$env:QNX_SDP = "D:\\qnx800"\n.\\build.ps1' },
  { h: '2. Build a QEMU image', p: <>Runs the SDP&apos;s <code>mkqnximage</code> with the programs started at boot (image/snippets). Add
    <code> -SecPol secure -Policy &lt;file&gt;</code> to enforce a security policy, and <code>-Snippets image\brake\snippets</code> for the brake loop.</>,
    code: '.\\image.ps1                       # -> vm\\output\\disk-qemu\n.\\image.ps1 -Snippets image\\brake\\snippets -Vm vm-brake' },
  { h: '3. Boot it', p: <>Starts QEMU in the background and waits for the system. Vigil&apos;s agent listens on 127.0.0.1:5050, reachable from this computer only.</>,
    code: 'bash tools/boot.sh vm' },
  { h: '4. Write or check a contract', p: <><code>vigil init</code> writes a commented starter; <code>vigil check</code> names the line and the fix for every mistake.
    The <Link href="/contract/">contract page</Link> runs the same check in your browser.</>,
    code: 'cd runner; npm install; cd ..\nnode runner/vigil.mjs init my-system.yaml\nnode runner/vigil.mjs check contracts/arm.yaml' },
  { h: '5. Run the attacks', p: <>One live line per attack, a summary table, and the evidence folder: report.json, junit.xml, one kernel trace (.kev) per attack,
    dumper cores, and a timeline per trace for the report viewer. Exit code 0 means every rule held, 1 a finding, 2 a harness error.</>,
    code: 'node runner/vigil.mjs run contracts/arm.yaml --out out/arm --image vm/output/disk-qemu' },
  { h: '6. Read the report', p: <>Drop the report.json (and its .timeline.json files) on the <Link href="/reports/">report viewer</Link>. Nothing is uploaded:
    it opens in your browser. Or build this site locally with your reports in it.</>,
    code: 'cd dashboard; npm install; npm run build; npm start    # http://localhost:3217' },
  { h: '7. Put it in CI', p: <>junit.xml lists each attack as a test case, with findings as failures, so Jenkins, GitLab CI or GitHub Actions show them
    like any failed test. The exit code gates the pipeline.</> },
];

export default function Run() {
  return <>
    <Nav current="/run/" />
    <main id="main" className="page">
      <div className="phead"><span className="k muted">Run it on your system</span>
        <h1>From a QNX image to a report, in seven steps.</h1>
        <p>This is how every report on this site was made. Commands are run from the repository root.</p></div>
      <ol className="runsteps">{STEPS.map((s) => <li key={s.h} className="panel">
        <h2>{s.h}</h2><p>{s.p}</p>{s.code && <pre className="code"><code>{s.code}</code></pre>}</li>)}</ol>

      <section className="panel"><h2>Testing your own system</h2>
        <p>Vigil needs only the name of your real-time loop, its period, and its agent on the target. Add the agent and its tools to your image,
          the same two snippet files the brake loop uses:</p>
        <pre className="code"><code>{`# system_files.custom
bin/agent=@BUILD@/agent
bin/vg_hold=@BUILD@/vg_hold
bin/vg_storm=@BUILD@/vg_storm
bin/vg_probe=@BUILD@/vg_probe
bin/vgctl=@BUILD@/vgctl

# post_start.custom
START_P(agent_t) agent -P 5050 &`}</code></pre>
        <p>Then record a least-privilege policy from your system&apos;s real behaviour with QNX&apos;s <code>secpolgenerate</code>, enforce it, and run the escape attack against it:</p>
        <pre className="code"><code>bash tools/record-target.sh image/brake/snippets vm-brake-open contracts/brake.yaml image/brake/policy/brake-recorded.secpol</code></pre>
        <p className="small muted">The agent is also a resource manager: from the QNX shell, <code>echo &quot;hang joint_sensor 3000&quot; &gt; /dev/vigil</code> runs an attack and
          <code> cat /dev/vigil</code> shows the result.</p></section>

      <section className="panel"><h2>Check Vigil itself</h2>
        <p>The self-test runs the host unit tests, then the arm contract twice: on the image without the fixes (it must find problems, exit 1) and on the
          image with them (every rule must hold, exit 0). The three settings it turns back for the first run are listed in the script.</p>
        <pre className="code"><code>bash tools/selftest.sh</code></pre></section>
    </main>
    <Footer />
  </>;
}
