
import express from "express";
import cors from "cors";
import { eq, desc } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../shared/db";
import { admitCards } from "../../shared/schema";
import { downloadFile } from "../../shared/s3";

const app = express();

app.use(cors());
app.use(express.json());

const PORT = Number(
  process.env.ADMIT_CARD_PORT || 3004
);

app.get("/health", (_req, res) => {
  res.json({
    service: "admit-card-service",
    status: "healthy"
  });
});

// Admit card generation status
app.get("/admit-cards/:candidateId", async (req, res) => {
  try {
    const parsed = z.string().uuid()
      .safeParse(req.params.candidateId);

    if (!parsed.success) {
      res.status(400).json({
        message: "Invalid candidate ID"
      });
      return;
    }

    const [card] = await db
      .select()
      .from(admitCards)
      .where(
        eq(admitCards.candidateId, parsed.data)
      )
      .orderBy(desc(admitCards.version))
      .limit(1);

    if (!card) {
      res.status(404).json({
        message: "Admit card not found"
      });
      return;
    }

    res.json({
      candidateId: card.candidateId,
      version: card.version,
      status: card.status,
      generatedAt: card.generatedAt,
      downloadAvailable: card.status === "GENERATED"
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: "Unable to fetch admit card"
    });
  }
});

// Download generated PDF
app.get(
  "/admit-cards/:candidateId/download",
  async (req, res) => {
    try {
      const parsed = z.string().uuid()
        .safeParse(req.params.candidateId);

      if (!parsed.success) {
        res.status(400).json({
          message: "Invalid candidate ID"
        });
        return;
      }

      const [card] = await db
        .select()
        .from(admitCards)
        .where(
          eq(admitCards.candidateId, parsed.data)
        )
        .orderBy(desc(admitCards.version))
        .limit(1);

      if (!card) {
        res.status(404).json({
          message: "Admit card not found"
        });
        return;
      }

      if (
        card.status !== "GENERATED" ||
        !card.objectKey
      ) {
        res.status(409).json({
          message: "Admit card is not available",
          status: card.status
        });
        return;
      }

      const pdf = await downloadFile(card.objectKey);

      res.setHeader(
        "Content-Type",
        "application/pdf"
      );

      res.setHeader(
        "Content-Disposition",
        `attachment; filename="admit-card-${parsed.data}.pdf"`
      );

      res.setHeader("Cache-Control", "no-store");

      res.send(pdf);

    } catch (error) {
      console.error(error);
      res.status(500).json({
        message: "Unable to download admit card"
      });
    }
  }
);

// Public QR verification
app.get("/verify/:token", async (req, res) => {
  try {
    const parsed = z.string().uuid()
      .safeParse(req.params.token);

    if (!parsed.success) {
      res.status(400).json({
        valid: false,
        message: "Invalid verification token"
      });
      return;
    }

    const [card] = await db
      .select()
      .from(admitCards)
      .where(
        eq(admitCards.verificationToken, parsed.data)
      );

    if (
      !card ||
      card.status !== "GENERATED" ||
      card.invalidatedAt
    ) {
      res.status(404).json({
        valid: false,
        message: "Admit card is invalid or unavailable"
      });
      return;
    }

    res.json({
      valid: true,
      message: "Valid admit card",
      version: card.version,
      generatedAt: card.generatedAt
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: "Verification failed"
    });
  }
});

app.listen(PORT, () => {
  console.log(
    `Admit Card Service running on port ${PORT}`
  );
});
