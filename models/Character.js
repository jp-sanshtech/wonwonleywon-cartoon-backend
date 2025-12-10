import mongoose from "mongoose";

const CharacterSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    imageUrl: { type: String, required: true },
    order: { type: Number, default: 0 },   // <-- REQUIRED FOR REORDERING
  },
  { timestamps: true }
);

export default mongoose.model("Character", CharacterSchema);
