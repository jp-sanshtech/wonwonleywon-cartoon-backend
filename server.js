import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import multer from "multer";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import { S3Client, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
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
  if (!token)
    return res.status(401).json({ error: "Token missing" });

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
// POST /characters → Upload image to S3 (Protected)
// ---------------------------------------------------------
app.post("/characters", requireAuth, upload.single("image"), async (req, res) => {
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

    const character = await Character.create({
      name,
      imageUrl,
    });

    res.json({ success: true, character });

  } catch (err) {
    console.log("S3 Upload Error:", err);
    res.status(500).json({ success: false, msg: "Server error" });
  }
});

// ---------------------------------------------------------
// GET /characters (Public)
// ---------------------------------------------------------
app.get("/characters", async (req, res) => {
  try {
    const chars = await Character.find().sort({ createdAt: -1 });
    res.json({ success: true, characters: chars });
  } catch (err) {
    res.status(500).json({ success: false });
  }
});

// ---------------------------------------------------------
// DELETE /characters/:id (Protected)
// ---------------------------------------------------------
app.delete("/characters/:id", requireAuth, async (req, res) => {
  try {
    const char = await Character.findById(req.params.id);
    if (!char)
      return res.status(404).json({ success: false, msg: "Character not found" });

    const key = char.imageUrl.split(".com/")[1]; // product_images/filename.png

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
