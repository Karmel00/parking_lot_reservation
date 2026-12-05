# Parking Lot Reservation

[![CI](https://github.com/Karmel00/parking_lot_reservation/actions/workflows/ci.yml/badge.svg)](https://github.com/Karmel00/parking_lot_reservation/actions/workflows/ci.yml)
[![CD](https://github.com/Karmel00/parking_lot_reservation/actions/workflows/cd.yml/badge.svg)](https://github.com/Karmel00/parking_lot_reservation/actions/workflows/cd.yml)
![AWS](https://img.shields.io/badge/AWS-eu--west--1-FF9900?logo=amazonaws&logoColor=white)

**Live URL:** https://d216bosxdgbow9.cloudfront.net

Aplikacja webowa do rezerwacji miejsc parkingowych. Użytkownik wybiera parking, sprawdza wolne miejsca w wybranym przedziale czasu, rezerwuje konkretne miejsce i może je anulować. Całość działa w chmurze AWS i jest wdrażana automatycznie z GitHub Actions.

## Spis treści

1. [Opis projektu](#opis-projektu)
2. [Stos technologiczny](#stos-technologiczny)
3. [Architektura systemu](#architektura-systemu)
4. [Specyfikacja REST API](#specyfikacja-rest-api)
5. [Quick Start](#quick-start)
6. [CI/CD](#cicd)
7. [Bezpieczeństwo i konfiguracja](#bezpieczeństwo-i-konfiguracja)

## Opis projektu

**Cel biznesowy:** skrócenie czasu szukania miejsca parkingowego w centrum miasta. Kierowca rezerwuje miejsce przed wyjazdem i od razu widzi koszt postoju.

**Funkcje:**

- lista parkingów, liczba miejsc i udogodnieniami, sortowanie i filtrowanie,
- sprawdzanie wolnych miejsc w wybranym przedziale czasu,
- rezerwacja konkretnego miejsca (np. `P001`),
- lista „Moje rezerwacje” i anulowanie rezerwacji,
- baza blokuje nakładające się rezerwacje tego samego miejsca (ograniczenie `EXCLUDE` w PostgreSQL).

**Autorzy i role:**

| Osoba | Rola | Zakres |
| --- | --- | --- |
| Kamil Jankowiak | Project Manager/DevOps |podział zadań, Terraform, AWS, GitHub Actions|
| Michał Tatara | Frontend | React, UX, integracja z API |
| Paweł Heś | Backend/DB | Express, PostgreSQL, REST API |

## Stos technologiczny

| Warstwa | Technologie |
| --- | --- |
| Frontend | React 18, Vite 5, CSS |
| Backend | Node.js 22, Express 5, `pg`, trzy mikroserwisy (`reservation-service`, `authentication-service`, `notification-service`) |
| Bramka API | nginx 1.28 (reverse proxy, logi w JSON) |
| Baza danych | PostgreSQL (Amazon RDS) |
| Chmura (AWS, `eu-west-1`) | CloudFront, S3, EC2, RDS, ECR, SSM Parameter Store, CloudWatch, Route 53 Health Checks, AWS Budgets |
| Infrastruktura jako kod | Terraform 1.16.6 |
| Konteneryzacja | Docker, Docker Compose |
| CI/CD | GitHub Actions, Gitleaks (sekrety), Trivy (podatności) |
| Testy | Jest + Supertest (API), Playwright (E2E) |

## Architektura systemu

Ruch przechodzi przez trzy warstwy: **Web** (CloudFront + S3) → **App** (VM z kontenerami) → **Data** (RDS PostgreSQL). CloudFront serwuje pliki frontendu z prywatnego bucketu S3, a ścieżki `/api/*` przekazuje do bramki nginx na VM.

<img width="3722" height="8192" alt="Cloud Payment Processing-2026-12-05-090713" src="https://github.com/user-attachments/assets/780d1b30-96f7-42ad-8431-4fdc3f26c9e8" />

**Grupy bezpieczeństwa:** VM przyjmuje ruch na porcie 80 wyłącznie z listy prefiksów CloudFront (`sg-edge`) i nie ma otwartego SSH (dostęp przez SSM Session Manager). Baza przyjmuje połączenia na porcie 5432 tylko z `sg-app` i nie ma publicznego adresu. Szczegóły reguł, monitoringu i znanych ograniczeń są w [`infrastucure/README.md`](infrastucure/README.md).

## Specyfikacja REST API

**Autoryzacja:** obecna wersja API nie wymaga uwierzytelnienia. `authentication-service` udostępnia na razie tylko healthcheck, a frontend wysyła rezerwacje jako `user_id: 1`. Wszystkie żądania z treścią wymagają nagłówka `Content-Type: application/json`.

| Metoda | Endpoint | Opis | Odpowiedzi |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Stan `reservation-service` i połączenia z bazą | `200` (`UP`), `500` (`DOWN`) |
| `GET` | `/api/health/db` | Czas serwera bazy | `200`, `503` |
| `GET` | `/api/auth/health` | Stan `authentication-service` | `200` |
| `GET` | `/api/notifications/health` | Stan `notification-service` | `200` |
| `GET` | `/api/parkings` | Lista parkingów | `200`, `500` |
| `GET` | `/api/reservations` | Lista wszystkich rezerwacji | `200`, `500` |
| `GET` | `/api/reservations/available-spots` | Wolne miejsca parkingu w danym czasie | `200`, `400`, `500` |
| `GET` | `/api/reservations/:id` | Jedna rezerwacja (`PF-12` lub `12`) | `200`, `400`, `404` |
| `POST` | `/api/reservations` | Utworzenie rezerwacji | `201`, `400`, `404`, `409` |
| `PUT` | `/api/reservations/:id` | Zmiana lub anulowanie rezerwacji | `200`, `400`, `404`, `409` |
| `DELETE` | `/api/reservations/:id` | Usunięcie rezerwacji | `200`, `400`, `404` |

**Parametry `available-spots`** (query string, wszystkie wymagane): `parking_id` (np. `P`), `start_time` i `end_time` w formacie ISO 8601, `end_time` późniejszy niż `start_time`.

**Treść `POST` i `PUT`:**

```json
{
  "user_id": 1,
  "parking_spot_id": "P001",
  "start_time": "2026-12-10T08:00:00.000Z",
  "end_time": "2026-12-10T10:00:00.000Z",
  "price": 16,
  "status": "active"
}
```

## Quick Start

Wymagania: Node.js 22, npm, Docker (dla lokalnej bazy).

### 1. Frontend

```bash
git clone https://github.com/OWNER/parking_lot_reservation.git
cd parking_lot_reservation/frontend
cp .env.example .env
npm install
npm run dev
```

Aplikacja działa pod http://localhost:5173. Przy `VITE_USE_MOCK_API=true` lista parkingów pochodzi z `src/data/parkings.json`.

### 2. Backend z lokalną bazą

```bash
# Baza PostgreSQL w kontenerze
docker run -d --name parking-db \
  -e POSTGRES_USER=parking -e POSTGRES_PASSWORD=parking -e POSTGRES_DB=parking_reservation \
  -p 5432:5432 postgres:16

# reservation-service
cd backend/services/reservation-service
cp .env.example .env
# w .env ustaw: DB_HOST=localhost, DB_USER=parking, DB_PASSWORD=parking
npm install
npm run dev
```

Serwis przy starcie sam tworzy tabele z `database/schema.sql`. Baza jest pusta, więc do rezerwacji potrzebne są parkingi i miejsca. Poniższy skrypt dodaje te same parkingi co w `parkings.json`:

```bash
docker exec -i parking-db psql -U parking -d parking_reservation <<'SQL'
INSERT INTO parkings (id, name, address, district, city, price_per_hour, total_spots, highlight, illustration) VALUES
  ('P', 'Parking Rynek Północ', 'ul. Kiełbaśnicza 12, Wrocław', 'Stare Miasto', 'Wrocław', 8, 80, 'Najczęściej wybierany', 'center'),
  ('D', 'Parking Dworzec Centrum', 'ul. Piłsudskiego 98, Wrocław', 'Dworzec Główny', 'Wrocław', 6, 110, 'Blisko dworca', 'station'),
  ('S', 'Parking Sky Tower', 'ul. Powstańców Śląskich 95, Wrocław', 'Krzyki', 'Wrocław', 7, 120, 'Parking podziemny', 'tower'),
  ('G', 'Parking Grunwaldzki', 'pl. Grunwaldzki 10, Wrocław', 'Śródmieście', 'Wrocław', 5, 70, 'Dobra cena', 'square'),
  ('M', 'Parking Magnolia Zachód', 'ul. Legnicka 58, Wrocław', 'Fabryczna', 'Wrocław', 4, 160, 'Najniższa cena', 'garden'),
  ('H', 'Parking Hala Wschód', 'ul. Wystawowa 1, Wrocław', 'Zalesie', 'Wrocław', 5, 90, 'Blisko atrakcji', 'arena')
ON CONFLICT (id) DO NOTHING;

INSERT INTO parking_spots (parking_id, spot_number)
SELECT p.id, n FROM parkings p, generate_series(1, p.total_spots) AS n
ON CONFLICT DO NOTHING;

INSERT INTO users (id, email, password_hash) VALUES (1, 'demo@example.com', 'demo')
ON CONFLICT DO NOTHING;
SQL
```

Następnie w `frontend/.env` ustaw `VITE_API_BASE_URL=http://localhost:8080/api` i uruchom ponownie `npm run dev`. Sprawdzenie backendu: `curl http://localhost:8080/health`.

### 3. Testy

```bash
cd tests
npm install
npx playwright install chromium
LIVE_APP_URL=<url>
```

## CI/CD

| Workflow | Kiedy | Co robi |
| --- | --- | --- |
| [`ci.yml`](.github/workflows/ci.yml) | każdy push i pull request | Gitleaks, Trivy (blokuje HIGH/CRITICAL), build frontendu, `npm ci`, sprawdzenie składni i smoke test każdego mikroserwisu |
| [`cd.yml`](.github/workflows/cd.yml) | push na `main` | CI, wgranie frontendu do S3 z invalidacją CloudFront, build obrazów i push do ECR, restart kontenerów na VM przez SSM, weryfikacja `version.json` i `/api/health`, testy API i E2E na Live URL |

Wymagane ustawienia repozytorium: sekrety `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `GITLEAKS_LICENSE` oraz zmienna `LIVE_APP_URL`.

Infrastrukturę tworzy Terraform (`infrastucure/terraform`):

```bash
cd infrastucure/terraform
terraform init --reconfigure
terraform plan
terraform apply
```

## Bezpieczeństwo i konfiguracja

- Żadne hasła ani klucze nie są w repozytorium. Konfiguracja pochodzi ze zmiennych środowiskowych, a w produkcji z SSM Parameter Store i AWS Secrets Manager (hasło do RDS).
- Szablony zmiennych: [`frontend/.env.example`](frontend/.env.example) i [`backend/services/reservation-service/.env.example`](backend/services/reservation-service/.env.example). Pliki `.env`, `*.tfvars`, `*.tfstate` i `*.pem` są w `.gitignore`.
- Każdy push jest skanowany przez Gitleaks (sekrety w historii commitów) i Trivy (podatności w zależnościach).

| Zmienna | Gdzie | Przykład |
| --- | --- | --- |
| `VITE_API_BASE_URL` | frontend | `http://localhost:8080/api` |
| `VITE_USE_MOCK_API` | frontend | `true` |
| `PORT` | backend | `8080` |
| `DB_HOST`, `DB_PORT`, `DB_NAME` | backend | `localhost`, `5432`, `parking_reservation` |
| `DB_USER`, `DB_PASSWORD` | backend | `parking`, `parking` (tylko lokalnie) |
