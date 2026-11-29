import mockParkings from '../data/parkings.json';

// Konfiguracja API
const apiBaseUrl = import.meta.env.VITE_API_BASE_URL;
const useMockApi = import.meta.env.VITE_USE_MOCK_API === 'true';

const MESSAGES = {
  network: 'Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.',
  server: 'Serwis jest chwilowo niedostępny. Spróbuj ponownie za chwilę.'
};

export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const getApiUrl = (endpoint) => {
  if (!apiBaseUrl) {
    console.error('Brak VITE_API_BASE_URL – skonfiguruj zmienne środowiskowe frontendu.');
    throw new ApiError(MESSAGES.server);
  }

  return `${apiBaseUrl.replace(/\/$/, '')}/${endpoint}`;
};

async function request(endpoint, options = {}, statusMessages = {}, { expectList = false } = {}) {
  const label = `API ${options.method ?? 'GET'} /${endpoint}`;
  let response;

  try {
    response = await fetch(getApiUrl(endpoint), options);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    console.error(`${label}: brak połączenia`, error);
    throw new ApiError(MESSAGES.network);
  }

  if (!response.ok) {
    const details = await response.text().catch(() => '');
    console.error(`${label}: HTTP ${response.status}`, details);

    const message = response.status >= 500
      ? MESSAGES.server
      : statusMessages[response.status] ?? statusMessages.default ?? MESSAGES.server;

    throw new ApiError(message, response.status);
  }

  let data;

  try {
    data = await response.json();
  } catch (error) {
    console.error(`${label}: odpowiedź nie jest poprawnym JSON-em`, error);
    throw new ApiError(MESSAGES.server);
  }

  if (expectList && !Array.isArray(data)) {
    console.error(`${label}: oczekiwano listy, otrzymano`, data);
    throw new ApiError(MESSAGES.server);
  }

  return data;
}

// Pola opcjonalne w bazie (district, highlight, illustration) mogą przyjść jako null
function normalizeParking(parking) {
  return {
    ...parking,
    id: String(parking.id),
    district: parking.district ?? '',
    highlight: parking.highlight ?? '',
    illustration: parking.illustration || 'center',
    features: Array.isArray(parking.features) ? parking.features : [],
    pricePerHour: Number(parking.pricePerHour ?? 0),
    totalSpots: Number(parking.totalSpots ?? 0)
  };
}

// Pobieranie parkingów
export async function getParkings() {
  if (useMockApi) {
    return mockParkings.map(normalizeParking);
  }

  const parkings = await request('parkings', {}, {
    default: 'Nie udało się wczytać listy parkingów.'
  }, { expectList: true });

  return parkings.map(normalizeParking);
}

// Pobieranie wszystkich rezerwacji
export async function getReservations() {
  return request('reservations', {}, {
    default: 'Nie udało się wczytać rezerwacji.'
  }, { expectList: true });
}

// Pobieranie wolnych miejsc dla parkingu i wybranego terminu
export async function getAvailableSpots({ parkingId, from, to }) {
  const params = new URLSearchParams({
    parking_id: parkingId,
    start_time: new Date(from).toISOString(),
    end_time: new Date(to).toISOString()
  });

  return request(`reservations/available-spots?${params}`, {}, {
    400: 'Nieprawidłowy termin. Sprawdź datę rozpoczęcia i zakończenia.',
    default: 'Nie udało się sprawdzić wolnych miejsc.'
  }, { expectList: true });
}

// Tworzenie rezerwacji konkretnego miejsca, np. P001
export async function saveReservation({ parkingSpotId, from, to }) {
  if (
    typeof parkingSpotId !== 'string' ||
    !/^[A-Z][A-Z0-9]*\d{3}$/.test(parkingSpotId)
  ) {
    throw new ApiError('Nieprawidłowy kod miejsca parkingowego.');
  }

  return request('reservations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      user_id: 1,
      parking_spot_id: parkingSpotId,
      start_time: new Date(from).toISOString(),
      end_time: new Date(to).toISOString()
    })
  }, {
    409: 'To miejsce zostało przed chwilą zajęte. Odświeżyliśmy listę – wybierz miejsce i potwierdź ponownie.',
    404: 'To miejsce jest już niedostępne. Odświeżyliśmy listę – wybierz miejsce i potwierdź ponownie.',
    default: 'Nie udało się zapisać rezerwacji. Sprawdź wybrany termin.'
  });
}

// Anulowanie rezerwacji przez zmianę statusu na cancelled
export async function cancelReservation(reservation) {
  const reservationId = String(reservation.id).replace(/^PF-/, '');
  const parkingSpotId = reservation.parking_spot_id ?? reservation.parkingId;

  if (!/^\d+$/.test(reservationId) || Number(reservationId) <= 0) {
    throw new ApiError('Nieprawidłowy identyfikator rezerwacji.');
  }

  if (
    typeof parkingSpotId !== 'string' ||
    !/^[A-Z][A-Z0-9]*\d{3}$/.test(parkingSpotId)
  ) {
    throw new ApiError('Nieprawidłowy kod miejsca parkingowego.');
  }

  return request(`reservations/${reservationId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      user_id: reservation.user_id ?? null,
      parking_spot_id: parkingSpotId,
      start_time: new Date(reservation.from).toISOString(),
      end_time: new Date(reservation.to).toISOString(),
      price: reservation.price ?? 0,
      status: 'cancelled'
    })
  }, {
    404: 'Nie znaleziono tej rezerwacji. Odśwież listę rezerwacji.',
    default: 'Nie udało się anulować rezerwacji. Spróbuj ponownie.'
  });
}