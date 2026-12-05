
import express from "express";
import cors from "cors";
import { eq, desc, asc, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../shared/db";
import {
  answerSheets,
  answerKeys,
  examResults,
  candidates
} from "../../shared/schema";

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

const PORT = Number(process.env.SCORING_PORT || 3006);

const option = z.enum(["A", "B", "C", "D"]);

const questionKey = z.union([
  z.literal("DROPPED"),
  z.array(option).min(1).max(4)
]);

const paperKey = z.array(questionKey).length(150);

const keySchema = z.object({
  version: z.number().int().positive(),
  reason: z.string().min(1).max(500),
  keys: z.record(z.string().uuid(), paperKey)
});

type PaperKey = z.infer<typeof paperKey>;
type Answer = z.infer<typeof option> | null;

function scoreQuestion(
  answer: Answer,
  key: PaperKey[number]
) {
  if (key === "DROPPED") return 4;
  if (answer === null) return 0;
  return key.includes(answer) ? 4 : -1;
}

function score(answers: Answer[], key: PaperKey) {
  let rawMarks = 0;
  let correct = 0;
  let wrong = 0;
  let blank = 0;
  let dropped = 0;

  answers.forEach((answer, i) => {
    const rule = key[i];
    rawMarks += scoreQuestion(answer, rule);

    if (rule === "DROPPED") dropped++;
    else if (answer === null) blank++;
    else if (rule.includes(answer)) correct++;
    else wrong++;
  });

  return { rawMarks, correct, wrong, blank, dropped };
}

function statistics(values: number[]) {
  const mean = values.reduce(
    (sum, value) => sum + value, 0
  ) / values.length;

  const variance = values.reduce(
    (sum, value) => sum + (value - mean) ** 2, 0
  ) / values.length;

  return {
    mean,
    sd: Math.sqrt(variance)
  };
}

app.get("/health", (_req, res) => {
  res.json({
    service: "scoring-service",
    status: "healthy"
  });
});

// Store an immutable answer key version.
app.post("/answer-keys", async (req, res) => {
  try {
    const parsed = keySchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        message: "Invalid answer key",
        errors: parsed.error.issues
      });
      return;
    }

    const [key] = await db.insert(answerKeys)
      .values(parsed.data)
      .onConflictDoNothing()
      .returning();

    if (!key) {
      res.status(409).json({
        message: "Answer key version already exists"
      });
      return;
    }

    res.status(201).json(key);
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: "Answer key creation failed"
    });
  }
});

app.get("/answer-keys", async (_req, res) => {
  res.json(await db.select()
    .from(answerKeys)
    .orderBy(asc(answerKeys.version)));
});

// Recompute scores and normalisation as one revision.
app.post("/scoring/run/:version", async (req, res) => {
  try {
    const version = Number(req.params.version);

    if (!Number.isInteger(version) || version < 1) {
      res.status(400).json({
        message: "Invalid version"
      });
      return;
    }

    const result = await db.transaction(async tx => {
      // Prevent simultaneous scoring runs.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(6001)`
      );

      const [key] = await tx.select()
        .from(answerKeys)
        .where(eq(answerKeys.version, version));

      if (!key) throw new Error("Answer key not found");

      const sheets = await tx.select({
        sheet: answerSheets,
        dob: candidates.dateOfBirth
      })
        .from(answerSheets)
        .innerJoin(
          candidates,
          eq(answerSheets.candidateId, candidates.id)
        );

      if (!sheets.length) {
        throw new Error("No answer sheets");
      }

      if (sheets.some(
        row => row.sheet.status !== "PROCESSED"
      )) {
        throw new Error(
          "Some answer sheets are not processed"
        );
      }

      const previousKeys = await tx.select()
        .from(answerKeys)
        .orderBy(desc(answerKeys.version));

      const previousKey = previousKeys.find(
        item => item.version < version
      );

      const keys = key.keys as Record<string, PaperKey>;

      const previous = previousKey?.keys as
        Record<string, PaperKey> | undefined;

      const rows = sheets.map(({ sheet, dob }) => {
        const answers = z.array(
          option.nullable()
        ).length(150).parse(sheet.answers);

        const paper = keys[sheet.shiftId];

        if (!paper) {
          throw new Error(
            `Missing key for shift ${sheet.shiftId}`
          );
        }

        const marks = score(answers, paper);
        const oldPaper = previous?.[sheet.shiftId];

        const changes = oldPaper
          ? answers.flatMap((answer, i) => {
              const before = scoreQuestion(
                answer, oldPaper[i]
              );
              const after = scoreQuestion(
                answer, paper[i]
              );

              if (
                JSON.stringify(oldPaper[i]) ===
                JSON.stringify(paper[i])
              ) return [];

              return [{
                question: i + 1,
                answer,
                previousKey: oldPaper[i],
                revisedKey: paper[i],
                previousMarks: before / 4,
                revisedMarks: after / 4,
                difference: (after - before) / 4
              }];
            })
          : [];

        return {
          sheet,
          dob,
          ...marks,
          changes,
          normalisedMarks: 0
        };
      });

      const overall = statistics(
        rows.map(row => row.rawMarks / 4)
      );

      const shiftStats = new Map<
        string,
        { mean: number; sd: number }
      >();

      for (const row of rows) {
        const shiftId = row.sheet.shiftId;

        if (!shiftStats.has(shiftId)) {
          shiftStats.set(
            shiftId,
            statistics(
              rows.filter(
                item => item.sheet.shiftId === shiftId
              ).map(item => item.rawMarks / 4)
            )
          );
        }
      }

      for (const row of rows) {
        const stats = shiftStats.get(row.sheet.shiftId)!;

        const normalised = stats.sd === 0
          ? overall.mean
          : (
              (row.rawMarks / 4 - stats.mean) /
              stats.sd
            ) * overall.sd + overall.mean;

        row.normalisedMarks = Math.round(
          normalised * 100
        );
      }

      rows.sort((a, b) =>
        b.normalisedMarks - a.normalisedMarks ||
        a.wrong - b.wrong ||
        a.dob.localeCompare(b.dob) ||
        a.sheet.candidateId.localeCompare(
          b.sheet.candidateId
        )
      );

      const [latest] = await tx.select()
        .from(examResults)
        .orderBy(desc(examResults.normalisationVersion))
        .limit(1);

      const existing = await tx.select()
        .from(examResults)
        .where(eq(examResults.keyVersion, version));

      if (existing.length) {
        throw new Error(
          "Version already scored; use a new key version"
        );
      }

      const normalisationVersion =
        (latest?.normalisationVersion || 0) + 1;

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];

        await tx.insert(examResults).values({
          sheetId: row.sheet.id,
          candidateId: row.sheet.candidateId,
          shiftId: row.sheet.shiftId,
          keyVersion: version,
          normalisationVersion,
          rawMarks: row.rawMarks,
          normalisedMarks: row.normalisedMarks,
          correct: row.correct,
          wrong: row.wrong,
          blank: row.blank,
          dropped: row.dropped,
          rank: i + 1,
          explanation: {
            reason: key.reason,
            previousKeyVersion: previousKey?.version,
            questionChanges: row.changes,
            overallStatistics: overall,
            shiftStatistics: shiftStats.get(
              row.sheet.shiftId
            )
          }
        });
      }

      return {
        keyVersion: version,
        normalisationVersion,
        scoredCandidates: rows.length,
        message: "Scoring and normalisation completed"
      };
    });

    res.json(result);
  } catch (error) {
    console.error(error);
    res.status(409).json({
      message: error instanceof Error
        ? error.message
        : "Scoring failed"
    });
  }
});

function formatResult(
  row: typeof examResults.$inferSelect
) {
  return {
    ...row,
    rawMarks: row.rawMarks / 4,
    normalisedMarks: row.normalisedMarks / 100
  };
}

// Demo-only provisional result history.
app.get("/results/:candidateId", async (req, res) => {
  const parsed = z.string().uuid()
    .safeParse(req.params.candidateId);

  if (!parsed.success) {
    res.status(400).json({
      message: "Invalid candidate ID"
    });
    return;
  }

  const rows = await db.select()
    .from(examResults)
    .where(eq(examResults.candidateId, parsed.data))
    .orderBy(asc(examResults.keyVersion));

  res.json({
    candidateId: parsed.data,
    provisional: true,
    history: rows.map(formatResult)
  });
});

app.get("/merit/:version", async (req, res) => {
  const version = Number(req.params.version);

  if (!Number.isInteger(version) || version < 1) {
    res.status(400).json({
      message: "Invalid version"
    });
    return;
  }

  const rows = await db.select()
    .from(examResults)
    .where(eq(examResults.keyVersion, version))
    .orderBy(asc(examResults.rank));

  res.json(rows.map(formatResult));
});

app.listen(PORT, () => {
  console.log(`Scoring Service running on port ${PORT}`);
});
