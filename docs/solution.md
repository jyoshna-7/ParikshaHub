# ParikshaHub - Solution and Architecture

## 1. Problem Understanding

The Saptagiri State Recruitment Board conducts examinations
for approximately 900,000 applicants across 450 centres
in 30 districts.

The major engineering challenges are:

- Duplicate examination fee payments.
- Examination centre capacity violations.
- Accessibility-aware candidate allocation.
- Reliable background admit card generation.
- Interrupted and duplicate answer sheet uploads.
- Revised answer keys and consistent scoring.
- High traffic during admit card and result releases.
- Recovery from service and worker failures.

The implementation prioritises correctness and recovery
over visual complexity.

## 2. Derived Requirements

| Requirement | Implementation |
|---|---|
| Prevent duplicate payments | Idempotency keys and database constraints |
| Protect payment callbacks | HMAC signature validation |
| Prevent seat overbooking | Transactions and row-level locking |
| Respect district preferences | Ordered preference evaluation |
| Support accessibility | Ground-floor and scribe capacity checks |
| Generate admit cards asynchronously | RabbitMQ and background worker |
| Recover interrupted jobs | Persistent records and message redelivery |
| Prevent duplicate admit cards | Candidate/version uniqueness |
| Resume scan uploads | Persistent batch and sheet tracking |
| Prevent duplicate scans | Duplicate detection and database constraints |
| Support revised answer keys | Versioned answer key records |
| Explain marks changes | Versioned scoring history and explanations |

## 3. Architecture

```mermaid
flowchart TD
    UI[React Candidate and Admin Portal]

    UI --> CS[Candidate Service]
    UI --> PS[Payment Service]
    UI --> AS[Allocation Service]
    UI --> ACS[Admit Card Service]
    UI --> SS[Scan Service]
    UI --> RS[Scoring Service]

    CS --> DB[(PostgreSQL)]
    PS --> DB
    AS --> DB
    ACS --> DB
    SS --> DB
    RS --> DB

    AS --> OB[Transactional Outbox]
    SS --> OB

    OB --> OP[Outbox Publisher]
    OP --> MQ[RabbitMQ]

    MQ --> AW[Admit Card Worker]
    MQ --> SW[Scan Worker]

    AW --> DB
    SW --> DB

    AW --> S3[(SeaweedFS Object Storage)]
    SW --> S3
    SS --> S3
    ACS --> S3

    MQ --> RQ[Retry Queues]
    MQ --> DLQ[Dead Letter Queues]
```

Redis is provisioned as infrastructure for future caching
and high-volume read workloads. Independent cached read
models are not complete in the current implementation.

## 4. Service Boundaries

| Service | Responsibility |
|---|---|
| Candidate Service | Registration and candidate preferences |
| Payment Service | Fee initiation, waiver and callback processing |
| Allocation Service | Centres, shifts and candidate allocation |
| Admit Card Service | Card status, downloads and QR verification |
| Scan Service | Batch creation, upload and resume operations |
| Scoring Service | Answer keys, scoring, normalisation and merit lists |

Background components:

- Outbox Publisher: publishes committed database events.
- Admit Card Worker: generates and stores PDF admit cards.
- Scan Worker: processes uploaded answer sheet content.

These components run as independent processes.

The current implementation uses a shared PostgreSQL
database. Full database ownership and event-only data
exchange between services remain architectural gaps.

## 5. Engineering Decisions

### ADR-01: PostgreSQL and Drizzle ORM

PostgreSQL was selected for transactional consistency,
unique constraints, foreign keys and row-level locking.

Drizzle provides typed database operations and migrations.

Trade-off: relational constraints simplify correctness,
but the shared database introduces service coupling.

### ADR-02: RabbitMQ

RabbitMQ was selected for asynchronous job delivery,
consumer acknowledgements, durable queues, priorities,
retry routing and dead-letter handling.

Workers can consume independently from the broker.

Trade-off: consumers must tolerate duplicate delivery.
Exactly-once message delivery is not assumed.

### ADR-03: Transactional Outbox

Allocation and scan ingestion write their state changes
and corresponding outbox records in a database transaction.

A separate publisher delivers committed events to RabbitMQ.

Publisher confirms reduce the risk of losing events during
broker communication.

Duplicate publication remains possible, so consumers
must process messages idempotently.

### ADR-04: Object Storage

SeaweedFS provides an S3-compatible storage interface.

PDFs and uploaded scan files are stored outside PostgreSQL.
The database maintains object references and metadata.

Stable object keys allow interrupted admit card generation
to reuse the same storage location.

### ADR-05: Simple Frontend

React and Vite provide a functional candidate portal
and administration dashboard.

Development effort prioritises backend correctness,
failure recovery and testable workflows rather than
decorative interface complexity.

## 6. Payment Reliability

Payment initiation uses a unique idempotency key.

Duplicate initiation requests return the existing payment
instead of creating another payment record.

Payment callbacks are validated using an HMAC signature.

Supported payment states:

- PENDING
- PAID
- FAILED
- WAIVED

Duplicate successful callbacks are handled without
creating additional payment records.

Late failure callbacks cannot overwrite a successful payment.

Eligible candidates receive a full fee waiver.

The implementation protects internal payment state.
Complete reconciliation between gateway status queries
and callbacks remains pending.

## 7. Allocation Strategy

The allocation service evaluates candidate district
preferences in their specified order.

Only candidates with successful or waived payments
are eligible.

The allocation transaction:

1. Locks the candidate record.
2. Checks for an existing allocation.
3. Validates payment eligibility.
4. Searches preferred districts.
5. Locks the selected examination shift.
6. Checks available capacity.
7. Checks accessibility requirements.
8. Creates the allocation and outbox event atomically.

Database uniqueness prevents multiple allocations
for the same candidate.

Concurrent allocation tests demonstrated that shift
capacity was not exceeded.

The current implementation allocates candidates
individually. A deterministic bulk scheduler ordered
by application time is not yet implemented.

## 8. Admit Card Generation and Recovery

```mermaid
sequenceDiagram
    participant A as Allocation Service
    participant D as PostgreSQL
    participant O as Outbox Publisher
    participant Q as RabbitMQ
    participant W as Admit Card Worker
    participant S as Object Storage

    A->>D: Commit allocation and outbox event
    O->>D: Read pending event
    O->>Q: Publish CandidateAllocated
    Q->>W: Deliver event
    W->>D: Create or reuse card record
    W->>S: Upload PDF using stable object key
    W->>D: Commit GENERATED status
    W->>Q: Acknowledge message
```

Each admit card has a persistent candidate/version
identity and verification token.

The worker generates a PDF containing candidate details,
centre, examination shift and a QR verification code.

A controlled crash test terminates the worker after
PDF upload but before database commit.

The interrupted transaction rolls back. RabbitMQ
redelivers the unacknowledged message.

The restarted worker reuses the existing card record,
verification token and object key.

Verified recovery results:

- Six test candidates.
- Six generated admit cards.
- Zero missing cards.
- Zero duplicate card records.
- Original verification token preserved.

## 9. Scan Upload and Resume

A scanning hub creates a batch with an expected
number of answer sheets.

Each uploaded sheet is tracked persistently.

The hub can query missing sheet numbers and resume
an interrupted upload without restarting the entire batch.

Repeated batch creation and duplicate sheet uploads
are handled without creating additional logical sheets.

The scan worker processes generated answer sheet data
asynchronously.

The current simulator uses generated structured answer
data rather than a production optical mark recognition
pipeline.

## 10. Scoring and Normalisation

The scoring rules are:

- Correct answer: +1
- Incorrect answer: -0.25
- Unanswered question: 0
- Dropped question: +1 for every candidate

Multiple accepted answers are supported.

Normalisation follows the specified relationship:

    Normalised marks =
    ((Raw marks - Shift mean) / Shift standard deviation)
    * Overall standard deviation + Overall mean

Normalised marks are rounded to two decimal places.

Answer keys and results are versioned.

When a revised key is introduced, affected answer sheets
are scored again and normalisation is recomputed.

Previous results remain available in scoring history.

Candidate explanations record changes introduced by
the revised answer key.

Scoring currently runs through the scoring service.
A separate crash-recoverable scoring worker is pending.

## 11. Conflicts and Open Questions

| Issue | Decision |
|---|---|
| Duplicate or late payment callbacks | Preserve successful payment state |
| Concurrent requests for the final seat | Use transactional row locks |
| Crash between PDF upload and database commit | Reuse stable object identity |
| Interrupted scanning uploads | Resume only missing sheets |
| Revised answer keys | Preserve versioned scoring history |
| Complex interface versus backend reliability | Prioritise functional workflows |
| Large-scale requirements versus development time | Validate small-scale invariants first |

Remaining design questions include payment reconciliation,
allocation fairness at full scale, publication coordination,
notification delivery guarantees and independent read models.

## 12. Scenario Coverage

| Scenario | Status |
|---|---|
| 1 - Payment reliability | Partial: demo checks passed |
| 2 - Bulk allocation | Partial: small-scale capacity checks passed |
| 3 - Centre cancellation | Pending |
| 4 - Worker crash recovery | Partial: six-candidate recovery passed |
| 5 - Photo update and card reissue | Pending |
| 6 - Concurrent admit card downloads | Load testing pending |
| 7 - Resumable scan uploads | Demo checks passed |
| 8 - Manual sheet review | Incomplete |
| 9 - Objections and refunds | Pending |
| 10 - Revised answer key | Demo checks passed |
| 11 - Scoring worker recovery | Pending |
| 12 - Scheduled result publication | Pending |
| 13 - Notification reliability | Pending |
| 14 - Corrected result revision | Pending |
| 15 - Offline attendance | Pending |
| 16 - Corrupt sheet isolation | Incomplete |
| 17 - Event version compatibility | Incomplete |
| 18 - Merit list rebuilding | Pending |

## 13. Testing Evidence

The combined scenario runner was executed successfully
on 5 December 2026.

    Total scenarios: 5
    Passed: 5
    Failed: 0
    Duration: 15.57 seconds

Verified behaviours include:

- Payment idempotency and duplicate callbacks.
- Concurrent allocation without seat overbooking.
- Accessibility-aware allocation.
- Transactional outbox event uniqueness.
- Worker termination and restart recovery.
- Admit card PDF and QR verification.
- Resumable and duplicate scan uploads.
- Revised answer keys and scoring history.
- Merit list ordering.

These are functional demonstration results and do not
establish correctness at the full production scale.

## 14. Known Limitations

- Shared database instead of isolated service databases.
- Full-scale deterministic allocation is incomplete.
- Gateway status reconciliation is incomplete.
- Dedicated load and property-based tests are pending.
- Scenario 2 consumes unused test districts.
- Test executions create persistent demo records.
- Full authentication and authorisation are pending.
- Independent result read models are incomplete.
- Notification and department simulators are pending.
- Container-only fresh-clone startup is incomplete.
- Public deployment is pending.

## 15. Engineering Approach and Validation

The development approach focused on understanding business
requirements, implementing reliable workflows and validating
system behaviour under normal and failure conditions.

Practical engineering activities included:

- Designing service responsibilities and database schemas.
- Implementing and testing REST API workflows.
- Validating database constraints and transaction consistency.
- Troubleshooting service and infrastructure issues.
- Testing concurrent allocation and duplicate prevention.
- Verifying asynchronous processing and message delivery.
- Executing controlled worker crash and recovery experiments.
- Validating scoring accuracy and result versioning.

AI assistance was used during development, including code
generation and debugging. Implemented workflows were
validated through practical testing and scenario execution.

## 16. Conclusion

ParikshaHub demonstrates the core examination workflows
with transactional consistency, asynchronous processing,
duplicate protection and worker recovery.

The current submission is a functional prototype.
Further work is required before production deployment
at the scale specified in the assessment.