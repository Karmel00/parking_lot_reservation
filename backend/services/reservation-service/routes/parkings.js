const express = require('express');
const router = express.Router();

const { getParkings } = require('../controllers/parkingController');

router.get('/', getParkings);

module.exports = router;