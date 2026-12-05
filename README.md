# ParikshaHub

An event-driven examination and recruitment management platform
for the fictional Saptagiri State Recruitment Board.

Developed as part of the Algohire Technologies Full Stack
Software Engineer take-home assessment.

## Project Overview

ParikshaHub manages the examination lifecycle from candidate
registration to scoring and merit list generation.

The implementation prioritises data consistency, payment
idempotency, seat capacity protection, asynchronous processing,
worker crash recovery and versioned scoring.

## Implemented Features

### Candidate Portal

- Candidate registration and district preferences
- Examination fee payment and fee waiver
- Exam centre and shift allocation
- Accessibility-aware seat allocation
- PDF admit card generation and download
- Public QR code verification
- Examination results and scoring history

### Admin Dashboard

- Examination centre and shift management
- Resumable answer sheet batch uploads
- Duplicate scan prevention
- Versioned answer key management
- Revised scoring and normalisation
- Merit list generation
- System status monitoring interface

## Technology Stack

| Component | Technology |
|---|---|
| Frontend | React, Vite, TypeScript |
| Backend | Node.js, Express, TypeScript |
| Database | PostgreSQL |
| ORM | Drizzle ORM |
| Cache infrastructure | Redis |
| Message Broker | RabbitMQ |
| Object Storage | SeaweedFS (S3-compatible) |
| PDF Generation | PDFKit |
| QR Verification | QRCode |
| Infrastructure | Docker Compose |
| Validation | Zod |

## Architecture

The platform contains six backend services and three
background processing components.

| Service | Port |
|---|---|
| Candidate Service | 3001 |
| Payment Service | 3002 |
| Allocation Service | 3003 |
| Admit Card Service | 3004 |
| Scan Service | 3005 |
| Scoring Service | 3006 |
| React Frontend | 5173 |

Background processing components:

- Transactional Outbox Publisher
- Admit Card Worker
- Scan Processing Worker

Allocation and scan ingestion publish events through a
transactional outbox. RabbitMQ delivers asynchronous jobs
to workers with retry and dead-letter queues.

Admit card PDFs and scan files are stored in S3-compatible
object storage.

## Project Structure

```text
Parikshahub/
├── services/
├── workers/
├── shared/
├── frontend/
├── simulators/
├── scenarios/
├── scripts/
├── drizzle/
├── config/
├── tests/
├── docs/
├── docker-compose.yml
├── package.json
└── README.md
```

## Local Setup

### Prerequisites

- Node.js with support for the --import option
- npm
- Docker Desktop or Docker Engine with Compose
- Git

### Install Dependencies

From the repository root:

```bash
npm ci
```

### Start the Platform

```bash
npm run dev
```

The startup script:

1. Creates local configuration if missing.
2. Starts Docker infrastructure.
3. Waits for infrastructure ports.
4. Applies database migrations.
5. Starts backend services.
6. Starts background workers.
7. Starts the React frontend.

The startup command has been verified on the development
environment. A completely fresh installation has not yet
been independently verified.

### Local URLs

- Frontend: http://localhost:5173
- RabbitMQ Management: http://localhost:15672
- Candidate API: http://localhost:3001
- Payment API: http://localhost:3002
- Allocation API: http://localhost:3003
- Admit Card API: http://localhost:3004
- Scan API: http://localhost:3005
- Scoring API: http://localhost:3006

## Automated Scenario Tests

Start the platform in scenario mode:

```bash
npm run dev -- --scenario-mode
```

In a separate terminal, run:

```bash
npm run scenarios
```

To demonstrate admit card worker crash recovery:

```bash
npx tsx scenarios/scenario-4.ts
```

Scenario mode allows the recovery test to manage its own
admit card worker without stopping the remaining platform.
Run individual scenarios:

```bash
npx tsx scenarios/scenario-1.ts
npx tsx scenarios/scenario-2.ts
npx tsx scenarios/scenario-4.ts
npx tsx simulators/scanning-hub/index.ts
npx tsx scenarios/scenario-10.ts
```

## Verified Test Results

Combined execution completed successfully on
5 December 2026.

| Scenario | Verified Demo Behaviour | Status |
|---|---|---|
| 1 | Idempotent payments and duplicate callbacks | PASS |
| 2 | Accessibility, capacity and concurrent allocation | PASS |
| 4 | Worker crash and restart recovery | PASS |
| 7 | Interrupted scan upload and duplicate prevention | PASS |
| 10 | Revised answer key and recalculated marks | PASS |

Total scenarios: 5

Passed: 5

Failed: 0

Combined execution time: 15.57 seconds

These results represent small-scale functional tests,
not production-scale performance benchmarks.

### Scenario 4 Recovery Results

- Test candidates: 6
- Generated admit cards: 6
- Missing cards: 0
- Duplicate cards: 0
- Original verification token preserved
- All generated PDFs verified

The worker exits after uploading a PDF but before committing
the database transaction. Restarting the worker recovers
the interrupted job using the same persistent card record
and object key.

## Worker Scaling

Workers can be started independently.

```bash
npx tsx workers/admit-card-worker/index.ts
npx tsx workers/scan-worker/index.ts
```

Additional worker instances can consume from the same
RabbitMQ queues during normal operation.

Only one admit card worker should participate in the
controlled Scenario 4 test.

## Engineering Decisions

- PostgreSQL constraints protect important data invariants.
- Transactions and row locks prevent seat overbooking.
- Idempotency keys protect payment retries.
- Signed payment callbacks reject unauthorised messages.
- Transactional outbox reduces database and event inconsistency.
- RabbitMQ acknowledgements occur after successful processing.
- Retry and dead-letter queues handle failed jobs.
- Stable object keys support admit card recovery.
- Answer keys and scoring results are versioned.

## Known Limitations

This submission is a functional prototype focused on
core examination workflows.

- Full-scale testing for 900,000 candidates is pending.
- Deterministic bulk allocation by application time is incomplete.
- Payment gateway status-query reconciliation is incomplete.
- Services currently share a PostgreSQL database.
- Complete service-level data isolation is pending.
- Scenario 2 requires unused test districts.
- Scenario tests create persistent demo records.
- Redis infrastructure is available, but production caching
  and independent read models are incomplete.
- Full role-based authentication is not implemented.
- The frontend currently operates in demo mode.
- Additional scenarios, notification vendors, objections,
  photo reissue and scheduled result publication are incomplete.
- Property-based testing and dedicated load testing are pending.
- Container-only fresh-clone startup is not yet verified.

## Documentation

- [Solution and Architecture](docs/solution.md)
- [OpenAPI Specification](docs/openapi.yaml)
- [Events and Queues](docs/events.md)
- [Operations Guide](docs/operations.md)

## Deployment and Demo

Local demonstration: http://localhost:5173

Public deployment: Pending

Role-based demo logins: Pending

Walkthrough video: Pending

## Development Approach

ParikshaHub was developed incrementally, with a focus on
backend engineering, transactional consistency, asynchronous
processing, fault tolerance and reliable system behaviour.

The development process involved API integration, database
design, debugging, failure analysis and practical validation
of critical examination workflows.

AI-assisted development tools were used during implementation.
The application was tested through API requests, database
queries, frontend interactions, automated scenarios and
controlled worker failure and recovery experiments.

## Author

Kanampalli Jyoshna

B.Tech - Electronics and Communication Engineering

RGUKT IIIT Ongole