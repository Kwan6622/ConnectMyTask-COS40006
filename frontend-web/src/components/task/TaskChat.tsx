import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { api } from '../../services/api';
import { Button } from '../common/Button';
import { Card } from '../common/Card';

type ChatMessage = { id: number; senderId: number; body: string; createdAt: string; readAt?: string | null; mine: boolean };
type ChatState = {
  canSend: boolean;
  closedReason?: string | null;
  participants?: { requester?: { name?: string } | null; provider?: { name?: string } | null };
  messages: ChatMessage[];
};
type Contact = {
  me?: { sharedPhone: boolean; hasPhone: boolean } | null;
  other?: { name?: string; phone?: string | null; sharedPhone: boolean } | null;
};

const POLL_MS = 5000;
const errorMessage = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { message?: string } } }).response?.data?.message || fallback;

/**
 * In-app chat between the requester and the assigned provider. Phone numbers stay
 * private: a number typed in a message is masked, and each side's phone is shown to
 * the other only after its owner presses "Share my phone".
 */
export function TaskChat({ taskId }: { taskId: string }) {
  const [chat, setChat] = useState<ChatState | null>(null);
  const [contact, setContact] = useState<Contact | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const [m, c] = await Promise.all([api.tasks.getMessages(taskId), api.tasks.getContact(taskId)]);
      setChat(m.data); setContact(c.data); setError('');
    } catch (e) {
      setError(errorMessage(e, 'Chat is unavailable right now.'));
    }
  }, [taskId]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [chat?.messages.length]);

  async function send() {
    const text = draft.trim();
    if (!text) return;
    setSending(true);
    try {
      const r = await api.tasks.sendMessage(taskId, text);
      if (r.data?.masked) toast('Phone numbers are hidden in chat. Use "Share my phone" instead.', { icon: 'ℹ️' });
      setDraft('');
      await load();
    } catch (e) {
      toast.error(errorMessage(e, 'Message not sent'));
    } finally { setSending(false); }
  }

  async function toggleShare() {
    const next = !contact?.me?.sharedPhone;
    try {
      const r = await api.tasks.setPhoneShared(taskId, next);
      setContact(r.data);
      toast.success(next ? 'Your phone number is now visible to the other party' : 'Your phone number is hidden again');
    } catch (e) {
      toast.error(errorMessage(e, 'Could not change phone sharing'));
    }
  }

  const otherName = contact?.other?.name || 'the other party';
  return (
    <Card className="p-6 border-0 shadow-lg">
      <h2 className="text-lg font-bold text-slate-900">Messages</h2>
      <p className="text-xs text-slate-500 mb-3">Talk here without sharing your phone number.</p>

      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 mb-3 text-sm">
        <p className="text-slate-700">
          {contact?.other?.phone
            ? <>Phone of {otherName}: <span className="font-semibold">{contact.other.phone}</span></>
            : <>{otherName}'s phone is private until they share it.</>}
        </p>
        {contact?.me && (
          <Button size="sm" variant="outline" className="mt-2" onClick={() => void toggleShare()}
            disabled={!contact.me.hasPhone && !contact.me.sharedPhone}>
            {contact.me.sharedPhone ? 'Hide my phone' : contact.me.hasPhone ? 'Share my phone' : 'Add a phone in your profile to share it'}
          </Button>
        )}
      </div>

      <div ref={listRef} className="h-64 overflow-y-auto space-y-2 rounded-xl border border-slate-200 p-3 bg-white">
        {error && <p className="text-sm text-red-600">{error}</p>}
        {!error && chat && chat.messages.length === 0 && <p className="text-sm text-slate-500">No messages yet.</p>}
        {chat?.messages.map((m) => (
          <div key={m.id} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${m.mine ? 'bg-primary-600 text-white' : 'bg-slate-100 text-slate-800'}`}>
              <p className="whitespace-pre-wrap break-words">{m.body}</p>
              <p className={`mt-1 text-[10px] ${m.mine ? 'text-white/70' : 'text-slate-500'}`}>
                {new Date(m.createdAt).toLocaleString()}{m.mine && m.readAt ? ' · Seen' : ''}
              </p>
            </div>
          </div>
        ))}
      </div>

      {chat?.canSend ? (
        <div className="mt-3 flex gap-2">
          <textarea
            value={draft}
            maxLength={1000}
            rows={2}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }}
            placeholder="Write a message (Enter to send)"
            className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <Button onClick={() => void send()} disabled={sending || !draft.trim()}>Send</Button>
        </div>
      ) : (
        chat?.closedReason && <p className="mt-3 text-xs text-slate-500">{chat.closedReason}</p>
      )}
    </Card>
  );
}
