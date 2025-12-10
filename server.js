import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import multer from "multer";
import dotenv from "dotenv";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import Character from "./models/Character.js";
import { DeleteObjectCommand } from "@aws-sdk/client-s3";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

// ----------------------
// MongoDB Atlas
// ----------------------
mongoose
  .connect(process.env.MONGO_URI)
  .then(() => console.log("MongoDB Connected"))
  .catch((err) => console.log("MongoDB Error:", err));

// ----------------------
// AWS S3 CLIENT (v3)
// ----------------------
const s3 = new S3Client({
region: process.env.AWS_REGION_IMAGES,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,   // FIXED KEY NAME
    secretAccessKey: process.env.AWS_SECRET_KEY,  // FIXED KEY NAME
  },
});

// ----------------------
// Multer Memory Storage
// ----------------------
const upload = multer({ storage: multer.memoryStorage() });

// =======================================================
// POST /characters → Upload to S3
// =======================================================
app.post("/characters", upload.single("image"), async (req, res) => {
  try {
    if (!req.file)
      return res.status(400).json({ msg: "Image missing" });

    const { name } = req.body;
    const fileName = `${Date.now()}-${req.file.originalname}`;

const params = {
  Bucket: process.env.AWS_BUCKET_NAME_IMAGES,
  Key: `product_images/${fileName}`,
  Body: req.file.buffer,
  ContentType: req.file.mimetype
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

// =======================================================
// GET /characters
// =======================================================
app.get("/characters", async (req, res) => {
  try {
    const chars = await Character.find().sort({ createdAt: -1 });
    res.json({ success: true, characters: chars });
  } catch (err) {
    res.status(500).json({ success: false });
  }
});

app.delete("/characters/:id", async (req, res) => {
  try {
    const char = await Character.findById(req.params.id);
    if (!char) return res.status(404).json({ success: false, msg: "Character not found" });

    // Extract S3 Key from URL:
    // Example: https://bucket.s3.region.amazonaws.com/product_images/123-file.png
    const key = char.imageUrl.split(".com/")[1]; // "product_images/123-file.png"

    // 1️⃣ Delete from S3
    await s3.send(
      new DeleteObjectCommand({
        Bucket: process.env.AWS_BUCKET_NAME_IMAGES,
        Key: key,
      })
    );

    // 2️⃣ Delete from MongoDB
    await Character.findByIdAndDelete(req.params.id);

    res.json({ success: true });

  } catch (err) {
    console.log("Delete Error:", err);
    res.status(500).json({ success: false, msg: "Server error" });
  }
});

// ----------------------
app.listen(process.env.PORT, () =>
  console.log(`Server running on port ${process.env.PORT}`)
);
