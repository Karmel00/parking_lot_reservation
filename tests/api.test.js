const request = require('supertest');

// Adres aplikacji: CloudFront lub lokalna bramka API.
const API_URL = (
  process.env.LIVE_APP_URL || 'http://localhost'
).replace(/\/$/, '');

// Identyfikatory używane w bazie testowej.
const TEST_PARKING_ID = process.env.TEST_PARKING_ID || 'P';
const TEST_USER_ID = Number(process.env.TEST_USER_ID || 1);

// Rezerwacja rozpoczyna się w przyszłości.
const start = new Date(Date.now() + 48 * 60 * 60 * 1000);
const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);

const reservationDates = {
  start_time: start.toISOString(),
  end_time: end.toISOString()
};

let createdId;
let selectedSpotCode;

describe('Integracja REST API', () => {
  // 1. Healthcheck aplikacji i bazy danych.
  it('zwraca 200 i JSON ze stanem serwisu', async () => {
    const response = await request(API_URL)
      .get('/api/health')
      .expect('Content-Type', /json/)
      .expect(200);

    expect(response.body.service).toBe('reservation-service');
    expect(['UP', 'ok']).toContain(response.body.status);
  });

  // 2. Pobieranie listy rezerwacji.
  it('pobiera listę rezerwacji ze statusem 200 OK', async () => {
    const response = await request(API_URL)
      .get('/api/reservations')
      .expect('Content-Type', /json/)
      .expect(200);

    expect(Array.isArray(response.body)).toBe(true);
  });

  // 3. Tworzenie rezerwacji na podstawie dostępnego miejsca.
  it('tworzy nową rezerwację ze statusem 201 Created', async () => {
    const availableResponse = await request(API_URL)
      .get('/api/reservations/available-spots')
      .query({
        parking_id: TEST_PARKING_ID,
        ...reservationDates
      })
      .expect('Content-Type', /json/)
      .expect(200);

    expect(Array.isArray(availableResponse.body)).toBe(true);
    expect(availableResponse.body.length).toBeGreaterThan(0);

    selectedSpotCode = availableResponse.body[0].spot_code;

    expect(typeof selectedSpotCode).toBe('string');
    expect(selectedSpotCode).toMatch(/^[A-Z]\d{3}$/);

    const newReservation = {
      user_id: TEST_USER_ID,
      parking_spot_id: selectedSpotCode,
      ...reservationDates,
      price: 0
    };

    const response = await request(API_URL)
      .post('/api/reservations')
      .send(newReservation)
      .expect('Content-Type', /json/)
      .expect(201);

    createdId = response.body.id;

    expect(typeof createdId).toBe('string');
    expect(createdId).toMatch(/^PF-\d+$/);
    expect(response.body.user_id).toBe(TEST_USER_ID);
    expect(response.body.parking_spot_id).toBe(selectedSpotCode);
    expect(response.body.status).toBe('active');
  });

  // 4. Pobieranie utworzonej rezerwacji po identyfikatorze.
  it('zwraca utworzoną rezerwację po ID', async () => {
    expect(createdId).toBeDefined();

    const response = await request(API_URL)
      .get(`/api/reservations/${createdId}`)
      .expect('Content-Type', /json/)
      .expect(200);

    expect(response.body.id).toBe(createdId);
    expect(response.body.user_id).toBe(TEST_USER_ID);
    expect(response.body.parking_spot_id).toBe(selectedSpotCode);
    expect(response.body.status).toBe('active');
  });

  // 5. Odrzucanie niepełnych danych.
  it('odrzuca niepełne dane statusem 400', async () => {
    const response = await request(API_URL)
      .post('/api/reservations')
      .send({})
      .expect('Content-Type', /json/)
      .expect(400);

    expect(response.body).toHaveProperty('error');
  });

  // 6. Obsługa nieistniejącej rezerwacji.
  it('zwraca 404 dla nieistniejącej rezerwacji', async () => {
    await request(API_URL)
      .get('/api/reservations/999999999')
      .expect('Content-Type', /json/)
      .expect(404);
  });
});

// Usuwanie rezerwacji testowej po zakończeniu testów.
afterAll(async () => {
  if (createdId) {
    await request(API_URL)
      .delete(`/api/reservations/${createdId}`)
      .expect(200);
  }
});