const express = require("express");
const { Trip } = require("../models");
const crudRouter = require("../utils/crud");
const { crudOptions, bulkRate } = require("../controllers/tripController");
const { ownerOnly } = require("../middleware/auth");

// Trips
const router = express.Router();

// Party page (owner): one rate on many trips at once
router.post("/bulk-rate", ownerOnly, bulkRate);
router.use("/", crudRouter(Trip, crudOptions));

module.exports = router;
