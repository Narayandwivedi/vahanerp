const { Schema, ObjectId, owner, ref, money, text, makeModel } = require("./schemaHelpers");

// What broke down, kept as a fixed list so the history can be counted by cause
const BREAKDOWN_CATEGORIES = [
  "engine", "tyre", "brake", "clutch_gearbox", "electrical", "suspension", "cooling", "fuel_system", "hydraulic", "accident", "other",
];

// A vehicle breaking down: which vehicle, when and where, why, and whether it was on a trip
const breakdownSchema = new Schema(
  {
    ...owner,
    breakdownNo: { type: String, trim: true, required: true },
    vehicleId: { type: ObjectId, ref: "Vehicle", required: true },
    date: { type: Date, required: true },
    // "HH:mm", optional
    time: text,
    onTrip: { type: Boolean, default: false },
    tripId: ref("Trip"),
    driverId: ref("Employee"),
    location: text,
    odometer: money,
    category: { type: String, enum: BREAKDOWN_CATEGORIES, default: "other" },
    reason: { type: String, trim: true, required: true },
    // minor: fixed on the spot; major: towed / sent to a workshop
    severity: { type: String, enum: ["minor", "major"], default: "minor" },
    notes: text,
  },
  { timestamps: true }
);
breakdownSchema.index({ userId: 1, date: -1 });
breakdownSchema.index({ userId: 1, vehicleId: 1, date: -1 });

const Breakdown = makeModel("Breakdown", breakdownSchema);
Breakdown.BREAKDOWN_CATEGORIES = BREAKDOWN_CATEGORIES;

module.exports = Breakdown;
