import { useState } from 'react';
import toast from 'react-hot-toast';
import { api } from '../../services/api';
import type { DisputeReviewPayload } from '../../services/api';
import { formatVnd } from '../../utils';
import { Button } from '../common/Button';

// Same defaults as src/modules/tasks/disputeSettlement.js.
const SEVERITIES = [
  { value: 'MINOR', label: 'Minor', percent: 25, hint: 'Small defect; job mostly done as agreed', warn: false },
  { value: 'MODERATE', label: 'Moderate', percent: 50, hint: 'Clear problem; about half the value lost', warn: true },
  { value: 'SERIOUS', label: 'Serious', percent: 75, hint: 'Most of the job not done or badly done', warn: true },
  { value: 'CRITICAL', label: 'Critical', percent: 100, hint: 'Nothing usable delivered, or finished work left unpaid', warn: true },
] as const;
type Severity = (typeof SEVERITIES)[number]['value'];

export type AdminDispute = {
  id: number;
  taskId: number;
  openedById: number;
  status: string;
  task?: {
    title?: string;
    escrowAmount?: number | null;
    escrowStatus?: string;
    createdById?: number;
    assignedProviderId?: number | null;
    createdBy?: { name?: string; warningCount?: number } | null;
    assignedProvider?: { name?: string; warningCount?: number } | null;
  } | null;
};

/**
 * Admin decision on a dispute: is the complaint valid, how serious was it (sets the
 * compensation %, editable), and should the party at fault get a warning.
 */
export function DisputeSettlement({ dispute, onDone }: { dispute: AdminDispute; onDone: () => void }) {
  const task = dispute.task || {};
  const openerIsRequester = dispute.openedById === task.createdById;
  const opener = openerIsRequester ? 'Requester' : 'Provider';
  const other = openerIsRequester ? 'Provider' : 'Requester';
  const otherUser = openerIsRequester ? task.assignedProvider : task.createdBy;
  const openerUser = openerIsRequester ? task.createdBy : task.assignedProvider;

  const [finding, setFinding] = useState<'VALID' | 'INVALID'>('VALID');
  const [severity, setSeverity] = useState<Severity>('MODERATE');
  const [percent, setPercent] = useState(50);
  const [warn, setWarn] = useState(true);
  const [resolution, setResolution] = useState('');
  const [busy, setBusy] = useState(false);

  const pickSeverity = (value: Severity) => {
    const s = SEVERITIES.find((x) => x.value === value)!;
    setSeverity(value);
    setPercent(s.percent);
    setWarn(s.warn);
  };
  const pickFinding = (value: 'VALID' | 'INVALID') => {
    setFinding(value);
    setWarn(value === 'INVALID' ? true : SEVERITIES.find((x) => x.value === severity)!.warn);
  };

  const price = Number(task.escrowAmount || 0);
  const funded = ['HELD', 'FROZEN'].includes(String(task.escrowStatus));
  const providerPercent = openerIsRequester ? 100 - percent : percent;
  const warnTarget = finding === 'VALID' ? other : opener;
  const warnTargetUser = finding === 'VALID' ? otherUser : openerUser;

  const submit = async () => {
    if (resolution.trim().length < 5) {
      toast.error('Explain the decision (at least 5 characters)');
      return;
    }
    const summary = finding === 'INVALID'
      ? `Mark the complaint as false?${warn ? ` ${opener} gets a warning.` : ''} The task resumes.`
      : `Provider gets ${providerPercent}% and the requester is refunded ${100 - providerPercent}%.${warn ? ` ${other} gets a warning.` : ''}`;
    if (!window.confirm(`${summary}\nThis cannot be undone.`)) return;
    const body: DisputeReviewPayload = {
      action: 'SETTLE',
      finding,
      resolution: resolution.trim(),
      warnAtFault: warn,
      ...(finding === 'VALID' ? { severity, compensationPercent: percent } : {}),
    };
    setBusy(true);
    try {
      await api.admin.reviewDispute(dispute.taskId, dispute.id, body);
      toast.success('Dispute settled');
      onDone();
    } catch (error) {
      toast.error((error as { response?: { data?: { message?: string } } }).response?.data?.message || 'Could not settle the dispute');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 space-y-3 rounded-lg border border-indigo-100 bg-indigo-50/40 p-3 text-sm">
      <p className="font-semibold text-gray-900">Settle · complaint by the {opener.toLowerCase()} ({openerUser?.name || '-'})</p>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={finding === 'VALID' ? 'default' : 'outline'} onClick={() => pickFinding('VALID')}>Complaint is valid</Button>
        <Button size="sm" variant={finding === 'INVALID' ? 'danger' : 'outline'} onClick={() => pickFinding('INVALID')}>Complaint is false</Button>
      </div>

      {finding === 'VALID' && (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            {SEVERITIES.map((s) => (
              <button
                key={s.value}
                type="button"
                onClick={() => pickSeverity(s.value)}
                className={`rounded-lg border p-2 text-left ${severity === s.value ? 'border-indigo-500 bg-white' : 'border-gray-200 bg-white/60'}`}
              >
                <span className="font-semibold">{s.label} · {s.percent}%</span>
                <span className="block text-xs text-gray-500">{s.hint}</span>
              </button>
            ))}
          </div>
          <label className="block">
            <span className="text-xs text-gray-600">Compensation for the {opener.toLowerCase()} (% of the agreed price)</span>
            <input
              type="number"
              min={0}
              max={100}
              value={percent}
              onChange={(e) => setPercent(Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))))}
              className="mt-1 w-28 rounded-md border border-gray-300 px-2 py-1"
            />
          </label>
          <p className="text-xs text-gray-700">
            {funded && price > 0
              ? <>Provider: <b>{providerPercent}%</b> ({formatVnd(Math.round(price * providerPercent / 100))} before platform fee) · Requester refund: <b>{100 - providerPercent}%</b> ({formatVnd(Math.round(price * (100 - providerPercent) / 100))})</>
              : 'No deposit is held, so no money moves: the task is cancelled.'}
          </p>
        </>
      )}
      {finding === 'INVALID' && <p className="text-xs text-gray-700">No compensation. The task goes back to where it stopped and the deposit stays held.</p>}

      <label className="flex items-center gap-2 text-xs text-gray-700">
        <input type="checkbox" checked={warn} onChange={(e) => setWarn(e.target.checked)} />
        Give the {warnTarget.toLowerCase()} ({warnTargetUser?.name || '-'}, {warnTargetUser?.warningCount ?? 0}/3 warnings) a warning
      </label>

      <textarea
        value={resolution}
        onChange={(e) => setResolution(e.target.value)}
        maxLength={2000}
        rows={2}
        placeholder="Decision and evidence (sent to both sides)"
        className="w-full rounded-md border border-gray-300 px-2 py-1"
      />
      <Button size="sm" isLoading={busy} onClick={() => void submit()}>Settle dispute</Button>
    </div>
  );
}
