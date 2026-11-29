import React, { useEffect, useState } from 'react';
import { Text, TextInput } from 'react-native';
import { api } from '@/services/api';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';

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
  return <Card title="Completion PIN">
    <Text>Verify at handover before marking work completed. Requester confirmation is still required afterward.</Text>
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
