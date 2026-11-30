# Stage 4: task ratings and reviews

Base: `origin/sub_testing` at `2b919a61be0f7dbfefaf0618470a84286e58e5b4`.
Branch: `feat/task-rating-review`.

## Changed files (12)

- `src/modules/ratings/service.js`
- `src/modules/ratings/repository.js`
- `src/modules/ratings/ratings.test.js`
- `src/modules/reviews/service.js`
- `frontend-web/src/pages/TaskDetailPage.tsx`
- `frontend-web/src/pages/TaskProgressPage.tsx`
- `frontend-mobile/src/app/task-detail.tsx`
- `frontend-mobile/src/app/task-progress.tsx`
- `frontend-mobile/src/components/TaskReview.tsx`
- `test_folder/requester.flow.test.js`
- `test_folder/support/platformHarness.js`
- `docs/task-rating-review.md`

## Behaviour

- Reuses Quang's `Rating` model, routes, validation, task transaction lock and Web review modal.
- Successful requester confirmation/settlement opens the rating prompt from Web/Mobile Task Details. Pending settlement does not prompt.
- Requesters choose 1–5 stars and may add a comment (maximum 500 characters), or dismiss and return later.
- Eligibility and saved reviews come from the backend, independent of browser/device storage. Submitted reviews replace the form and cannot be edited.
- Rating errors are separate from completion/settlement and cannot reverse a payment.

## Backend safeguards

- Only the task requester may rate the assigned provider; self-rating and arbitrary targets are rejected.
- Requires task `PAID`, escrow/payment `RELEASED`, and a successful matching release record, with no successful refund.
- Task row locking serializes submissions; provider row locking serializes aggregate updates across tasks. Insert and aggregate update share one transaction.
- Existing per-direction unique constraint is retained; duplicate review checks cover the entire task and database conflicts return HTTP 409.
- Legacy `/reviews` creation returns HTTP 410. No rating update/delete endpoints exist.
- Public rating authors omit email. Stage 2 public profiles remain compatible because they read the same `Rating` records.

## Database and configuration

No schema migration or new environment variable is required. No shared database was accessed or modified. Existing deployments still need the base branch's schema; this work does not reconcile unrelated database drift or switch between `quang_testing` and `connectmytask_test`.

## Verification

- `node --test src/modules/ratings/ratings.test.js src/modules/payments/escrow.test.js src/modules/payments/platformFee.test.js`: 27 PASS.
- `node --test --test-name-pattern='R8' test_folder/requester.flow.test.js`: 4 PASS; real HTTP routes with mocked persistence/Stripe.
- Web `npm run build`: PASS.
- Mobile `tsc --noEmit` and ESLint on the three touched Mobile files: PASS.
- Concurrent submissions are tested with a serialized transaction mock, not a live PostgreSQL concurrency test.

Manual verification remains: complete a task in an authorized isolated TEST environment, dismiss/reopen the prompt, submit from Web/Mobile, reload or sign in on another device, and check provider profile averages. Physical iPhone UI and live PostgreSQL concurrency were not tested. Validation above was recorded before finalization.
