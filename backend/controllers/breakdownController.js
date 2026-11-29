const { summarizer } = require("../utils/activity");
const { Expense, Trip, Employee } = require("../models");
const { idOf } = require("../utils/common");
const { refuse, ownVehicle } = require("../utils/guards");
const { refreshVehicleKm } = require("../utils/stock");

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const validDate = (value) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

// Breakdowns once kept repair costs as expenses; those are cleared when the breakdown is saved or deleted
const clearOldExpenses = (userId, doc) => Expense.deleteMany({ userId, breakdownId: doc._id });

const crudOptions = {
  // Staff can add these; see utils/crud.js
  entity: "breakdown",
  summarize: summarizer("breakdown"),
  sort: { date: -1, createdAt: -1 },
  populate: [
    { path: "vehicleId", select: "vehicleNo category meterUnit" },
    { path: "tripId", select: "tripNo date from to" },
    { path: "driverId", select: "name mobile" },
  ],
  dateField: "date",
  filters: ["vehicleId", "category", "onTrip", "tripId"],
  searchFields: ["breakdownNo", "reason", "location", "notes"],
  number: { field: "breakdownNo", key: "breakdown", prefix: "BD" },
  prepare: async (req, data) => {
    if (!(await ownVehicle(req, data.vehicleId))) throw refuse("Pick a vehicle");
    data.date = validDate(data.date);
    if (!data.date) throw refuse("Enter the breakdown date");
    if (!String(data.reason || "").trim()) throw refuse("Enter the reason for the breakdown");
    data.time = TIME.test(String(data.time || "")) ? data.time : "";

    // On a trip: the trip picked must be of this vehicle; its driver is taken when none was picked
    data.onTrip = data.onTrip === true || data.onTrip === "true";
    if (!data.onTrip || !data.tripId) data.tripId = null;
    if (data.tripId) {
      const trip = await Trip.findOne({ _id: data.tripId, userId: req.userId }).select("vehicleId driverId").lean();
      if (!trip) throw refuse("Trip not found");
      if (idOf(trip.vehicleId) !== idOf(data.vehicleId)) throw refuse("That trip is of another vehicle");
      if (!data.driverId && trip.driverId) data.driverId = trip.driverId;
    }
    if (data.driverId && !(await Employee.exists({ _id: data.driverId, userId: req.userId }))) throw refuse("Driver not found");
    return data;
  },
  afterSave: async (req, doc, old) => {
    await clearOldExpenses(req.userId, doc);
    await refreshVehicleKm(req.userId, doc.vehicleId);
    if (old && idOf(old.vehicleId) !== idOf(doc.vehicleId)) await refreshVehicleKm(req.userId, old.vehicleId);
  },
  afterDelete: async (req, doc) => {
    await clearOldExpenses(req.userId, doc);
    await refreshVehicleKm(req.userId, doc.vehicleId);
  },
};

module.exports = { crudOptions };
