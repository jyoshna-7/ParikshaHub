# ParikshaHub - Event Contracts and Messaging

## 1. Overview

ParikshaHub uses RabbitMQ for asynchronous processing
and communication between the outbox publisher and
background workers.

The messaging design supports:

- Durable queues
- At-least-once delivery
- Idempotent processing
- Publisher confirmations
- Consumer acknowledgements
- Retry queues
- Dead-letter queues
- Event versioning
- Correlation identifiers

## 2. Event Envelope

Events follow a common envelope structure.

| Field | Description |
|---|---|
| eventId | Unique event identifier |
| eventType | Business event name |
| eventVersion | Event contract version |
| correlationId | Identifier for tracing related operations |
| payload | Event-specific business data |

The currently supported event contract version is 1.

## 3. Implemented Events

### CandidateAllocated

Producer: Allocation Service

Consumer: Admit Card Worker

Purpose: Trigger asynchronous admit card generation
after successful examination seat allocation.

Example:

```json
{
  "eventId": "11111111-1111-4111-8111-111111111111",
  "eventType": "CandidateAllocated",
  "eventVersion": 1,
  "correlationId": "22222222-2222-4222-8222-222222222222",
  "payload": {
    "candidateId": "33333333-3333-4333-8333-333333333333",
    "allocationId": "44444444-4444-4444-8444-444444444444",
    "centreId": "55555555-5555-4555-8555-555555555555",
    "shiftId": "66666666-6666-4666-8666-666666666666"
  }
}
```

The consumer validates the event before processing.

Duplicate events reuse the existing candidate/version
card record.

### AnswerSheetUploaded

Producer: Scan Service

Consumer: Scan Processing Worker

Purpose: Trigger asynchronous processing of an uploaded
answer sheet.

The event identifies the uploaded sheet and its associated
processing information.

The scan worker processes the uploaded content and updates
the persistent answer sheet status.

The exact payload contract is defined in the scan service
and scan worker source files.

## 4. Queue Configuration

| Queue | Purpose |
|---|---|
| admit-card.generate | Admit card generation |
| admit-card.retry | Delayed admit card retries |
| admit-card.dlq | Failed admit card jobs |
| scan.process | Answer sheet processing |
| scan.retry | Delayed scan retries |
| scan.dlq | Failed scan jobs |

Admit card generation supports queue priorities.

Workers use consumer prefetch to limit the number
of outstanding messages per consumer.

## 5. Transactional Outbox

The transactional outbox stores business events alongside
committed application state.

The outbox publisher reads pending events and publishes
them to RabbitMQ.

Outbox states:

- PENDING
- PUBLISHED
- FAILED

Each outbox record maintains event metadata, retry
information and publication status.

The publisher uses broker confirmations before marking
an event as published.

If publication succeeds but the database update fails,
the event may be published again.

Consumers must therefore tolerate duplicate delivery.

## 6. Event Processing Flow

```mermaid
flowchart LR
    A[Business Operation] --> B[Database Transaction]
    B --> C[Business State]
    B --> D[Outbox Event]
    D --> E[Outbox Publisher]
    E --> F[RabbitMQ]
    F --> G[Worker]
    G --> H{Processing Successful?}
    H -->|Yes| I[Commit and Acknowledge]
    H -->|No| J[Retry Queue]
    J --> F
    J -->|Retry Limit Reached| K[Dead Letter Queue]
```

## 7. Idempotency

Exactly-once message delivery is not assumed.

Duplicate protection is implemented using:

- Persistent business identifiers.
- Database uniqueness constraints.
- Transactional state checks.
- Stable object storage keys.
- Existing record detection.

Admit card uniqueness is enforced using the candidate
identifier and card version.

Repeated scan uploads are checked against existing
batch and sheet records.

## 8. Retry and Failure Handling

Failed jobs can be routed to retry queues.

The admit card worker allows a maximum of five
processing attempts.

After the retry limit is reached, the job is routed
to a dead-letter queue.

The admit card retry queue introduces a delay before
redelivery.

The original message is acknowledged only after
successful processing or confirmed retry publication.

If retry publication fails, the original message
can be requeued.

## 9. Worker Crash Recovery

The admit card worker acknowledges messages only
after successful database commit.

If a worker crashes before acknowledgement,
RabbitMQ can redeliver the message.

The restarted worker reuses the persistent card
identity and deterministic object storage key.

Verified recovery test:

- Worker terminated after PDF upload.
- Interrupted database transaction rolled back.
- Unacknowledged message redelivered.
- Original verification token preserved.
- All six admit cards recovered.
- No duplicate card records created.

## 10. Event Versioning

The current implementation uses eventVersion 1.

Consumers validate supported event contracts.

Future event versions should preserve compatibility
with existing consumers where possible.

Recommended evolution strategy:

- Introduce optional fields for compatible changes.
- Use a new version for breaking changes.
- Support multiple versions during migration.
- Route unsupported contracts for investigation.

Complete multi-version compatibility and automated
event evolution tests are pending.

## 11. Observability

Correlation identifiers connect related business
operations and background processing logs.

Worker logs include candidate identifiers, object keys,
processing errors and retry information.

RabbitMQ Management provides visibility into:

- Queue depth
- Active consumers
- Ready messages
- Unacknowledged messages
- Dead-letter queues

Local management URL:

http://localhost:15672

## 12. Current Limitations

- Complete event-driven service data isolation is pending.
- Services currently share PostgreSQL.
- Full distributed tracing is not implemented.
- Comprehensive out-of-order event testing is pending.
- Automated dead-letter replay tooling is pending.
- Production backpressure and load testing are pending.
- Additional business events for notifications, objections,
  result publication and card reissue are not implemented.

The current messaging implementation demonstrates
reliable asynchronous processing and recovery for
the implemented workflows.