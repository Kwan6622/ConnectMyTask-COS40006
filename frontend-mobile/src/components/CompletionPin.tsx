import React, { useEffect, useState } from 'react';
import { Text, TextInput } from 'react-native';
import { api } from '@/services/api';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';

export function CompletionPin({ taskId, requester, awaitingConfirmation = false, onCompleted }: {
  taskId: string;
  requester: boolean;
  /** The provider already reported the job done; the PIN now confirms it and pays out. */
  awaitingConfirmation?: boolean;
  /** Called when the right PIN closed the task and released the payment. */
  onCompleted?: () => void;
}) {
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
      if (action === 'verify' && r.data?.completed) onCompleted?.();
    } catch (e) {
      setError((e as { response?: { data?: { message?: string } } }).response?.data?.message || 'PIN request failed. Please retry.');
    } finally { setBusy(false); }
  }
  return <Card title="Completion PIN">
    <Text>
      {requester
        ? `${awaitingConfirmation
          ? 'The provider reported the job done. Check the work, then read this PIN to them: the right PIN confirms the job and pays the provider.'
          : 'When the provider finishes, check the work and read this PIN to them in person.'} Not on site? Use Confirm completion instead. If you give no PIN, confirmation or dispute within 24 hours of the provider reporting the job done, the payment is released automatically.`
        : `Ask the requester for the PIN at handover. The right PIN confirms the job and releases your payment at once${awaitingConfirmation ? '.' : ' when you report 100%.'} If the requester does not respond within 24 hours of your report and opens no dispute, you are paid automatically.`}
    </Text>
    <Text>Status: {state.status}</Text>
    {state.pin && requester ? <Text style={{ fontSize: 24, fontWeight: '700' }}>{state.pin}</Text> : null}
    {state.expiresAt ? <Text>Expires: {new Date(state.expiresAt).toLocaleTimeString()}</Text> : null}
    {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    <Button title="Refresh PIN status" disabled={busy} variant="outline" onPress={() => void run('refresh')} />
    {requester ? <Button title="Show completion PIN" disabled={busy || state.status === 'VERIFIED' || state.status === 'LOCKED'} onPress={() => void run('issue')} />
      : <><TextInput accessibilityLabel="Completion PIN" secureTextEntry keyboardType="number-pad" maxLength={6} value={entry} onChangeText={value => setEntry(value.replace(/\D/g, ''))} placeholder="Six-digit PIN" style={{ borderWidth: 1, padding: 12, borderRadius: 8 }} />
        <Button title="Verify PIN" disabled={busy || entry.length !== 6 || state.status === 'LOCKED' || state.status === 'VERIFIED'} onPress={() => void run('verify')} /></>}
  </Card>;
}
