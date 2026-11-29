/**
 * "Hide trip rate & amount": a staff login with this switch enters trips (vehicle, party, route,
 * quantity, expenses) but never sees or sets the rate, the bill, what was received or the owner's pay.
 * The owner fills those in later.
 */

// Everything priced on a trip; staff with the switch neither send nor see these
const TRIP_MONEY_FIELDS = [
  "rate", "freightAmount", "amount", "receivedAmount", "receivedMode", "paymentType",
  "materialAmount", "materialCost", "materialCostPaid", "materialCostMode", "materialSupplierId",
  "hireRate", "hireAmount",
];
// What the trip form would hold for them on a new trip
const BLANK = { rate: 0, receivedAmount: 0, receivedMode: "cash", materialAmount: 0, materialCost: 0, materialCostPaid: 0, materialCostMode: "cash", materialSupplierId: null, hireRate: 0 };

const hidesTripMoney = (req) => Boolean(req?.staff?.hideTripMoney);

// Trip fields the owner can keep from a staff login: they neither enter nor see them
const DISTANCE_FIELDS = ["tripKm"];
const QUANTITY_FIELDS = ["loadQuantity", "loadUnit", "materialQuantity", "materialUnit"];
const tripFieldRights = (req) => ({
  distance: !req?.staff || req.staff.tripDistance !== false,
  quantity: !req?.staff || req.staff.tripQuantity !== false,
});
// A staff save keeps the fields it may not enter as they were (blank on a new trip)
const keepTripFields = (req, data, old) => {
  const rights = tripFieldRights(req);
  const keep = (field, blank) => { data[field] = old ? old[field] ?? blank : blank; };
  if (!rights.distance) keep("tripKm", 0);
  if (!rights.quantity) {
    keep("loadQuantity", 0);
    keep("loadUnit", "ton");
    keep("materialQuantity", 0);
    keep("materialUnit", "ton");
  }
  return rights;
};

// The money a staff save may not change: kept from the saved trip, or blank on a new one
const keepTripMoney = (data, old) => {
  Object.keys(BLANK).forEach((field) => {
    data[field] = old ? old[field] ?? BLANK[field] : BLANK[field];
  });
  return data;
};

// A trip without its money, for staff with the switch
const redactTrip = (doc) => {
  if (!doc) return doc;
  const copy = { ...doc };
  TRIP_MONEY_FIELDS.forEach((field) => delete copy[field]);
  return copy;
};

// A trip as this login may see it: without its money and the fields kept from them
const tripForStaff = (req, doc) => {
  if (!doc || !req?.staff) return doc;
  const copy = hidesTripMoney(req) ? redactTrip(doc) : { ...doc };
  const rights = tripFieldRights(req);
  if (!rights.distance) DISTANCE_FIELDS.forEach((field) => delete copy[field]);
  if (!rights.quantity) QUANTITY_FIELDS.forEach((field) => delete copy[field]);
  return copy;
};

// An Activity Center line of a trip without its amount or paid / due text
const PAID_PART = /^(Paid|Credit|₹.* due)$/;
const redactTripSummary = (summary) => (summary
  ? { ...summary, amount: 0, detail: String(summary.detail || "").split(" · ").filter((part) => !PAID_PART.test(part)).join(" · ") }
  : summary);

module.exports = { hidesTripMoney, keepTripMoney, keepTripFields, tripFieldRights, redactTrip, tripForStaff, redactTripSummary };
