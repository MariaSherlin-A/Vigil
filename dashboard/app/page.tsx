import Dashboard from '@/components/Dashboard';
import { readPolicy } from '@/lib/policy';

export const dynamic = 'force-dynamic';

export default function Page() {
  return <Dashboard policy={readPolicy()} />;
}
