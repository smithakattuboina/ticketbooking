# NexSeats - Premium Ticket Booking System

A high-performance ticket booking platform for movies and concerts featuring real-time interactive seat maps, optimistic database concurrency locks, seat reservation holds with TTL (Time-To-Live), and an automated First-In-First-Out (FIFO) waitlist reallocation queue.

---

## Technical Architecture Overview

- **Monorepo Structure**:
  - `server/`: Express Node.js backend. Includes an embedded self-contained SQLite database engine, Server-Sent Events (SSE) live map synchronization, and background hold sweepers.
  - `client/`: React + Vite frontend. Features a glowing glassmorphism space-themed responsive UI, interactive SVG seat grids, dashboard views, and an email logging console.
- **Database**: SQLite. Fully portable database in a single file (`server/database.sqlite`), initialized and seeded automatically on first startup.
- **Real-time Map updates**: Server-Sent Events (SSE) server-client channel. Avoids heavy polling by pushing updates (hold/release/book/cancel) immediately to all active screens.

---

## Quick Start Setup Guide

Follow these steps to run the full application locally:

### 1. Prerequisites
- **Node.js**: `v18` or higher (tested on `v22.14.0`)
- **NPM**: `v9` or higher

### 2. Installation
From the project root directory, run the installer script:
```bash
npm run install-all
```
This script runs `npm install` in the root workspace, server, and client folders sequentially.

### 3. Running Locally
Run the concurrent dev command in the root folder:
```bash
npm run dev
```
This runs the Express API server on `http://localhost:5000` and the React frontend on `http://localhost:5173` concurrently.

### 4. Interactive Simulation & Testing
Open your browser at `http://localhost:5173`. 
The database is pre-seeded with three default accounts for easy validation:
- **System Admin**: `admin@nexseats.com` / `admin123`
- **Organiser**: `organiser@nexseats.com` / `organiser123`
- **Customer**: `alice@nexseats.com` / `customer123`
- **Customer 2**: `bob@nexseats.com` / `customer123`

---

## Environment Configuration

Create a `.env` file in the `server/` directory if you wish to override defaults:
```env
PORT=5000
DATABASE_URL=database.sqlite
JWT_SECRET=nexseats-super-secret-key-12345
```

---

## Database Schemas

SQLite stores data locally in `server/database.sqlite`. The database layout maps as follows:

```
                  +-----------------+
                  |      users      |
                  +-----------------+
                  | id (PK)         |
                  | name            |
                  | email           |
                  | password_hash   |
                  | role            |
                  +--------+--------+
                           |
                           | 1
                           |
                           | *
                  +--------v--------+
                  |     events      |
                  +-----------------+
                  | id (PK)         |
                  | title, desc     |
                  | date, time      |
                  | venue_id (FK)   |
                  | organizer_id    |
                  | premium_price   |
                  | standard_price  |
                  +--------+--------+
                           |
                           | 1
                           |
                           | *
                  +--------v--------+
                  |   seat_status   |
                  +-----------------+
                  | event_id (PK)   |
                  | seat_id (PK)    |
                  | status          |
                  | held_by (FK)    |
                  | held_until      |
                  | booking_id (FK) |
                  +-----------------+
```

- **`users`**: User records with credentials and system roles (`ADMIN`, `ORGANISER`, `CUSTOMER`).
- **`venues`**: Layout configurations containing grid sizing definitions (`rows_count`, `cols_count`).
- **`seats`**: Single seat layouts mapping venue row and column positions with categories (`PREMIUM`, `STANDARD`).
- **`events`**: Published concert/movie details, prices, and venue foreign keys.
- **`seat_status`**: Active seat maps tracked per show. Statuses include `AVAILABLE`, `HELD`, and `BOOKED`.
- **`bookings`**: Customer purchase transaction references.
- **`booking_seats`**: Junction table mapping seats purchased under a single transaction.
- **`waitlist`**: FIFO queue mapping customers waiting for sold-out events and specific seat categories.

---

## Core Engineering Logic

### 1. Concurrency Protection (Preventing Double Holds)
When a user clicks a seat, the backend wraps the transaction inside a `BEGIN IMMEDIATE TRANSACTION` blocker. This prevents write overlaps. The seat status is updated atomically:
```sql
UPDATE seat_status 
SET status = 'HELD', held_by = ?, held_until = ? 
WHERE event_id = ? AND seat_id = ? AND status = 'AVAILABLE';
```
If the seat status changed to held or booked in a microsecond race window, the query edits 0 rows, prompting the server to rollback the transaction and throw a clean conflict error to the client.

### 2. Auto-release hold TTL
An Express scheduler interval fires every 5 seconds, evaluating expired locks:
```sql
UPDATE seat_status 
SET status = 'AVAILABLE', held_by = NULL, held_until = NULL 
WHERE status = 'HELD' AND held_until < CURRENT_TIMESTAMP;
```
It resets expired holds to `AVAILABLE` and broadcasts updates to active clients.

### 3. FIFO Waitlist Reallocation Flow
When a booking is cancelled:
1. Linked seats are marked as available.
2. The reallocation pipeline queries the waitlist for the oldest pending customer who requested that seat category:
   ```sql
   SELECT * FROM waitlist 
   WHERE event_id = ? AND seat_category = ? AND status = 'PENDING' 
   ORDER BY id ASC LIMIT 1;
   ```
3. If a candidate is found:
   - Waitlist record shifts to `OFFERED`.
   - The seat status shifts to `HELD` under the waitlisted user ID for exactly 5 minutes (`offer_expires_at`).
   - A transactional email containing a unique link (`/checkout?waitlist_id=X`) is dispatched.
4. If they fail to checkout in 5 minutes, their offer transitions to `EXPIRED`, and the reallocation loop recursively promotes the next customer in the queue.

---

## API References

### Authentication
- `POST /api/auth/register` - Create user profile
- `POST /api/auth/login` - Authenticate credentials
- `GET /api/auth/me` - Retrieve profile information

### Venues & Event management
- `GET /api/venues` - List all layouts
- `POST /api/venues` - Create new venue dimensions (Admin)
- `GET /api/events` - Retrieve show listings
- `POST /api/events` - Create event details & seed seat status (Organiser)
- `GET /api/organiser/summary` - Retrieve revenue summaries per show (Organiser)

### Seating, Holds & Checkout
- `GET /api/events/:eventId/seats` - Retrieve event seat layout states
- `POST /api/events/:eventId/hold` - Place lock on seats with custom TTL
- `POST /api/events/:eventId/release` - Release lock on seats
- `POST /api/bookings` - Confirm checkout of held seats
- `POST /api/bookings/:id/cancel` - Cancel booking and trigger waitlist reallocation

### Waitlist Operations
- `POST /api/waitlist/join` - Queue for sold-out event categories
- `GET /api/waitlist/offers/:waitlistId` - Retrieve active waitlist promotion details
- `POST /api/waitlist/offers/:waitlistId/complete` - Confirm booking for waitlist promotion

### Mock Mailbox (Simulation helpers)
- `GET /api/admin/emails` - Retrieve list of sent HTML emails
- `DELETE /api/admin/emails` - Purge email logs database

Email:
The project includes a mock email inbox for demonstrating
booking confirmation emails and QR-code tickets.
Production email delivery is not configured in the submitted version.