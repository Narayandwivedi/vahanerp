const { summarizer } = require("../utils/activity");
const { Trip, Expense, Employee, DieselEntry, Breakdown } = require("../models");
const { round2, toNumber, idOf, lineAmount, routeKey } = require("../utils/common");
const { refuse, ownVehicle } = require("../utils/guards");
const { refreshVehicleKm } = require("../utils/stock");
const { hidesTripMoney, keepTripMoney, keepTripFields, tripForStaff } = require("../utils/tripMoney");

// A trip's expenses live as Expense records on its vehicle, so vehicle profit and reports count them
const syncTripExpenses = async (userId, trip) => {
  await Expense.deleteMany({ userId, tripId: trip._id });
  // Machinery works at one site: only "from" holds it
  const route = [trip.from, trip.to].filter(Boolean).join(" → ");
  const rows = (trip.expenses || []).filter((row) => toNumber(row.amount) > 0);
  if (!rows.length) return;
  await Expense.insertMany(rows.map((row) => ({
    userId,
    // A puncture keeps its own date; other spends are on the trip's date
    date: row.date || trip.date,
    vehicleId: trip.vehicleId,
    category: row.category,
    amount: row.amount,
    notes: [`Trip ${trip.tripNo}${route ? ` (${route})` : ""}`, row.notes].filter(Boolean).join(" · "),
    source: "trip",
    tripId: trip._id,
  })));
};

const crudOptions = {
  // Staff can add these; see utils/crud.js
  entity: "trip",
  summarize: summarizer("trip"),
  sort: { date: -1, createdAt: -1 },
  populate: "vehicleId partyId hirePartyId driverId",
  dateField: "date",
  filters: ["vehicleId", "partyId", "status", "hirePartyId", "driverId", "paymentType"],
  searchFields: ["tripNo", "from", "to", "material", "notes"],
  number: { field: "tripNo", key: "trip", prefix: "TR" },
  prepare: async (req, data, old) => {
    // Staff kept from prices: the rate and money stay as the owner set them (blank on a new trip)
    if (hidesTripMoney(req)) keepTripMoney(data, old);
    // Distance / quantity the owner kept from this staff login stay as they were
    const rights = keepTripFields(req, data, old);
    const vehicle = await ownVehicle(req, data.vehicleId);
    if (!vehicle) throw refuse("Pick a vehicle");
    if (!data.partyId) throw refuse("Pick the party to bill");
    if (data.driverId && !(await Employee.exists({ _id: data.driverId, userId: req.userId }))) throw refuse("Driver not found");
    const startKm = toNumber(data.startKm);
    const endKm = toNumber(data.endKm);
    if (endKm && startKm && endKm < startKm) throw refuse("End km cannot be less than start km");
    // Staff kept from prices do not pick how the trip is charged: an edit keeps the owner's way; a new trip
    // is charged per trip (a machine per hour, with the hours they enter), or the way its saved route is
    if (hidesTripMoney(req)) {
      const byTime = (basis) => basis === "per_hour" || basis === "per_day";
      if (old) {
        const staffQuantity = data.quantity;
        Object.assign(data, { billingBasis: old.billingBasis, quantity: old.quantity, distanceKm: old.distanceKm, hireBasis: old.hireBasis, hireQuantity: old.hireQuantity });
        // Hours / days worked are theirs to enter
        if (byTime(old.billingBasis) && rights.quantity) data.quantity = staffQuantity;
      } else if (vehicle.isMachinery) {
        data.billingBasis = byTime(data.billingBasis) ? data.billingBasis : "per_hour";
        if (!rights.quantity) data.quantity = 0;
        data.distanceKm = 0;
      } else {
        const saved = (vehicle.routeRates || []).find((row) => routeKey(row) === routeKey(data));
        data.billingBasis = saved?.basis || "per_trip";
        data.quantity = data.billingBasis === "per_trip" ? 1 : 0;
        data.distanceKm = 0;
      }
    }
    // Staff kept from prices enter the distance and load; they become the quantity the trip is charged on
    const km = Math.max(0, round2(toNumber(data.tripKm)));
    const load = Math.max(0, Math.round(toNumber(data.loadQuantity) * 1000) / 1000);
    if (hidesTripMoney(req) && !vehicle.isMachinery) {
      const byLoad = (basis) => ["per_ton", "per_cft", "per_ton_km"].includes(basis);
      if (data.billingBasis === "per_km" && km) data.quantity = km;
      if (byLoad(data.billingBasis) && load) data.quantity = load;
      if (data.hireBasis === "per_km" && km) data.hireQuantity = km;
      if (byLoad(data.hireBasis) && load) data.hireQuantity = load;
      if ((data.billingBasis === "per_ton_km" || data.hireBasis === "per_ton_km") && km) data.distanceKm = km;
    }
    // Machinery works at one site, kept in "from"; it has no "to"
    if (vehicle.isMachinery) {
      data.to = "";
      if (!String(data.from || "").trim()) throw refuse("Enter the work site");
    }
    // A trip on one of the vehicle's routes, charged the route's way, takes the route's rate when none was typed
    const route = (vehicle.routeRates || []).find((row) => routeKey(row) === routeKey(data));
    const routeBasis = route?.basis || "per_trip";
    if (route && (data.billingBasis || "per_trip") === routeBasis) {
      if (!toNumber(data.rate)) data.rate = route.rate;
      if (routeBasis === "per_km" && !toNumber(data.quantity)) data.quantity = route.distanceKm;
      if (vehicle.ownership === "hired" && route.hireRate && !data.hireBasis) {
        data.hireBasis = routeBasis;
        data.hireQuantity = data.quantity || 1;
      }
      if (data.hireBasis === routeBasis && !toNumber(data.hireRate)) data.hireRate = route.hireRate;
    }
    if (data.billingBasis === "per_ton_km" && !(toNumber(data.distanceKm) > 0)) throw refuse("Enter how many km");
    // Distance and load: taken from the charge when it is by km / ton / cft, otherwise as typed
    if (vehicle.isMachinery) {
      Object.assign(data, { tripKm: 0, loadQuantity: 0, loadUnit: "ton" });
    } else {
      const basis = data.billingBasis;
      data.tripKm = basis === "per_km" ? round2(toNumber(data.quantity)) : basis === "per_ton_km" ? round2(toNumber(data.distanceKm)) : km;
      if (["per_ton", "per_ton_km"].includes(basis)) Object.assign(data, { loadQuantity: toNumber(data.quantity), loadUnit: "ton" });
      else if (basis === "per_cft") Object.assign(data, { loadQuantity: toNumber(data.quantity), loadUnit: "cft" });
      else {
        data.loadQuantity = load;
        if (!Trip.MATERIAL_UNITS.includes(data.loadUnit)) data.loadUnit = "ton";
      }
    }
    data.freightAmount = lineAmount(data.billingBasis, data.quantity, data.rate, data.distanceKm);
    // Material I supplied is billed to the party along with the transport
    if (data.materialBy === "me") {
      if (!String(data.material || "").trim()) throw refuse("Enter which material you supplied");
      data.materialAmount = round2(toNumber(data.materialAmount));
      data.materialQuantity = Math.max(0, Math.round(toNumber(data.materialQuantity) * 1000) / 1000);
      if (!Trip.MATERIAL_UNITS.includes(data.materialUnit)) data.materialUnit = "ton";
      // What it cost me; with no supplier picked it was bought for cash, so all of it is paid
      data.materialCost = round2(Math.max(0, toNumber(data.materialCost)));
      data.materialSupplierId = data.materialSupplierId || null;
      data.materialCostPaid = data.materialSupplierId ? round2(Math.max(0, toNumber(data.materialCostPaid))) : data.materialCost;
      if (data.materialCostPaid > data.materialCost) throw refuse("Paid to the supplier cannot be more than the buy cost");
      if (!["cash", "upi", "bank"].includes(data.materialCostMode)) data.materialCostMode = "cash";
    } else {
      Object.assign(data, { materialBy: "party", materialAmount: 0, materialQuantity: 0, materialUnit: "ton", materialSupplierId: null, materialCost: 0, materialCostPaid: 0, materialCostMode: "cash" });
    }
    data.amount = round2(data.freightAmount + data.materialAmount);
    // Money the party paid on the trip: nothing = credit, all = full, some = partial
    const received = round2(Math.max(0, toNumber(data.receivedAmount)));
    if (received > data.amount && hidesTripMoney(req)) throw refuse("This change makes the bill less than what was already received. Ask the owner to change it.");
    if (received > data.amount) throw refuse(`Received cannot be more than the bill (₹${data.amount}). Enter any extra in Money Received.`);
    data.receivedAmount = received;
    data.paymentType = received <= 0 ? "credit" : received >= data.amount ? "full" : "partial";
    if (!["cash", "bank", "upi", "cheque"].includes(data.receivedMode)) data.receivedMode = "cash";
    // Only a hired vehicle paid per trip / km / ton costs hire on the trip
    if (vehicle.ownership === "hired" && data.hireBasis) {
      data.hirePartyId = data.hirePartyId || vehicle.ownerPartyId;
      data.hireAmount = lineAmount(data.hireBasis, data.hireQuantity, data.hireRate, data.distanceKm);
    } else {
      Object.assign(data, { hireBasis: "", hireQuantity: 0, hireRate: 0, hireAmount: 0, hirePartyId: null });
    }
    // Trip expenses: keep the rows with an amount, and their total
    data.expenses = (Array.isArray(data.expenses) ? data.expenses : [])
      .map((row) => {
        const date = row.date ? new Date(row.date) : null;
        return {
          category: String(row.category || "").trim(),
          amount: round2(toNumber(row.amount)),
          notes: String(row.notes || "").trim(),
          date: date && !Number.isNaN(date.getTime()) ? date : null,
        };
      })
      .filter((row) => row.category && row.amount > 0);
    data.expenseTotal = round2(data.expenses.reduce((total, row) => total + row.amount, 0));
    return data;
  },
  redact: (req, doc) => tripForStaff(req, doc),
  afterSave: async (req, doc, old) => {
    await syncTripExpenses(req.userId, doc);
    await refreshVehicleKm(req.userId, doc.vehicleId);
    if (old && idOf(old.vehicleId) !== idOf(doc.vehicleId)) await refreshVehicleKm(req.userId, old.vehicleId);
  },
  afterDelete: async (req, doc) => {
    await Expense.deleteMany({ userId: req.userId, tripId: doc._id });
    // Diesel filled for this trip stays, now without a trip
    await DieselEntry.updateMany({ userId: req.userId, tripId: doc._id }, { $set: { tripId: null } });
    // A breakdown on this trip stays marked "on a trip", now without the trip
    await Breakdown.updateMany({ userId: req.userId, tripId: doc._id }, { $set: { tripId: null } });
    await refreshVehicleKm(req.userId, doc.vehicleId);
  },
};

// How far a trip went and what it carried, from its distance / load or, on older trips, from how it was charged
const tripMeasures = (trip) => {
  const basis = trip.billingBasis;
  const quantity = toNumber(trip.quantity);
  const load = toNumber(trip.loadQuantity);
  const km = toNumber(trip.tripKm) || (basis === "per_km" ? quantity : basis === "per_ton_km" ? toNumber(trip.distanceKm) : 0);
  const tons = (trip.loadUnit || "ton") === "ton" && load ? load : ["per_ton", "per_ton_km"].includes(basis) ? quantity : 0;
  const cft = trip.loadUnit === "cft" && load ? load : basis === "per_cft" ? quantity : 0;
  return { km, tons, cft };
};

// Bases a bulk rate can put trips on; "keep" leaves each trip charged its own way, only the rate changes
const BULK_BASES = ["keep", "per_trip", "per_km", "per_ton", "per_ton_km", "per_cft"];

// The quantity (and km) a trip is charged on in a basis, or a reason it cannot be
const chargeIn = (trip, basis) => {
  if (basis === "keep") return { billingBasis: trip.billingBasis, quantity: trip.quantity, distanceKm: trip.distanceKm };
  if (trip.billingBasis === "per_hour" || trip.billingBasis === "per_day") return { skip: "Machine work (by hour / day)" };
  const { km, tons, cft } = tripMeasures(trip);
  if (basis === "per_trip") return { billingBasis: basis, quantity: 1, distanceKm: 0 };
  if (basis === "per_km") return km ? { billingBasis: basis, quantity: km, distanceKm: 0 } : { skip: "No km" };
  if (basis === "per_ton") return tons ? { billingBasis: basis, quantity: tons, distanceKm: 0 } : { skip: "No tons" };
  if (basis === "per_cft") return cft ? { billingBasis: basis, quantity: cft, distanceKm: 0 } : { skip: "No cft" };
  if (!tons) return { skip: "No tons" };
  if (!km) return { skip: "No km" };
  return { billingBasis: basis, quantity: tons, distanceKm: km };
};

/**
 * POST /trips/bulk-rate { ids, basis, rate } (owner): put one rate, and the way it is charged, on many trips.
 * Each trip is saved the way its form would save it, so the bill, payment status and ledger follow.
 * Trips without the km / tons the basis needs, or already paid more than the new bill, are skipped.
 */
const bulkRate = async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
  const basis = String(req.body?.basis || "keep");
  const rate = toNumber(req.body?.rate);
  if (!ids.length) throw refuse("Pick the trips");
  if (!BULK_BASES.includes(basis)) throw refuse("Choose how the trips are charged");
  if (!(rate >= 0)) throw refuse("Enter the rate");
  const { registry } = require("../utils/crud");
  const trips = await Trip.find({ _id: { $in: ids }, userId: req.userId });
  let updated = 0;
  const skipped = [];
  for (const doc of trips) {
    const old = doc.toObject();
    const charge = chargeIn(old, basis);
    if (charge.skip) {
      skipped.push({ id: String(doc._id), tripNo: doc.tripNo, reason: charge.skip });
      continue;
    }
    try {
      await registry.trip.updateDoc(req, doc, { ...old, ...charge, rate });
      updated += 1;
    } catch (error) {
      skipped.push({ id: String(doc._id), tripNo: doc.tripNo, reason: error.message || "Could not save" });
    }
  }
  res.json({ updated, skipped });
};

module.exports = { crudOptions, bulkRate };
