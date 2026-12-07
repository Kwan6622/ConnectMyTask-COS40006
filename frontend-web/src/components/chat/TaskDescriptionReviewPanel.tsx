import React from 'react';
import { Button } from '../common/Button';

export interface TaskDescriptionFeedback {
  isVague: boolean;
  feedback: string;
  suggestedDescription: string;
}

export type TaskDescriptionReviewState =
  | { key: string; status: 'loading' }
  | { key: string; status: 'clear' }
  | { key: string; status: 'error'; message: string }
  | {
      key: string;
      status: 'vague';
      feedback: TaskDescriptionFeedback;
      suggestedDescription: string;
    };

interface TaskDescriptionReviewPanelProps {
  review: TaskDescriptionReviewState | null;
  onDismiss: () => void;
  onContinueWithoutReview: () => void;
  onPostOriginal: () => void;
  onSuggestionChange: (description: string) => void;
  onApplySuggestion: () => void;
}

export const TaskDescriptionReviewPanel: React.FC<TaskDescriptionReviewPanelProps> = ({
  review,
  onDismiss,
  onContinueWithoutReview,
  onPostOriginal,
  onSuggestionChange,
  onApplySuggestion,
}) => {
  if (!review) return null;

  if (review.status === 'loading') {
    return (
      <p className="mt-3 text-sm text-blue-700" role="status" aria-live="polite">
        Checking your description…
      </p>
    );
  }

  if (review.status === 'clear') {
    return (
      <p className="mt-3 text-sm text-green-700" role="status" aria-live="polite">
        Your description looks clear.
        <button type="button" className="ml-2 underline" onClick={onDismiss}>
          Dismiss
        </button>
      </p>
    );
  }

  if (review.status === 'error') {
    return (
      <p className="mt-3 text-sm text-amber-800" role="status" aria-live="polite">
        Description review is unavailable. You can continue posting. ({review.message})
        <button type="button" className="ml-2 underline" onClick={onContinueWithoutReview}>
          Continue without review
        </button>
      </p>
    );
  }

  return (
    <section className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-4" aria-live="polite">
      <h3 className="font-semibold text-amber-950">Your task may need more detail</h3>
      <p className="mt-1 text-sm text-amber-900">{review.feedback.feedback}</p>
      <label className="mt-3 block text-sm font-medium text-slate-700">
        Suggested wording (edit the placeholders to match your task)
        <textarea
          className="mt-2 min-h-32 w-full resize-y rounded-xl border border-slate-300 bg-white p-3 font-normal text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
          value={review.suggestedDescription}
          onChange={(event) => onSuggestionChange(event.target.value)}
        />
      </label>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={onApplySuggestion}>
          Use suggestion
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onDismiss}>
          Keep editing
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onPostOriginal}>
          Post as written
        </Button>
      </div>
    </section>
  );
};
