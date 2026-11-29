const pool = require('../config/database');

// GET /api/parkings
const getParkings = async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT
                id,
                name,
                address,
                district,
                city,
                price_per_hour,
                total_spots,
                features,
                highlight,
                illustration
             FROM parkings
             ORDER BY id ASC`
        );

        const parkings = result.rows.map((row) => ({
            id: row.id,
            name: row.name,
            address: row.address,
            district: row.district,
            city: row.city,
            pricePerHour: Number(row.price_per_hour),
            totalSpots: Number(row.total_spots),
            features: row.features,
            highlight: row.highlight,
            illustration: row.illustration
        }));

        res.status(200).json(parkings);
    } catch (error) {
        console.error('Get parkings error:', error.message);

        res.status(500).json({
            error: 'Nie udało się pobrać parkingów.'
        });
    }
};

module.exports = {
    getParkings
};