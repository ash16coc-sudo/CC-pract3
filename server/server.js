import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import {
  S3Client,
  PutObjectCommand,
  ListObjectsV2Command,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

dotenv.config();

const app = express();
app.use(cors({ origin: "http://localhost:5173" }));
app.use(express.json());

const BUCKET = process.env.S3_BUCKET_NAME;
const s3 = new S3Client({
  region: process.env.AWS_REGION,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});

const sanitizeUserId = (raw = "") =>
  raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

// 1. List all existing user folders under "users/"
app.get("/api/users", async (_req, res) => {
  try {
    const response = await s3.send(
      new ListObjectsV2Command({
        Bucket: BUCKET,
        Prefix: "users/",
        Delimiter: "/",
      })
    );

    const users = (response.CommonPrefixes || []).map((entry) =>
      entry.Prefix.replace(/^users\//, "").replace(/\/$/, "")
    );

    res.json({ users });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Create a user and initialize their S3 folder prefix ("users/<userId>/")
app.post("/api/users", async (req, res) => {
  try {
    const userId = sanitizeUserId(req.body?.userId);
    if (!userId) {
      return res.status(400).json({ error: "Enter a valid username." });
    }

    const folderKey = `users/${userId}/`;

    await s3.send(
      new PutObjectCommand({
        Bucket: BUCKET,
        Key: folderKey,
        Body: "",
      })
    );

    res.status(201).json({ userId, folderKey });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. List files inside a specific user's S3 folder (metadata only)
app.get("/api/users/:userId/files", async (req, res) => {
  try {
    const userId = sanitizeUserId(req.params.userId);
    const prefix = `users/${userId}/`;

    const response = await s3.send(
      new ListObjectsV2Command({
        Bucket: BUCKET,
        Prefix: prefix,
      })
    );

    const files = (response.Contents || [])
      .filter((item) => item.Key !== prefix)
      .map((item) => ({
        key: item.Key,
        name: item.Key.slice(prefix.length),
        size: item.Size,
        lastModified: item.LastModified,
      }));

    res.json({ userId, prefix, files });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Create a pre-signed GET URL on demand (defaults to 30 seconds)
app.get("/api/users/:userId/download-url", async (req, res) => {
  try {
    const userId = sanitizeUserId(req.params.userId);
    const safeFileName = path.basename(req.query.file || "");
    const rawExpiry = Number(req.query.expiresIn);
    const expiresInSeconds =
      Number.isFinite(rawExpiry) && rawExpiry >= 5 && rawExpiry <= 3600
        ? Math.floor(rawExpiry)
        : 30;
    const mode = req.query.mode === "download" ? "download" : "preview";

    if (!userId || !safeFileName) {
      return res.status(400).json({ error: "userId and file query param are required." });
    }

    const key = `users/${userId}/${safeFileName}`;
    const safeHeaderName = safeFileName.replace(/["\r\n]/g, "");

    const command = new GetObjectCommand({
      Bucket: BUCKET,
      Key: key,
      ...(mode === "download"
        ? { ResponseContentDisposition: `attachment; filename="${safeHeaderName}"` }
        : {}),
    });

    const downloadUrl = await getSignedUrl(s3, command, {
      expiresIn: expiresInSeconds,
    });

    res.json({
      downloadUrl,
      key,
      fileName: safeFileName,
      expiresInSeconds,
      mode,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. Generate a pre-signed PUT URL scoped strictly to "users/<userId>/<fileName>"
app.post("/api/users/:userId/upload-url", async (req, res) => {
  try {
    const userId = sanitizeUserId(req.params.userId);
    const safeFileName = path.basename(req.body?.fileName || "");
    const contentType = req.body?.contentType || "application/octet-stream";

    if (!userId || !safeFileName) {
      return res.status(400).json({ error: "userId and fileName are required." });
    }

    const key = `users/${userId}/${safeFileName}`;

    const uploadUrl = await getSignedUrl(
      s3,
      new PutObjectCommand({
        Bucket: BUCKET,
        Key: key,
        ContentType: contentType,
      }),
      { expiresIn: 300 }
    );

    res.json({ uploadUrl, key });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`S3 API running on http://localhost:${PORT}`));
