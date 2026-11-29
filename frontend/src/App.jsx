import React, { useEffect, useMemo, useState } from 'react';
import Icon from './components/Icons.jsx';
import {
  getParkings,
  getReservations,
  getAvailableSpots,
  saveReservation,
  cancelReservation,
  useMockApi
} from './services/parkingService.js';

const currency = new Intl.NumberFormat('pl-PL', {
  style: 'currency',
  currency: 'PLN',
  maximumFractionDigits: 0
});

// Dopasowuje rezerwację z API do danych parkingu z pliku JSON
function enrichReservation(reservation, parkings) {
  const spotCode = String(
    reservation.parking_spot_id ?? reservation.parkingId ?? ''
  );

  const parkingId = spotCode.charAt(0);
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

function localDatetime(daysForward, hour) {
  const date = new Date();
  date.setDate(date.getDate() + daysForward);
  date.setHours(hour, 0, 0, 0);

  const pad = (n) => String(n).padStart(2, '0');

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getHours(from, to) {
  const interval = (new Date(to).getTime() - new Date(from).getTime()) / 3600000;
  return Number.isFinite(interval) && interval > 0 ? Math.ceil(interval) : 0;
}

function hasOverlap(aStart, aEnd, bStart, bEnd) {
  return new Date(aStart) < new Date(bEnd) && new Date(aEnd) > new Date(bStart);
}

function dateLabel(value) {
  return new Intl.DateTimeFormat('pl-PL', {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(new Date(value));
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
        <button className={view === 'admin' ? 'nav-active' : ''} onClick={() => setView('admin')}>Panel administratora</button>
      </nav>
      <div className="header-right">
        <span className="demo-pill"><span className="demo-indicator"/>Wersja demonstracyjna</span>
        <span className="avatar" title="Użytkownik demonstracyjny">D</span>
      </div>
    </div>
  </header>;
}

function ParkingCard({ parking, freeSpots, onBook }) {
  return <article className="parking-card">
    <div className="card-cover">
      <ParkingArtwork variant={parking.illustration}/>
      <span className="cover-tag"><Icon name="sparkles" size={14}/>{parking.highlight}</span>
    </div>
    <div className="card-body">
      <div className="card-heading">
        <div><p className="eyebrow">{parking.district}</p><h3>{parking.name}</h3></div>
        <div className="price"><strong>{parking.pricePerHour} zł</strong><span>/ godz.</span></div>
      </div>
      <p className="address"><Icon name="pin" size={17}/>{parking.address}</p>
      <div className="amenities">{parking.features.slice(0, 3).map((name) => <span key={name}>{name}</span>)}</div>
      <div className="card-footer">
        <span className={`availability ${freeSpots <= 10 ? 'availability--low' : ''}`}>
          <span className="status-dot"/>{freeSpots} wolnych miejsc
        </span>
        <button className="book-button" disabled={freeSpots <= 0} onClick={() => onBook(parking)}>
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
  availableSpots,
  availableSpotsLoading,
  availableSpotsError,
  selectedSpotCode,
  onSpotChange
}) {
  if (!parking) return null;

  const hours = getHours(from, to);

  return <div className="modal-backdrop" onClick={submitting ? undefined : onClose} role="presentation">
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" onClick={(event) => event.stopPropagation()}>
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
          <p>Ładowanie dostępnych miejsc...</p>
        )}

        {availableSpotsError && (
          <p className="form-error" role="alert">{availableSpotsError}</p>
        )}

        {!availableSpotsLoading && !availableSpotsError && (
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
        )}

        {!availableSpotsLoading && !availableSpotsError && availableSpots.length === 0 && (
          <p>Brak wolnych miejsc w wybranym terminie.</p>
        )}
      </div>

      <div className="modal-summary">
        <div><span>Parking</span><strong>{parking.name}</strong></div>
        <div><span>Rozpoczęcie</span><strong>{dateLabel(from)}</strong></div>
        <div><span>Zakończenie</span><strong>{dateLabel(to)}</strong></div>
        <div><span>Czas parkowania</span><strong>{hours} godz.</strong></div>
        <div className="modal-total"><span>Koszt rezerwacji</span><strong>{currency.format(0)}</strong></div>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}

      <button
        className="primary-button primary-button--wide"
        onClick={() => onConfirm(parking)}
        disabled={
          hours <= 0 ||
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
        Rezerwacja zostanie zapisana w bazie danych. Płatności nie są obecnie obsługiwane.
      </p>
    </div>
  </div>;
}

function App() {
  const [view, setView] = useState('search');

  const [parkings, setParkings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [location, setLocation] = useState('Wrocław');
  const [submittedLocation, setSubmittedLocation] = useState('Wrocław');
  const [startDate, setStartDate] = useState(() => localDatetime(1, 9));
  const [endDate, setEndDate] = useState(() => localDatetime(1, 13));
  const [searchError, setSearchError] = useState('');
  const [sortOrder, setSortOrder] = useState('recommended');

  const [selectedParking, setSelectedParking] = useState(null);
  const [availableSpots, setAvailableSpots] = useState([]);
  const [availableSpotsLoading, setAvailableSpotsLoading] = useState(false);
  const [availableSpotsError, setAvailableSpotsError] = useState('');
  const [selectedSpotCode, setSelectedSpotCode] = useState('');
  const [reservations, setReservations] = useState([]);
  const [reservationsLoading, setReservationsLoading] = useState(false);
  const [reservationsError, setReservationsError] = useState('');
  const [reservationActionLoading, setReservationActionLoading] = useState(false);
  const [reservationActionError, setReservationActionError] = useState('');
  const [toast, setToast] = useState('');

  // Pobieranie parkingów
  useEffect(() => {
    let active = true;

    getParkings()
      .then((data) => {
        if (active) setParkings(data);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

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
        if (active) setReservationsError(e.message);
      } finally {
        if (active) setReservationsLoading(false);
      }
    }

    fetchReservations();

    return () => {
      active = false;
    };
  }, [parkings]);

    const duration = getHours(startDate, endDate);

  // Pobieranie wolnych miejsc dla wybranego parkingu i terminu.
  useEffect(() => {
    if (!selectedParking || !duration) {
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
          setAvailableSpotsError(e.message);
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
  }, [selectedParking, startDate, endDate, duration]);

  const remaining = (parking) => Math.max(
    0,
    parking.availableSpots - reservations.filter(
      (r) =>
        r.parkingId === parking.id &&
        r.status === 'active' &&
        hasOverlap(r.from, r.to, startDate, endDate)
    ).length
  );


  const filteredParkings = useMemo(() => {
    const phrase = submittedLocation.trim().toLocaleLowerCase('pl-PL');

    const items = parkings.filter((p) =>
      `${p.name} ${p.address} ${p.city} ${p.district}`
        .toLocaleLowerCase('pl-PL')
        .includes(phrase)
    );

    if (sortOrder === 'price') items.sort((a, b) => a.pricePerHour - b.pricePerHour);
    if (sortOrder === 'availability') items.sort((a, b) => b.availableSpots - a.availableSpots);

    return items;
  }, [parkings, submittedLocation, sortOrder]);

  const activeReservations = reservations.filter((r) => r.status === 'active');

  function search(event) {
    event.preventDefault();

    if (!duration) {
      setSearchError('Data zakończenia musi być późniejsza niż data rozpoczęcia.');
      return;
    }

    setSearchError('');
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
      setSelectedParking(null);
      setSelectedSpotCode('');
      setAvailableSpots([]);
      setToast(`Rezerwacja potwierdzona. Numer rezerwacji: ${saved.id}`);
      setView('reservations');
    } catch (e) {
      setReservationActionError(e.message);
    } finally {
      setReservationActionLoading(false);
    }
  }

  // Anulowanie rezerwacji przez API
  async function handleCancelReservation(reservation) {
    setReservationActionLoading(true);
    setReservationsError('');
    setToast('');

    try {
      const updated = await cancelReservation(reservation);
      const normalized = enrichReservation(updated, parkings);

      setReservations((prev) =>
        prev.map((r) => r.id === reservation.id ? normalized : r)
      );

      setToast('Rezerwacja została anulowana.');
    } catch (e) {
      setReservationsError(e.message);
    } finally {
      setReservationActionLoading(false);
    }
  }

  return <div className="app-shell">
    <Header
      view={view}
      setView={(newView) => {
        setView(newView);
        setToast('');
        setReservationActionError('');
      }}
    />

    {view === 'search' && <>
      <section className="hero">
        <div className="hero-inner">
          <div className="hero-copy">
            <div className="hero-label">
              <span className="hero-label-dot"/> PROJEKT ZESPOŁOWY · AWS CLOUD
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
            <input id="date-from" type="datetime-local" value={startDate} onChange={(e) => setStartDate(e.target.value)} required/>
          </div>
          <div className="form-divider"/>
          <div className="search-field">
            <label htmlFor="date-to"><Icon name="clock" size={18}/> Do kiedy?</label>
            <input id="date-to" type="datetime-local" value={endDate} onChange={(e) => setEndDate(e.target.value)} required/>
          </div>
          <button className="primary-button search-submit" type="submit">
            <Icon name="search" size={19}/> Szukaj miejsc
          </button>
        </form>

        {searchError && <p className="form-error" role="alert">{searchError}</p>}

        <div className="section-header">
          <div>
            <div className="section-overline">ODKRYJ PARKINGI</div>
            <h2>Dostępne miejsca <span>w Twojej okolicy</span></h2>
            <p>{loading ? 'Wczytywanie danych...' : `${filteredParkings.length} parkingów · ${duration} godz. parkowania · dane demonstracyjne`}</p>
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

        {error && <p className="notice error" role="alert">Błąd pobierania danych: {error}</p>}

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
              freeSpots={remaining(parking)}
              onBook={setSelectedParking}
            />
          ))}
        </div>

        <aside className="info-strip">
          <div className="info-icon"><Icon name="shield" size={23}/></div>
          <div>
            <strong>Dane parkingów – tryb demonstracyjny</strong>
            <p>Lista parkingów, ceny i dostępność pochodzą z lokalnego pliku JSON. Rezerwacje są obsługiwane przez API.</p>
          </div>
          <span className="info-tag">PARKING MOCK DATA</span>
        </aside>
      </main>
    </>}

    {view === 'reservations' && (
      <main className="main-container secondary-main">
        <div className="secondary-header">
          <div className="section-overline">TWOJE MIEJSCA</div>
          <h1>Moje rezerwacje</h1>
          <p>Rezerwacje pobierane z bazy danych.</p>
        </div>

        {toast && <div className="success-toast" role="status"><Icon name="check" size={18}/>{toast}</div>}

        {reservationsError && <p className="notice error" role="alert">Błąd: {reservationsError}</p>}

        {reservationsLoading ? (
          <div className="empty-state">
            <Icon name="ticket" size={36}/>
            <h3>Wczytywanie rezerwacji...</h3>
          </div>
        ) : reservationsError && reservations.length === 0 ? (
          <div className="empty-state">
            <Icon name="info" size={36}/>
            <h3>Nie udało się pobrać rezerwacji</h3>
            <p>Sprawdź połączenie z API i spróbuj ponownie po jego przywróceniu.</p>
          </div>
        ) : reservations.length === 0 ? (
          <div className="empty-state">
            <Icon name="ticket" size={36}/>
            <h3>Nie masz jeszcze rezerwacji</h3>
            <p>Wybierz parking, aby utworzyć pierwszą rezerwację.</p>
            <button className="primary-button" onClick={() => setView('search')}>
              Znajdź parking <Icon name="arrow" size={18}/>
            </button>
          </div>
        ) : (
          <div className="reservations-list" role="list" aria-label="Lista rezerwacji">
            {reservations.map((r) => (
              <article className="reservation-row" role="listitem" key={r.id}>
                <span className="reservation-icon"><Icon name="car" size={24}/></span>
                <div className="reservation-detail">
                  <h3>
                    {r.parkingName}
                    <span className={`booking-badge ${r.status === 'active' ? '' : 'booking-badge--cancelled'}`}>
                      {r.status === 'active' ? 'Aktywna' : 'Anulowana'}
                    </span>
                  </h3>
                  <p>{r.address}</p>
                  <small>{dateLabel(r.from)} — {dateLabel(r.to)} · Nr <span className="reservation-number">{r.id}</span></small>
                </div>
                <div className="reservation-actions">
                  <strong>{currency.format(r.price)}</strong>
                  {r.status === 'active' && (
                    <button
                      onClick={() => handleCancelReservation(r)}
                      disabled={reservationActionLoading}
                    >
                      {reservationActionLoading ? 'Przetwarzanie...' : 'Anuluj'}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </main>
    )}

    {view === 'admin' && (
      <main className="main-container secondary-main">
        <div className="secondary-header">
          <div className="section-overline">PANEL ADMINISTRATORA · WIDOK DEMO</div>
          <h1>Zarządzanie parkingami</h1>
          <p>Podgląd obiektów na podstawie danych z lokalnego pliku JSON. Edycja będzie wymagać API oraz logowania.</p>
        </div>
        <div className="admin-stats">
          <div><span>Parkingi</span><strong>{parkings.length}</strong></div>
          <div><span>Łączna liczba miejsc</span><strong>{parkings.reduce((sum, p) => sum + p.totalSpots, 0)}</strong></div>
          <div><span>Wolne miejsca (mock)</span><strong>{parkings.reduce((sum, p) => sum + p.availableSpots, 0)}</strong></div>
        </div>
        <div className="table-wrap">
          <table className="admin-table">
            <thead>
              <tr><th>Parking</th><th>Miasto</th><th>Wszystkie miejsca</th><th>Wolne (mock)</th><th>Stawka</th></tr>
            </thead>
            <tbody>
              {parkings.map((p) => (
                <tr key={p.id}>
                  <td><strong>{p.name}</strong><small>{p.id}</small></td>
                  <td>{p.city}</td>
                  <td>{p.totalSpots}</td>
                  <td>{p.availableSpots}</td>
                  <td>{currency.format(p.pricePerHour)}/h</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="admin-disclaimer">
          <Icon name="info" size={18}/> Zarządzanie parkingami i logowanie nie należą do obecnego zakresu funkcjonalnego.
        </p>
      </main>
    )}

    <footer className="site-footer">
      <div className="footer-inner">
        <span>© 2026 ParkFlow · Projekt zespołowy</span>
        <span>
          React + Vite <span className="footer-separator">•</span>
          AWS – architektura docelowa <span className="footer-separator">•</span>
          {useMockApi ? 'Tryb MOCK' : 'Tryb API'}
        </span>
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
      availableSpots={availableSpots}
      availableSpotsLoading={availableSpotsLoading}
      availableSpotsError={availableSpotsError}
      selectedSpotCode={selectedSpotCode}
      onSpotChange={setSelectedSpotCode}
    />
  </div>;
}

export default App;