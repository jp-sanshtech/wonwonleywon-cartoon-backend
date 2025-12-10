import mongoose from "mongoose";

const CharacterSchema = new mongoose.Schema({
  name: { type: String, required: true },
  imageUrl: { type: String, required: true }, // local path or CDN/S3 later
}, { timestamps: true });

export default mongoose.model("Character", CharacterSchema);