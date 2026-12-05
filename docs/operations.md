# ParikshaHub - Operations Guide

## 1. Prerequisites

- Node.js and npm
- Docker Desktop or Docker Engine
- Docker Compose
- Git
- Available local application and infrastructure ports

## 2. Platform Startup

Install dependencies from the repository root:

```bash
npm ci
```

Start the platform:

```bash
npm run dev
```

The startup script prepares local configuration,
starts Docker infrastructure, applies database migrations
and launches backend services, workers and the frontend.

Expected startup message:

```text
PARIKSHAHUB PLATFORM STARTED
Frontend: http://localhost:5173
RabbitMQ: http://localhost:15672
Press Ctrl+C to stop application
```

The startup process has been verified on the existing
development environment.

## 3. Infrastructure

| Component | Port |
|---|---|
| PostgreSQL | 5432 |
| Redis | 6379 |
| RabbitMQ | 5672 |
| RabbitMQ Management | 15672 |
| SeaweedFS S3 | 9000 |
| Candidate Service | 3001 |
| Payment Service | 3002 |
| Allocation Service | 3003 |
| Admit Card Service | 3004 |
| Scan Service | 3005 |
| Scoring Service | 3006 |
| React Frontend | 5173 |

Check infrastructure status:

```bash
docker compose ps
```

View infrastructure logs:

```bash
docker compose logs --tail=100
```

## 4. Configuration and Security

Environment variables are maintained in `.env`.

The repository provides `.env.example` as a template.

Important configuration includes:

- PostgreSQL connection details
- RabbitMQ connection URL
- Redis connection URL
- Payment webhook signing secret
- S3 endpoint and credentials
- Public admit card verification URL

The startup script creates the local S3 configuration
when the configuration file is missing.

Actual environment credentials and storage configuration
must not be committed to the public repository.

Local development credentials must be replaced before
any production deployment.

The current frontend is a demo interface without
complete role-based access control.

## 5. Database Operations

Apply existing database migrations:

```bash
npx drizzle-kit migrate
```

Open PostgreSQL:

```bash
docker compose exec postgres psql -U pariksha -d parikshahub
```

Check candidate count:

```sql
SELECT COUNT(*) FROM candidates;
```

Check payment states:

```sql
SELECT status, COUNT(*)
FROM payments
GROUP BY status;
```

Check admit card generation:

```sql
SELECT status, COUNT(*)
FROM admit_cards
GROUP BY status;
```

Check scan processing:

```sql
SELECT status, COUNT(*)
FROM answer_sheets
GROUP BY status;
```

Check outbox publication:

```sql
SELECT status, COUNT(*)
FROM outbox_events
GROUP BY status;
```

Check examination shift capacity:

```sql
SELECT
    s.id,
    s.capacity,
    COUNT(a.id) AS allocated
FROM exam_shifts s
LEFT JOIN allocations a ON a.shift_id = s.id
GROUP BY s.id, s.capacity
HAVING COUNT(a.id) > s.capacity;
```

The capacity violation query should return zero rows.

## 6. RabbitMQ Monitoring

Open the RabbitMQ Management interface:

http://localhost:15672

Inspect queues from the terminal:

```bash
docker compose exec rabbitmq rabbitmqctl list_queues name consumers messages_ready messages_unacknowledged
```

Monitor:

- Ready messages
- Unacknowledged messages
- Active consumers
- Retry queue depth
- Dead-letter queue depth

Increasing queue depth may indicate insufficient worker
capacity or unavailable downstream infrastructure.

## 7. Independent Worker Startup

Start the outbox publisher:

```bash
npx tsx workers/outbox-publisher/index.ts
```

Start the admit card worker:

```bash
npx tsx workers/admit-card-worker/index.ts
```

Start the scan worker:

```bash
npx tsx workers/scan-worker/index.ts
```

Additional worker processes can consume from the
same queues during normal operation.

Do not start duplicate worker processes unintentionally.

## 8. Worker Crash Recovery

The admit card worker acknowledges a message only
after the database transaction succeeds.

If the worker crashes before acknowledgement,
RabbitMQ can redeliver the message.

Recovery procedure:

1. Identify the failed worker.
2. Check RabbitMQ queue status.
3. Confirm PostgreSQL and object storage availability.
4. Restart the failed worker.
5. Monitor pending messages.
6. Verify generated admit card records.
7. Verify PDF downloads and QR tokens.

Stable object keys and unique card identities prevent
duplicate logical admit cards during recovery.

The controlled recovery scenario successfully recovered
six admit cards with zero missing or duplicate records.

## 9. Outbox Recovery

If RabbitMQ becomes unavailable, pending outbox events
remain stored in PostgreSQL.

Recovery procedure:

1. Restore RabbitMQ availability.
2. Confirm that the outbox publisher is running.
3. Inspect pending and failed outbox records.
4. Review publisher logs and retry information.
5. Verify that pending events are eventually published.

Failed events require investigation before manual replay.

Automated administrative replay tooling is pending.

## 10. Dead-Letter Queue Handling

Messages that exceed retry limits may be routed
to dead-letter queues.

Recovery procedure:

1. Inspect the failed message.
2. Identify the associated correlation identifier.
3. Review worker logs.
4. Resolve the underlying failure.
5. Validate the business record before replaying.

Do not blindly replay or purge failed messages.

## 11. Automated Scenario Execution

Run the combined scenario suite:

```bash
npm run scenarios
```

Required running components:

- PostgreSQL
- RabbitMQ
- Object storage
- All backend services
- Outbox publisher
- Scan worker

The normal admit card worker must not be running
during Scenario 4 because the scenario starts and
terminates its own worker processes.

For scenario execution, use independently started
application processes so the normal admit card worker
can remain stopped without terminating other services.

Scenario 2 requires unused test districts.
Scenario 7 requires at least four unscanned allocated
candidates.

The tests create persistent demonstration records.

Last verified combined execution:

```text
Total scenarios: 5
Passed: 5
Failed: 0
Duration: 15.57 seconds
```

## 12. Troubleshooting

| Problem | Recommended Action |
|---|---|
| Port already in use | Stop the conflicting application process |
| Database connection failure | Check PostgreSQL and DATABASE_URL |
| RabbitMQ connection failure | Check broker status and credentials |
| S3 access denied | Verify S3 credentials and configuration |
| Admit card remains pending | Inspect publisher and worker logs |
| Scan remains unprocessed | Inspect scan worker and queue status |
| Allocation rejected | Check payment eligibility and seat capacity |
| Scenario 4 timeout | Check for another active admit card worker |
| Scenario 2 failure | Check availability of unused test districts |
| Frontend unavailable | Check Vite and backend process status |

## 13. Backup and Recovery

Persistent Docker volumes retain database, broker
and object storage data.

Example PostgreSQL backup:

```bash
docker compose exec -T postgres pg_dump -U pariksha -d parikshahub > backup.sql
```

Production backup procedures should also include
object storage and broker configuration.

Backup restoration and disaster recovery have not
been comprehensively tested.

## 14. Platform Shutdown

Press Ctrl+C in the platform startup terminal.

Stop infrastructure when required:

```bash
docker compose down
```

This preserves persistent Docker volumes.

Do not use `docker compose down -v` unless permanent
deletion of local demonstration data is intended.

## 15. Production Readiness

Before production deployment, the following work
is required:

- Authentication and role-based authorisation.
- HTTPS and secure secret management.
- Independent service data ownership.
- Production-scale load testing.
- Database backup and recovery validation.
- Distributed tracing and alerting.
- Automated dead-letter replay.
- Independent scaling and deployment configuration.
- Rate limiting and backpressure validation.
- Fresh installation verification.

The current implementation is a locally verified
functional prototype, not a production-ready platform.