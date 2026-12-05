import { eq } from "drizzle-orm";
import "dotenv/config";
import express from "express";
import cors from "cors";
import { db } from "../../shared/db";
import { candidates } from "../../shared/schema";
import { candidateSchema } from "./validation";

const app = express();

app.use(cors());
app.use(express.json());

const PORT = 3001;

// Health check
app.get("/health", (req, res) => {
  res.json({
    service: "candidate-service",
    status: "healthy"
  });
});

// Register candidate
app.post("/candidates", async (req, res) => {
  try {
    const result = candidateSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        message: "Invalid candidate details",
        errors: result.error.issues
      });
    }

    const [candidate] = await db
      .insert(candidates)
      .values(result.data)
      .returning({ id: candidates.id });

    return res.status(201).json({
      message: "Candidate registered successfully",
      candidateId: candidate.id
    });

  } catch (error: any) {
    if (
      error.code === "23505" ||
      error.cause?.code === "23505"
    ) {
      return res.status(409).json({
        message: "Email already registered"
      });
    }

    console.error(error);

    return res.status(500).json({
      message: "Candidate registration failed"
    });
  }
});

// Retrieve candidate by ID
app.get("/candidates/:id", async (req, res) => {
  try {
    const id = req.params.id;

    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (!uuidPattern.test(id)) {
      return res.status(400).json({
        message: "Invalid candidate ID"
      });
    }

    const result = await db
      .select()
      .from(candidates)
      .where(eq(candidates.id, id));

    if (result.length === 0) {
      return res.status(404).json({
        message: "Candidate not found"
      });
    }

    return res.status(200).json(result[0]);

  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Failed to retrieve candidate"
    });
  }
});

// Start candidate service
app.listen(PORT, () => {
  console.log(
    `Candidate Service running on port ${PORT}`
  );
});