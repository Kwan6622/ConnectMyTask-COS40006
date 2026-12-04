import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api';
import { formatDateTime } from '../../utils';
import { Card } from '../common/Card';

type ScheduleItem = {
  taskId: number;
  title: string;
  status: string;
  location?: string;
  estimatedHours: number;
  startsAt: string | null;
  endsAt: string | null;
  gapBeforeMinutes?: number;
  travelMinutes?: number;
  tightSchedule?: boolean;
};

/**
 * The provider's held jobs in start order, with the free time between them, so they
 * can plan a realistic day. `compact` is the short version shown under the bid form.
 */
export function ProviderSchedule({ compact = false }: { compact?: boolean }) {
  const [data, setData] = useState<{ items: ScheduleItem[]; totalHours: number } | null>(null);
  useEffect(() => {
    let active = true;
    api.tasks.getProviderSchedule().then((r) => { if (active) setData(r.data); }).catch(() => { if (active) setData(null); });
    return () => { active = false; };
  }, []);

  if (!data) return null;
  if (compact) {
    if (!data.items.length) return <p className="text-xs text-emerald-700">You have no other jobs booked: any time before the deadline works.</p>;
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
        <p className="font-semibold mb-1">Your booked jobs (avoid these times)</p>
        <ul className="space-y-0.5">
          {data.items.map((item) => (
            <li key={item.taskId}>
              {item.startsAt ? `${formatDateTime(item.startsAt)} → ${formatDateTime(item.endsAt as string)}` : 'No start time'} · {item.title}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <Card className="p-6 border-0 shadow-lg">
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-xl font-bold text-slate-900">My Schedule</h2>
        <span className="text-sm text-slate-500">{data.items.length} job(s) · about {data.totalHours} h of work</span>
      </div>
      <p className="text-xs text-slate-500 mb-4">One job at a time: finish (report 100%) the job in progress before checking in at the next.</p>
      {data.items.length === 0 ? (
        <p className="text-slate-600">Nothing booked yet.</p>
      ) : (
        <ol className="space-y-3">
          {data.items.map((item) => (
            <li key={item.taskId}>
              {item.tightSchedule && (
                <p className="mb-1 text-xs font-semibold text-amber-700">
                  Only {item.gapBeforeMinutes} min after the previous job, but about {item.travelMinutes} min of travel is needed.
                </p>
              )}
              {!item.tightSchedule && item.gapBeforeMinutes != null && (
                <p className="mb-1 text-xs text-slate-500">{Math.round(item.gapBeforeMinutes)} min free before this job (about {item.travelMinutes} min travel).</p>
              )}
              <div className={`rounded-xl border p-3 ${item.status === 'IN_PROGRESS' ? 'border-indigo-300 bg-indigo-50' : 'border-slate-200'}`}>
                <Link to={`/tasks/${item.taskId}/progress`} className="font-semibold text-slate-900 hover:text-indigo-600">{item.title}</Link>
                <p className="text-sm text-slate-600">
                  {item.startsAt ? `${formatDateTime(item.startsAt)} → ${formatDateTime(item.endsAt as string)}` : 'No planned start'} · about {item.estimatedHours} h
                  {item.status === 'IN_PROGRESS' ? ' · in progress' : ''}
                </p>
                {item.location && <p className="text-xs text-slate-500">{item.location}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
