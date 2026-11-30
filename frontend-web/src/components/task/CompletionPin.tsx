import { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { Button } from '../common/Button';
import { Card } from '../common/Card';

export function CompletionPin({ taskId, requester }: { taskId: string; requester: boolean }) {
  const [state, setState] = useState<{ status: string; pin?: string; expiresAt?: string }>({ status: 'Loading' });
  const [entry, setEntry] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setState({ status: 'Loading' }); setEntry(''); setError('');
    api.tasks.pinStatus(taskId).then(r => { if (active) setState(r.data); })
      .catch(() => { if (active) setError('PIN status unavailable. Try Refresh.'); });
    return () => { active = false; };
  }, [taskId]);
  async function run(action: 'refresh' | 'issue' | 'verify') {
    setBusy(true); setError('');
    try {
      const r = await (action === 'issue' ? api.tasks.issuePin(taskId) : action === 'verify' ? api.tasks.verifyPin(taskId, entry) : api.tasks.pinStatus(taskId));
      setState(r.data); setEntry('');
    } catch (e) {
      setError((e as { response?: { data?: { message?: string } } }).response?.data?.message || 'PIN request failed. Please retry.');
    } finally { setBusy(false); }
  }
  return <Card><h2 className="font-bold">Completion PIN</h2>
    <p>Verify at handover before marking work completed. Requester confirmation is still required afterward.</p>
    <p>Status: {state.status}</p>
    {state.pin && requester && <p className="text-2xl font-bold tracking-widest">{state.pin}</p>}
    {state.expiresAt && <p>Expires: {new Date(state.expiresAt).toLocaleTimeString()}</p>}
    {error && <p role="alert" className="text-red-600">{error}</p>}
    <div className="flex gap-2 flex-wrap mt-3">
      <Button disabled={busy} variant="outline" onClick={() => void run('refresh')}>Refresh</Button>
      {requester ? <Button disabled={busy || state.status === 'VERIFIED' || state.status === 'LOCKED'} onClick={() => void run('issue')}>Show completion PIN</Button>
        : <><input aria-label="Completion PIN" type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={entry} onChange={e => setEntry(e.target.value.replace(/\D/g, ''))} className="border rounded p-2" />
          <Button disabled={busy || entry.length !== 6 || state.status === 'LOCKED' || state.status === 'VERIFIED'} onClick={() => void run('verify')}>Verify PIN</Button></>}
    </div>
  </Card>;
}
