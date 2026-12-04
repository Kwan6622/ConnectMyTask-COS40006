import { useState } from 'react';
import toast from 'react-hot-toast';
import { api } from '../../services/api';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';

/** Same list as the backend (PROVIDER_CANCEL_REASONS); the first three are on the requester's side. */
export const PROVIDER_CANCEL_REASONS = [
  { code: 'REQUESTER_UNREACHABLE', label: 'Requester cannot be reached', noPenalty: true },
  { code: 'SCOPE_CHANGED', label: 'The job is different from the description', noPenalty: true },
  { code: 'UNSAFE_SITE', label: 'The site is unsafe', noPenalty: true },
  { code: 'PERSONAL_EMERGENCY', label: 'Personal emergency', noPenalty: false },
  { code: 'SCHEDULE_CONFLICT', label: 'Schedule conflict', noPenalty: false },
  { code: 'OTHER', label: 'Other reason', noPenalty: false },
];

/**
 * Lets the assigned provider drop a job before work starts. A reason is required;
 * the deposit is refunded and the task goes back to the other bidders.
 */
export function ProviderCancel({ taskId, onCancelled }: { taskId: string; onCancelled: () => void }) {
  const [open, setOpen] = useState(false);
  const [reasonCode, setReasonCode] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const chosen = PROVIDER_CANCEL_REASONS.find((r) => r.code === reasonCode);
  const noteNeeded = reasonCode === 'OTHER' && note.trim().length < 10;

  async function submit() {
    setBusy(true);
    try {
      const r = await api.tasks.providerCancel(taskId, { reasonCode, note: note.trim() || undefined });
      if (r.data?.penalised) toast.error(r.data.message); else toast.success(r.data?.message || 'Job cancelled');
      setOpen(false);
      onCancelled();
    } catch (e) {
      toast.error((e as { response?: { data?: { message?: string } } }).response?.data?.message || 'Could not cancel the job');
    } finally { setBusy(false); }
  }

  return (
    <>
      <Button variant="outline" className="w-full border-red-200 text-red-700 hover:bg-red-50" onClick={() => setOpen(true)}>
        Cancel this job
      </Button>
      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title="Cancel this job"
        footer={(
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>Keep the job</Button>
            <Button onClick={() => void submit()} disabled={busy || !reasonCode || noteNeeded}>Cancel job</Button>
          </div>
        )}
      >
        <div className="space-y-3 text-sm">
          <p className="text-slate-600">
            The requester gets their deposit back and can pick another provider. Cancelling for your own reasons
            less than 24 hours before the start, or more than twice in 30 days, gives you a warning.
          </p>
          <label className="block font-medium text-slate-800">Reason</label>
          <select value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2">
            <option value="">Choose a reason</option>
            {PROVIDER_CANCEL_REASONS.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
          </select>
          {chosen && (
            <p className={chosen.noPenalty ? 'text-emerald-700' : 'text-amber-700'}>
              {chosen.noPenalty ? 'This reason never costs a warning.' : 'This reason may cost a warning if it is late or frequent.'}
            </p>
          )}
          <label className="block font-medium text-slate-800">Details {reasonCode === 'OTHER' ? '(required)' : '(optional)'}</label>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3}
            className="w-full rounded-lg border border-slate-300 px-3 py-2" placeholder="Explain briefly for the requester" />
        </div>
      </Modal>
    </>
  );
}
