# Completion PIN

Stage 3 extends `origin/sub_testing` at `2b919a6`. No database migration has been applied.

- Requester opens Task Progress and selects **Show completion PIN** during `IN_PROGRESS`, with escrow `HELD` and no active dispute.
- The assigned provider enters the code at handover. Existing GPS verification must still be valid.
- Successful PIN verification permits the existing 100% completion action. It does not change task status or release funds itself.
- Provider completion consumes the proof inside the existing task transaction. Requester must still independently confirm completion before settlement.
- Codes and proofs expire 30 minutes after issue. Five incorrect attempts lock the code until expiry; the requester cannot rotate it early. Refresh status after expiry and request a new code.

## Setup and privacy

Apply `20261129120000_task_completion_pin` only after reviewing the target database and obtaining migration approval. This branch also inherits Quang's earlier schema additions; the shared database previously had 16 migrations while Quang's branch contains 24 before this addition. Do not switch credentials to `quang_testing` or apply only this migration without reconciling those prerequisites.

Configure `TASK_PIN_SECRET` privately with at least 32 characters, or use the existing `JWT_SECRET` if it meets that requirement. All backend instances using the database need the same encryption key. Rotation invalidates existing encrypted codes; do not rotate during active handovers.

PINs are encrypted with AES-256-GCM and task-bound authenticated data. They are never returned to the provider or stored in audit metadata. PIN responses use `Cache-Control: no-store`. Do not log request bodies or share screenshots containing codes.

Existing tasks already awaiting requester confirmation or settlement remain compatible. New provider completion actions require PIN verification. Refund/dispute/settlement rules are unchanged. Existing simulated settlements remain DEMO, not real transfers.

Validation uses isolated in-memory database and Stripe mocks. Shared database migration, browser handover and physical-device testing remain pending; no production or shared database was accessed.
