import React, { useEffect, useMemo, useRef, useState } from 'react';
import Icon from './components/Icons.jsx';
import { plural } from './utils/plural.js';
import {
  ApiError,
  getParkings,
  getReservations,
  getAvailableSpots,
  saveReservation,
  cancelReservation
} from './services/parkingService.js';

const currency = new Intl.NumberFormat('pl-PL', {
  style: 'currency',
  currency: 'PLN',
  maximumFractionDigits: 0
});

// Dopasowuje rezerwację z API do danych parkingu
function enrichReservation(reservation, parkings) {
  const spotCode = String(
    reservation.parking_spot_id ?? reservation.parkingId ?? ''
  );

  const parkingId = spotCode.replace(/\d{3}$/, '');
  const parking = parkings.find((item) => item.id === parkingId);

  return {
    ...reservation,
    parkingId,
    parking_spot_id: spotCode,
    parkingName: parking?.name ?? `Parking ${parkingId}`,
    address: parking?.address ?? 'Brak danych adresowych',
    price: Number(reservation.price ?? 0)
  };
}

function toLocalInput(date) {
  const pad = (n) => String(n).padStart(2, '0');

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function localDatetime(daysForward, hour) {
  const date = new Date();
  date.setDate(date.getDate() + daysForward);
  date.setHours(hour, 0, 0, 0);

  return toLocalInput(date);
}

function userMessage(error) {
  if (error instanceof ApiError) return error.message;

  console.error('Nieoczekiwany błąd:', error);
  return 'Coś poszło nie tak. Spróbuj ponownie.';
}

function getHours(from, to) {
  const interval = (new Date(to).getTime() - new Date(from).getTime()) / 3600000;
  return Number.isFinite(interval) && interval > 0 ? Math.ceil(interval) : 0;
}

// Backend nie sprawdza, czy termin jest w przyszłości – pilnuje tego front
function getRangeError(from, to) {
  if (Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to))) {
    return 'Podaj datę i godzinę rozpoczęcia oraz zakończenia.';
  }

  if (!getHours(from, to)) {
    return 'Data zakończenia musi być późniejsza niż data rozpoczęcia.';
  }

  if (new Date(from).getTime() < Date.now()) {
    return 'Nie można zarezerwować miejsca w przeszłości. Wybierz późniejszy termin.';
  }

  return '';
}

function dateLabel(value) {
  return new Intl.DateTimeFormat('pl-PL', {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(new Date(value));
}

function reservationState(reservation, now = Date.now()) {
  if (reservation.status === 'cancelled') return 'cancelled';
  return new Date(reservation.to).getTime() <= now ? 'finished' : 'active';
}

const RESERVATION_LABELS = { active: 'Aktywna', finished: 'Zakończona', cancelled: 'Anulowana' };
const RESERVATION_ORDER = { active: 0, finished: 1, cancelled: 2 };

function sortReservations(list) {
  const now = Date.now();

  return [...list].sort((a, b) => {
    const stateA = reservationState(a, now);
    const stateB = reservationState(b, now);

    if (stateA !== stateB) return RESERVATION_ORDER[stateA] - RESERVATION_ORDER[stateB];

    const diff = new Date(a.from).getTime() - new Date(b.from).getTime();
    return stateA === 'active' ? diff : -diff;
  });
}

const VIEW_HASHES = { search: '', reservations: 'moje-rezerwacje', admin: 'admin' };
const VIEW_TITLES = {
  search: 'ParkFlow | Rezerwacja miejsc parkingowych',
  reservations: 'Moje rezerwacje | ParkFlow',
  admin: 'Panel administratora | ParkFlow'
};

function viewFromHash() {
  const hash = decodeURIComponent(window.location.hash.replace(/^#/, ''));
  return Object.keys(VIEW_HASHES).find((view) => VIEW_HASHES[view] && VIEW_HASHES[view] === hash) ?? 'search';
}

function ParkingArtwork({ variant }) {
  return <div className={`parking-art parking-art--${variant}`} aria-hidden="true">
    <div className="art-building art-building--first" />
    <div className="art-building art-building--second" />
    <div className="art-street"><span /><span /><span /></div>
    <div className="art-parking-sign">P</div>
    <div className="art-car art-car--one" />
    <div className="art-car art-car--two" />
    <div className="art-shadow" />
  </div>;
}

function Header({ view, setView }) {
  return <header className="site-header">
    <div className="nav-container">
      <button className="brand" onClick={() => setView('search')} aria-label="ParkFlow – strona główna">
        <span className="brand-mark"><Icon name="car" size={24}/></span>
        <span>park<span className="brand-accent">flow</span><span className="brand-dot">.</span></span>
      </button>
      <nav className="main-nav" aria-label="Menu główne">
        <button className={view === 'search' ? 'nav-active' : ''} onClick={() => setView('search')}>Znajdź parking</button>
        <button className={view === 'reservations' ? 'nav-active' : ''} onClick={() => setView('reservations')}>Moje rezerwacje</button>
      </nav>
    </div>
  </header>;
}

function availabilityInfo(availability) {
  switch (availability?.status) {
    case 'ready':
      return availability.count > 0
        ? {
          text: `${availability.count} ${plural(availability.count, 'wolne miejsce', 'wolne miejsca', 'wolnych miejsc')}`,
          low: availability.count <= 10,
          canBook: true
        }
        : { text: 'Brak wolnych miejsc', low: true, canBook: false };
    case 'error':
      return { text: 'Nie udało się sprawdzić dostępności', muted: true, canBook: true };
    case 'invalid':
      return { text: 'Wybierz poprawny termin', muted: true, canBook: false };
    default:
      return { text: 'Sprawdzanie dostępności…', muted: true, canBook: false };
  }
}

function ParkingCard({ parking, availability, onBook }) {
  const info = availabilityInfo(availability);

  return <article className="parking-card">
    <div className="card-cover">
      <ParkingArtwork variant={parking.illustration}/>
      {parking.highlight && <span className="cover-tag"><Icon name="sparkles" size={14}/>{parking.highlight}</span>}
    </div>
    <div className="card-body">
      <div className="card-heading">
        <div>{parking.district && <p className="eyebrow">{parking.district}</p>}<h3>{parking.name}</h3></div>
        <div className="price"><strong>{parking.pricePerHour} zł</strong><span>/ godz.</span></div>
      </div>
      <p className="address"><Icon name="pin" size={17}/>{parking.address}</p>
      <div className="amenities">{parking.features.slice(0, 3).map((name) => <span key={name}>{name}</span>)}</div>
      <div className="card-footer">
        <span className={`availability ${info.low ? 'availability--low' : ''} ${info.muted ? 'availability--muted' : ''}`}>
          <span className="status-dot"/>{info.text}
        </span>
        <button className="book-button" disabled={!info.canBook} onClick={() => onBook(parking)}>
          Rezerwuj <Icon name="arrow" size={18}/>
        </button>
      </div>
    </div>
  </article>;
}

function ReservationModal({
  parking,
  from,
  to,
  onClose,
  onConfirm,
  submitting,
  error,
  rangeError,
  availableSpots,
  availableSpotsLoading,
  availableSpotsError,
  onRetrySpots,
  selectedSpotCode,
  onSpotChange
}) {
  const dialogRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!parking) return undefined;

    const previouslyFocused = document.activeElement;
    dialogRef.current?.focus();

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }

      if (event.key !== 'Tab' || !dialogRef.current) return;

      const focusable = [...dialogRef.current.querySelectorAll('button:not([disabled]), select:not([disabled]), input:not([disabled]), [href]')];
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (previouslyFocused instanceof HTMLElement && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [parking]);

  if (!parking) return null;

  const hours = getHours(from, to);

  return <div className="modal-backdrop" onClick={submitting ? undefined : onClose} role="presentation">
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" ref={dialogRef} tabIndex={-1} onClick={(event) => event.stopPropagation()}>
      <button className="modal-close" onClick={onClose} aria-label="Zamknij" disabled={submitting}>
        <Icon name="close" size={20}/>
      </button>
      <div className="modal-icon"><Icon name="ticket" size={25}/></div>
      <p className="eyebrow">POTWIERDZENIE REZERWACJI</p>
      <h2 id="modal-title">Jeszcze tylko jeden krok</h2>
      <p className="modal-intro">Sprawdź szczegóły przed utworzeniem rezerwacji.</p>
      <div className="spot-selection">
        <label htmlFor="parking-spot">Wybierz miejsce parkingowe</label>

        {availableSpotsLoading && (
          <p className="spot-hint">Sprawdzanie wolnych miejsc…</p>
        )}

        {availableSpotsError && (
          <div className="form-error form-error--action" role="alert">
            <span>{availableSpotsError}</span>
            <button type="button" className="text-button" onClick={onRetrySpots}>Spróbuj ponownie</button>
          </div>
        )}

        {!availableSpotsLoading && !availableSpotsError && (
          <div className="spot-select">
            <select
              id="parking-spot"
              value={selectedSpotCode}
              onChange={(event) => onSpotChange(event.target.value)}
              disabled={submitting || availableSpots.length === 0}
            >
              <option value="">Wybierz miejsce</option>
              {availableSpots.map((spot) => (
                <option key={spot.spot_code} value={spot.spot_code}>
                  {spot.spot_code}
                </option>
              ))}
            </select>
          </div>
        )}

        {!availableSpotsLoading && !availableSpotsError && availableSpots.length > 0 && (
          <p className="spot-hint">Wolne miejsca w tym terminie: {availableSpots.length}</p>
        )}

        {!availableSpotsLoading && !availableSpotsError && availableSpots.length === 0 && (
          <p className="spot-hint spot-hint--empty">Brak wolnych miejsc w wybranym terminie.</p>
        )}
      </div>

      <div className="modal-summary">
        <div><span>Parking</span><strong>{parking.name}</strong></div>
        <div><span>Rozpoczęcie</span><strong>{dateLabel(from)}</strong></div>
        <div><span>Zakończenie</span><strong>{dateLabel(to)}</strong></div>
        <div><span>Czas parkowania</span><strong>{hours} godz.</strong></div>
        <div className="modal-total"><span>Koszt rezerwacji</span><strong>{currency.format(hours * parking.pricePerHour)}</strong></div>
      </div>

      {(error || rangeError) && <p className="form-error" role="alert">{error || rangeError}</p>}

      <button
        className="primary-button primary-button--wide"
        onClick={() => onConfirm(parking)}
        disabled={
          hours <= 0 ||
          Boolean(rangeError) ||
          submitting ||
          !selectedSpotCode ||
          availableSpotsLoading ||
          availableSpotsError ||
          !availableSpots.some((spot) => spot.spot_code === selectedSpotCode)
        }
      >
        {submitting ? 'Zapisywanie...' : 'Potwierdź rezerwację'}
        {!submitting && <Icon name="arrow" size={18}/>}
      </button>
      <p className="modal-note">
        <Icon name="info" size={15}/>
        Rezerwacja miejsca jest bezpłatna.
      </p>
    </div>
  </div>;
}

function App() {
  const [view, setView] = useState(viewFromHash);

  const [parkings, setParkings] = useState([]);
  const [parkingsVersion, setParkingsVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [location, setLocation] = useState('Wrocław');
  const [submittedLocation, setSubmittedLocation] = useState('Wrocław');
  const [startDate, setStartDate] = useState(() => localDatetime(1, 9));
  const [endDate, setEndDate] = useState(() => localDatetime(1, 13));
  const [sortOrder, setSortOrder] = useState('recommended');

  const [availability, setAvailability] = useState({});
  const [availabilityVersion, setAvailabilityVersion] = useState(0);

  const [selectedParking, setSelectedParking] = useState(null);
  const [availableSpots, setAvailableSpots] = useState([]);
  const [availableSpotsLoading, setAvailableSpotsLoading] = useState(false);
  const [availableSpotsError, setAvailableSpotsError] = useState('');
  const [selectedSpotCode, setSelectedSpotCode] = useState('');
  const [spotsVersion, setSpotsVersion] = useState(0);
  const [reservations, setReservations] = useState([]);
  const [reservationsVersion, setReservationsVersion] = useState(0);
  const [reservationsLoading, setReservationsLoading] = useState(false);
  const [reservationsError, setReservationsError] = useState('');
  const [reservationActionLoading, setReservationActionLoading] = useState(false);
  const [reservationActionError, setReservationActionError] = useState('');
  const [confirmCancelId, setConfirmCancelId] = useState(null);
  const [cancellingId, setCancellingId] = useState(null);
  const [toast, setToast] = useState('');

  useEffect(() => {
    const syncView = () => setView(viewFromHash());

    window.addEventListener('hashchange', syncView);
    window.addEventListener('popstate', syncView);

    return () => {
      window.removeEventListener('hashchange', syncView);
      window.removeEventListener('popstate', syncView);
    };
  }, []);

  useEffect(() => {
    document.title = VIEW_TITLES[view];
  }, [view]);

  function navigate(nextView) {
    if (viewFromHash() !== nextView) {
      const hash = VIEW_HASHES[nextView];
      window.history.pushState(null, '', hash ? `#${hash}` : `${window.location.pathname}${window.location.search}`);
    }

    setView(nextView);
    window.scrollTo(0, 0);
  }

  // Pobieranie parkingów
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');

    getParkings()
      .then((data) => {
        if (active) setParkings(data);
      })
      .catch((e) => {
        if (active) setError(userMessage(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [parkingsVersion]);

  // Pobieranie rezerwacji po załadowaniu parkingów
  useEffect(() => {
    if (parkings.length === 0) return;

    let active = true;

    async function fetchReservations() {
      setReservationsLoading(true);
      setReservationsError('');

      try {
        const data = await getReservations();

        if (active) {
          setReservations(data.map((reservation) => enrichReservation(reservation, parkings)));
        }
      } catch (e) {
        if (active) setReservationsError(userMessage(e));
      } finally {
        if (active) setReservationsLoading(false);
      }
    }

    fetchReservations();

    return () => {
      active = false;
    };
  }, [parkings, reservationsVersion]);

  const duration = getHours(startDate, endDate);
  const rangeError = getRangeError(startDate, endDate);

  // Pobieranie wolnych miejsc dla wybranego parkingu i terminu.
  useEffect(() => {
    if (!selectedParking || rangeError) {
      setAvailableSpots([]);
      setSelectedSpotCode('');
      return;
    }

    let active = true;

    async function fetchAvailableSpots() {
      setAvailableSpotsLoading(true);
      setAvailableSpotsError('');
      setSelectedSpotCode('');

      try {
        const data = await getAvailableSpots({
          parkingId: selectedParking.id,
          from: startDate,
          to: endDate
        });

        if (active) {
          setAvailableSpots(data);
          setSelectedSpotCode(data[0]?.spot_code ?? '');
        }
      } catch (e) {
        if (active) {
          setAvailableSpotsError(userMessage(e));
          setAvailableSpots([]);
        }
      } finally {
        if (active) setAvailableSpotsLoading(false);
      }
    }

    fetchAvailableSpots();

    return () => {
      active = false;
    };
  }, [selectedParking, startDate, endDate, rangeError, spotsVersion]);

  useEffect(() => {
    if (parkings.length === 0) return;

    if (rangeError) {
      setAvailability(Object.fromEntries(parkings.map((p) => [p.id, { status: 'invalid' }])));
      return;
    }

    let active = true;
    setAvailability(Object.fromEntries(parkings.map((p) => [p.id, { status: 'loading' }])));

    const timer = setTimeout(async () => {
      const results = await Promise.allSettled(
        parkings.map((p) => getAvailableSpots({ parkingId: p.id, from: startDate, to: endDate }))
      );

      if (!active) return;

      setAvailability(Object.fromEntries(parkings.map((p, i) => [
        p.id,
        results[i].status === 'fulfilled'
          ? { status: 'ready', count: results[i].value.length }
          : { status: 'error' }
      ])));
    }, 300);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [parkings, startDate, endDate, rangeError, availabilityVersion]);

  const filteredParkings = useMemo(() => {
    const phrase = submittedLocation.trim().toLocaleLowerCase('pl-PL');

    const items = parkings.filter((p) =>
      `${p.name} ${p.address} ${p.city} ${p.district}`
        .toLocaleLowerCase('pl-PL')
        .includes(phrase)
    );

    if (sortOrder === 'price') items.sort((a, b) => a.pricePerHour - b.pricePerHour);
    if (sortOrder === 'availability') {
      const freeCount = (id) => availability[id]?.status === 'ready' ? availability[id].count : -1;
      items.sort((a, b) => freeCount(b.id) - freeCount(a.id));
    }

    return items;
  }, [parkings, submittedLocation, sortOrder, availability]);

  const sortedReservations = useMemo(() => sortReservations(reservations), [reservations]);

  const parkingsCountLabel = `${filteredParkings.length} ${plural(filteredParkings.length, 'parking', 'parkingi', 'parkingów')}`;

  function search(event) {
    event.preventDefault();
    setSubmittedLocation(location);
  }

  // Tworzenie rezerwacji przez API
    async function confirmReservation(parking) {
    if (!selectedSpotCode) {
      setReservationActionError('Wybierz miejsce parkingowe.');
      return;
    }

    if (!availableSpots.some((spot) => spot.spot_code === selectedSpotCode)) {
      setReservationActionError('Wybrane miejsce nie jest już dostępne. Odśwież listę miejsc.');
      return;
    }

    const currentRangeError = getRangeError(startDate, endDate);
    if (currentRangeError) {
      setReservationActionError(currentRangeError);
      return;
    }

    setReservationActionLoading(true);
    setReservationActionError('');
    setReservationsError('');

    try {
      const saved = await saveReservation({
        parkingSpotId: selectedSpotCode,
        from: startDate,
        to: endDate
      });

      const newReservation = enrichReservation(saved, parkings);

      setReservations((prev) => [newReservation, ...prev]);
      setAvailabilityVersion((v) => v + 1);
      setSelectedParking(null);
      setSelectedSpotCode('');
      setAvailableSpots([]);
      setToast(`Rezerwacja potwierdzona. Numer rezerwacji: ${saved.id}`);
      navigate('reservations');
    } catch (e) {
      setReservationActionError(userMessage(e));

      if (e.status === 409 || e.status === 404) {
        setSpotsVersion((v) => v + 1);
        setAvailabilityVersion((v) => v + 1);
      }
    } finally {
      setReservationActionLoading(false);
    }
  }

  // Anulowanie rezerwacji przez API
  async function handleCancelReservation(reservation) {
    setConfirmCancelId(null);
    setCancellingId(reservation.id);
    setReservationsError('');
    setToast('');

    try {
      const updated = await cancelReservation(reservation);
      const normalized = enrichReservation(updated, parkings);

      setReservations((prev) =>
        prev.map((r) => r.id === reservation.id ? normalized : r)
      );

      setAvailabilityVersion((v) => v + 1);
      setToast('Rezerwacja została anulowana.');
    } catch (e) {
      setReservationsError(userMessage(e));
    } finally {
      setCancellingId(null);
    }
  }

  return <div className="app-shell">
    <Header
      view={view}
      setView={(newView) => {
        navigate(newView);
        setToast('');
        setReservationActionError('');
      }}
    />

    {view === 'search' && <>
      <section className="hero">
        <div className="hero-inner">
          <div className="hero-copy">
            <div className="hero-label">
              <span className="hero-label-dot"/> REZERWACJA ONLINE · POLSKA
            </div>
            <h1>Twoje miejsce.<br/><span>Zanim dojedziesz.</span></h1>
            <p>Wybierz parking, sprawdź dostępność i zarezerwuj miejsce w kilka chwil. Bez krążenia po mieście.</p>
            <div className="hero-benefits">
              <span><Icon name="check" size={16}/> Szybkie wyszukiwanie</span>
              <span><Icon name="check" size={16}/> Przejrzyste ceny</span>
            </div>
          </div>
          <div className="hero-graphic" aria-hidden="true">
            <div className="hero-circle hero-circle--outer"/>
            <div className="hero-circle hero-circle--inner"/>
            <div className="hero-board">
              <div className="hero-board-top"><span>PARKFLOW</span><span>24/7</span></div>
              <div className="hero-parking-grid">
                <div className="slot slot--taken">P</div>
                <div className="slot slot--free">✓</div>
                <div className="slot slot--free">✓</div>
                <div className="slot slot--taken">P</div>
                <div className="slot slot--free">✓</div>
                <div className="slot slot--free">✓</div>
              </div>
              <div className="hero-board-footer"><span className="tiny-dot"/> WOLNE MIEJSCA</div>
            </div>
            <div className="hero-float">
              <span className="float-icon"><Icon name="check" size={20}/></span>
              <span><strong>Miejsce dostępne!</strong><small>Rezerwacja w kilka kliknięć</small></span>
            </div>
          </div>
        </div>
      </section>

      <main className="main-container">
        <form className="search-panel" onSubmit={search}>
          <div className="search-field search-field--location">
            <label htmlFor="location"><Icon name="pin" size={18}/> Lokalizacja</label>
            <input id="location" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Miasto lub nazwa parkingu"/>
          </div>
          <div className="form-divider"/>
          <div className="search-field">
            <label htmlFor="date-from"><Icon name="calendar" size={18}/> Od kiedy?</label>
            <input id="date-from" type="datetime-local" value={startDate} min={toLocalInput(new Date())} onChange={(e) => setStartDate(e.target.value)} required/>
          </div>
          <div className="form-divider"/>
          <div className="search-field">
            <label htmlFor="date-to"><Icon name="clock" size={18}/> Do kiedy?</label>
            <input id="date-to" type="datetime-local" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} required/>
          </div>
          <button className="primary-button search-submit" type="submit">
            <Icon name="search" size={19}/> Szukaj miejsc
          </button>
        </form>

        {rangeError && <p className="form-error" role="alert">{rangeError}</p>}

        <div className="section-header">
          <div>
            <div className="section-overline">ODKRYJ PARKINGI</div>
            <h2>Dostępne miejsca <span>w Twojej okolicy</span></h2>
            <p>{loading ? 'Wczytywanie danych...' : rangeError ? parkingsCountLabel : `${parkingsCountLabel} · ${duration} godz. parkowania`}</p>
          </div>
          <label className="sort-field">
            <Icon name="filter" size={18}/>
            <select aria-label="Sortuj parkingi" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)}>
              <option value="recommended">Polecane</option>
              <option value="price">Najtańsze</option>
              <option value="availability">Najwięcej miejsc</option>
            </select>
          </label>
        </div>

        {error && (
          <div className="notice error" role="alert">
            <span>{error}</span>
            <button type="button" className="text-button" onClick={() => setParkingsVersion((v) => v + 1)}>Spróbuj ponownie</button>
          </div>
        )}

        {Object.values(availability).some((item) => item.status === 'error') && (
          <div className="notice error" role="alert">
            <span>Nie udało się sprawdzić dostępności niektórych parkingów.</span>
            <button type="button" className="text-button" onClick={() => setAvailabilityVersion((v) => v + 1)}>Spróbuj ponownie</button>
          </div>
        )}

        {!loading && !error && filteredParkings.length === 0 && (
          <div className="empty-state">
            <Icon name="search" size={34}/>
            <h3>Nie znaleźliśmy parkingów</h3>
            <p>Spróbuj wpisać „Wrocław” lub nazwę dzielnicy.</p>
          </div>
        )}

        <div className="parking-grid">
          {filteredParkings.map((parking) => (
            <ParkingCard
              key={parking.id}
              parking={parking}
              availability={availability[parking.id]}
              onBook={setSelectedParking}
            />
          ))}
        </div>

      </main>
    </>}

    {view === 'reservations' && (
      <main className="main-container secondary-main">
        <div className="secondary-header">
          <div className="section-overline">TWOJE MIEJSCA</div>
          <h1>Moje rezerwacje</h1>
          <p>Twoje nadchodzące i zakończone rezerwacje.</p>
        </div>

        {toast && <div className="success-toast" role="status"><Icon name="check" size={18}/>{toast}</div>}

        {reservationsError && reservations.length > 0 && <p className="notice error" role="alert">{reservationsError}</p>}

        {reservationsLoading ? (
          <div className="empty-state">
            <Icon name="ticket" size={36}/>
            <h3>Wczytywanie rezerwacji...</h3>
          </div>
        ) : reservationsError && reservations.length === 0 ? (
          <div className="empty-state">
            <Icon name="info" size={36}/>
            <h3>Nie udało się pobrać rezerwacji</h3>
            <p>{reservationsError}</p>
            <button className="primary-button" onClick={() => setReservationsVersion((v) => v + 1)}>
              Spróbuj ponownie
            </button>
          </div>
        ) : reservations.length === 0 ? (
          <div className="empty-state">
            <Icon name="ticket" size={36}/>
            <h3>Nie masz jeszcze rezerwacji</h3>
            <p>Wybierz parking, aby utworzyć pierwszą rezerwację.</p>
            <button className="primary-button" onClick={() => navigate('search')}>
              Znajdź parking <Icon name="arrow" size={18}/>
            </button>
          </div>
        ) : (
          <div className="reservations-list" role="list" aria-label="Lista rezerwacji">
            {sortedReservations.map((r) => {
              const state = reservationState(r);

              return <article className="reservation-row" role="listitem" key={r.id}>
                <span className="reservation-icon"><Icon name="car" size={24}/></span>
                <div className="reservation-detail">
                  <h3>
                    {r.parkingName}
                    <span className={`booking-badge ${state === 'active' ? '' : `booking-badge--${state}`}`}>
                      {RESERVATION_LABELS[state]}
                    </span>
                  </h3>
                  <p>{r.address}</p>
                  <small>{dateLabel(r.from)} — {dateLabel(r.to)} · <span className="reservation-ref">Nr <span className="reservation-number">{r.id}</span></span></small>
                </div>
                <div className="reservation-actions">
                  <strong>{currency.format(r.price)}</strong>
                  {state === 'active' && (
                    cancellingId === r.id ? (
                      <button disabled>Anulowanie…</button>
                    ) : confirmCancelId === r.id ? (
                      <div className="cancel-confirm">
                        <span>Anulować rezerwację?</span>
                        <button className="cancel-confirm-yes" onClick={() => handleCancelReservation(r)}>Tak, anuluj</button>
                        <button className="cancel-confirm-no" onClick={() => setConfirmCancelId(null)} autoFocus>Nie</button>
                      </div>
                    ) : (
                      <button onClick={() => setConfirmCancelId(r.id)}>Anuluj</button>
                    )
                  )}
                </div>
              </article>;
            })}
          </div>
        )}
      </main>
    )}

    {/* Panel administratora: bez linku w menu, otwierany adresem #admin */}
    {view === 'admin' && (
      <main className="main-container secondary-main">
        <div className="secondary-header">
          <div className="section-overline">PANEL ADMINISTRATORA</div>
          <h1>Przegląd parkingów</h1>
          <p>
            Wolne miejsca w terminie wybranym w wyszukiwarce:{' '}
            {rangeError ? 'wybierz poprawny termin na stronie głównej.' : `${dateLabel(startDate)} – ${dateLabel(endDate)}.`}
          </p>
        </div>
        <div className="admin-stats">
          <div><span>Parkingi</span><strong>{parkings.length}</strong></div>
          <div><span>Łączna liczba miejsc</span><strong>{parkings.reduce((sum, p) => sum + p.totalSpots, 0)}</strong></div>
          <div>
            <span>Wolne w wybranym terminie</span>
            <strong>
              {parkings.length > 0 && parkings.every((p) => availability[p.id]?.status === 'ready')
                ? parkings.reduce((sum, p) => sum + availability[p.id].count, 0)
                : '—'}
            </strong>
          </div>
        </div>
        <div className="table-wrap">
          <table className="admin-table">
            <thead>
              <tr><th>Parking</th><th>Miasto</th><th>Wszystkie miejsca</th><th>Wolne w terminie</th><th>Stawka</th></tr>
            </thead>
            <tbody>
              {parkings.map((p) => (
                <tr key={p.id}>
                  <td><strong>{p.name}</strong><small>{p.id}</small></td>
                  <td>{p.city}</td>
                  <td>{p.totalSpots}</td>
                  <td>{availability[p.id]?.status === 'ready' ? availability[p.id].count : '—'}</td>
                  <td>{currency.format(p.pricePerHour)}/h</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="admin-disclaimer">
          <Icon name="info" size={18}/> Panel jest tylko do odczytu.
        </p>
      </main>
    )}

    <footer className="site-footer">
      <div className="footer-inner">
        <span>© 2026 ParkFlow</span>
      </div>
    </footer>

    <ReservationModal
      parking={selectedParking}
      from={startDate}
      to={endDate}
      onClose={() => {
        if (!reservationActionLoading) {
          setSelectedParking(null);
          setReservationActionError('');
        }
      }}
      onConfirm={confirmReservation}
      submitting={reservationActionLoading}
      error={reservationActionError}
      rangeError={rangeError}
      availableSpots={availableSpots}
      availableSpotsLoading={availableSpotsLoading}
      availableSpotsError={availableSpotsError}
      onRetrySpots={() => setSpotsVersion((v) => v + 1)}
      selectedSpotCode={selectedSpotCode}
      onSpotChange={setSelectedSpotCode}
    />
  </div>;
}

export default App;