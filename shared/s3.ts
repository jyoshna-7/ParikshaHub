import dotenv from "dotenv";
import {
  S3Client,
  HeadBucketCommand,
  CreateBucketCommand,
  PutObjectCommand,
  GetObjectCommand
} from "@aws-sdk/client-s3";

dotenv.config();

const endpoint = process.env.S3_ENDPOINT;
const accessKeyId = process.env.S3_ACCESS_KEY;
const secretAccessKey = process.env.S3_SECRET_KEY;

if (!endpoint || !accessKeyId || !secretAccessKey) {
  throw new Error("S3 configuration is missing");
}

export const S3_BUCKET =
  process.env.S3_BUCKET || "admit-cards";

export const s3 = new S3Client({
  endpoint,
  region: process.env.S3_REGION || "us-east-1",
  forcePathStyle: true,
  credentials: {
    accessKeyId,
    secretAccessKey
  },
  maxAttempts: 3
});

export async function ensureBucket() {
  try {
    await s3.send(
      new HeadBucketCommand({
        Bucket: S3_BUCKET
      })
    );
  } catch (error: any) {
    if (
      error.$metadata?.httpStatusCode !== 404 &&
      error.name !== "NotFound" &&
      error.name !== "NoSuchBucket"
    ) {
      throw error;
    }

    try {
      await s3.send(
        new CreateBucketCommand({
          Bucket: S3_BUCKET
        })
      );
    } catch (createError: any) {
      if (
        createError.name !==
        "BucketAlreadyOwnedByYou"
      ) {
        throw createError;
      }
    }
  }

  console.log("S3 bucket ready:", S3_BUCKET);
}

export async function uploadFile(
  objectKey: string,
  buffer: Buffer,
  contentType: string
) {
  await s3.send(
    new PutObjectCommand({
      Bucket: S3_BUCKET,
      Key: objectKey,
      Body: buffer,
      ContentType: contentType
    })
  );

  return objectKey;
}

export async function downloadFile(
  objectKey: string
) {
  const response = await s3.send(
    new GetObjectCommand({
      Bucket: S3_BUCKET,
      Key: objectKey
    })
  );

  if (!response.Body) {
    throw new Error("File content is missing");
  }

  const bytes =
    await response.Body.transformToByteArray();

  return Buffer.from(bytes);
}