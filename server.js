import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import multer from "multer";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";

import Character from "./models/Character.js";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

// ---------------------------------------------------------
// MongoDB Connection
// ---------------------------------------------------------
mongoose
  .connect(process.env.MONGO_URI)
  .then(() => console.log("MongoDB Connected"))
  .catch((err) => console.log("MongoDB Error:", err));

// ---------------------------------------------------------
// AWS S3 (v3) Client
// ---------------------------------------------------------
const s3 = new S3Client({
  region: process.env.AWS_REGION_IMAGES,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_KEY,
  },
});

// ---------------------------------------------------------
// Multer Storage (Memory)
// ---------------------------------------------------------
const upload = multer({ storage: multer.memoryStorage() });

// ---------------------------------------------------------
// JWT AUTH MIDDLEWARE
// ---------------------------------------------------------
const requireAuth = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader)
    return res.status(401).json({ error: "Missing authorization header" });

  const token = authHeader.split(" ")[1];
  if (!token) return res.status(401).json({ error: "Token missing" });

  try {
    jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch (err) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
};

// ---------------------------------------------------------
// ADMIN LOGIN (JWT)
// ---------------------------------------------------------
const ADMIN_USERNAME = process.env.ADMIN_USERNAME;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

app.post("/api/login", (req, res) => {
  const { username, password } = req.body;

  if (username !== ADMIN_USERNAME || password !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: "Invalid credentials" });
  }

  const token = jwt.sign({ username }, process.env.JWT_SECRET, {
    expiresIn: "7d",
  });

  res.json({ token });
});

// ---------------------------------------------------------
// POST /characters → Upload to S3 (Protected)
// ---------------------------------------------------------
app.post(
  "/characters",
  requireAuth,
  upload.single("image"),
  async (req, res) => {
    try {
      if (!req.file)
        return res.status(400).json({ msg: "Image missing" });

      const { name } = req.body;
      const fileName = `${Date.now()}-${req.file.originalname}`;

      const params = {
        Bucket: process.env.AWS_BUCKET_NAME_IMAGES,
        Key: `product_images/${fileName}`,
        Body: req.file.buffer,
        ContentType: req.file.mimetype,
      };

      await s3.send(new PutObjectCommand(params));

      const imageUrl = `https://${process.env.AWS_BUCKET_NAME_IMAGES}.s3.${process.env.AWS_REGION_IMAGES}.amazonaws.com/product_images/${fileName}`;

      // Character created at the bottom → push to end of list
      const highest = await Character.find().sort({ order: -1 }).limit(1);
      const nextOrder = highest.length ? highest[0].order + 1 : 1;

      const character = await Character.create({
        name,
        imageUrl,
        order: nextOrder,
      });

      res.json({ success: true, character });
    } catch (err) {
      console.log("S3 Upload Error:", err);
      res.status(500).json({ success: false, msg: "Server error" });
    }
  }
);

// ---------------------------------------------------------
// GET /characters → Sorted by order (Public)
// ---------------------------------------------------------
app.get("/characters", async (req, res) => {
  try {
    let chars = await Character.find().sort({ order: 1 });

    // Auto-fix missing "order" values for old data
    let changed = false;
    for (let i = 0; i < chars.length; i++) {
      if (chars[i].order === undefined) {
        chars[i].order = i + 1;
        await chars[i].save();
        changed = true;
      }
    }

    if (changed) {
      chars = await Character.find().sort({ order: 1 });
    }

    res.json({ success: true, characters: chars });
  } catch (err) {
    console.log(err);
    res.status(500).json({ success: false });
  }
});

// ---------------------------------------------------------
// POST /characters/reorder → Save new drag/drop order
// ---------------------------------------------------------
app.post("/characters/reorder", requireAuth, async (req, res) => {
  try {
    const { reorderedCharacters } = req.body;

    if (!Array.isArray(reorderedCharacters)) {
      return res.status(400).json({ success: false, msg: "Invalid data" });
    }

    const updates = reorderedCharacters.map((item) => ({
      updateOne: {
        filter: { _id: item._id },
        update: { order: item.order },
      },
    }));

    await Character.bulkWrite(updates);

    res.json({ success: true });
  } catch (err) {
    console.log("Reorder Error:", err);
    res.status(500).json({ success: false, msg: "Failed to reorder" });
  }
});

// ---------------------------------------------------------
// DELETE /characters/:id (Protected)
// ---------------------------------------------------------
app.delete("/characters/:id", requireAuth, async (req, res) => {
  try {
    const char = await Character.findById(req.params.id);
    if (!char)
      return res
        .status(404)
        .json({ success: false, msg: "Character not found" });

    const key = char.imageUrl.split(".com/")[1];

    await s3.send(
      new DeleteObjectCommand({
        Bucket: process.env.AWS_BUCKET_NAME_IMAGES,
        Key: key,
      })
    );

    await Character.findByIdAndDelete(req.params.id);

    res.json({ success: true });
  } catch (err) {
    console.log("Delete Error:", err);
    res.status(500).json({ success: false, msg: "Server error" });
  }
});

// ---------------------------------------------------------
app.listen(process.env.PORT, () =>
  console.log(`Server running on port ${process.env.PORT}`)
);
