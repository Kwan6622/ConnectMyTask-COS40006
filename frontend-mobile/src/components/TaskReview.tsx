import React, { useEffect, useState } from 'react';
import { Modal, View, Text, TextInput, Pressable, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { api } from '@/services/api';
import { Card } from '@/components/Card';
import { Button } from '@/components/Button';

type Review = { rating: number; comment?: string; createdAt: string };
type Status = { canRate: boolean; hasRated: boolean; reason?: string; rating?: Review };
export function TaskReview({ taskId, autoOpen, onDismiss }: { taskId: string; autoOpen: boolean; onDismiss: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState(false);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setStatus(null); setError(''); setOpen(false); setStars(0); setComment('');
    api.ratings.getMyTaskRatingStatus(taskId).then(r => {
      if (active) { setStatus(r.data); if (autoOpen && r.data.canRate && !r.data.hasRated) setOpen(true); }
    }).catch(() => { if (active) setError('Could not load review. Retry below.'); });
    return () => { active = false; };
  }, [taskId, autoOpen, retry]);
  function dismiss() { setOpen(false); onDismiss(); }
  async function submit() {
    if (stars < 1 || busy) return;
    setBusy(true); setError('');
    try {
      const response = await api.ratings.create({ taskId: Number(taskId), rating: stars, comment: comment.trim() || undefined });
      setStatus({ canRate: false, hasRated: true, rating: response.data });
      dismiss();
    } catch (e) {
      setError((e as { response?: { data?: { message?: string } } }).response?.data?.message || 'Review failed. Please retry.');
      try {
        const response = await api.ratings.getMyTaskRatingStatus(taskId);
        setStatus(response.data);
        if (response.data.hasRated) dismiss();
      } catch { /* Keep the retryable form if status cannot be loaded. */ }
    } finally { setBusy(false); }
  }
  return <Card title="Task review">
    {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    {!status ? <><Text>{error ? 'Review unavailable' : 'Loading review…'}</Text><Button title="Retry" onPress={() => setRetry(n => n + 1)} /></>
      : status.hasRated && status.rating ? <><Text>Your review: {status.rating.rating}/5 stars</Text><Text>{status.rating.comment || 'No written comment.'}</Text><Text>{new Date(status.rating.createdAt).toLocaleDateString()} · Reviews cannot be edited.</Text></>
        : status.canRate ? <Button title="Rate provider" onPress={() => setOpen(true)} /> : <Text>{status.reason}</Text>}
    <Modal visible={open && !status?.hasRated} transparent animationType="slide" onRequestClose={() => { if (!busy) dismiss(); }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'center', backgroundColor: '#0008', padding: 20 }}>
        <ScrollView style={{ flexGrow: 0, backgroundColor: 'white', borderRadius: 16 }} contentContainerStyle={{ padding: 20, gap: 14 }} keyboardShouldPersistTaps="handled">
          <Text style={{ fontSize: 20, fontWeight: '700' }}>Rate your provider</Text>
          {autoOpen ? <Text>Completion confirmed. TEST/DEMO settlement recorded; no Stripe Connect payout was sent.</Text> : null}
          <View style={{ flexDirection: 'row', gap: 12 }}>{[1, 2, 3, 4, 5].map(n => <Pressable key={n} accessibilityRole="button" accessibilityLabel={`${n} stars`} onPress={() => setStars(n)} disabled={busy}><Text style={{ fontSize: 32, color: n <= stars ? '#d97706' : '#64748b' }}>★</Text></Pressable>)}</View>
          <TextInput accessibilityLabel="Optional review comment" placeholder="Comment (optional)" multiline maxLength={500} value={comment} onChangeText={setComment} editable={!busy} style={{ borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, padding: 12, minHeight: 100 }} />
          {error ? <Text accessibilityRole="alert">{error}</Text> : null}
          <Button title={busy ? 'Submitting…' : 'Submit review'} disabled={busy || stars < 1} onPress={() => void submit()} />
          <Button title="Rate later" variant="outline" disabled={busy} onPress={dismiss} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  </Card>;
}
