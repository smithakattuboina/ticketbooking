# NexSeats - System Design Writeup

This document outlines the architectural blueprints, database concurrency control, and background scheduling mechanisms engineered to handle high-demand ticket sales.

---

## 1. Seat Hold and TTL Mechanism

To prevent seat hoarding, seats selected by a customer are temporarily locked via a configurable Time-To-Live (TTL) reservation.

- **State Persistence**: The seat map is stored per-show in the `seat_status` table, mapping `event_id` and `seat_id`. When a hold is placed, the status shifts to `HELD`, capturing the `held_by` (user ID) and `held_until` (future millisecond timestamp).
- **Background Reclamation (TTL Cron)**: A lightweight daemon runs on the Express server every 5 seconds, querying:
  ```sql
  SELECT event_id, seat_id FROM seat_status 
  WHERE status = 'HELD' 
    AND held_until < ? 
    AND seat_id NOT IN (SELECT COALESCE(offered_seat_id, 0) FROM waitlist WHERE status = 'OFFERED');
  ```
  Expired seat holds are reset to `AVAILABLE` in a database transaction, and a broadcast payload is emitted.

---

## 2. Concurrency Protection & Race Prevention

In high-concurrency ticket sales, multiple customers may click the same seat simultaneously. To guarantee that a seat is held by only one customer, the system leverages optimistic concurrency control at the database layer.

1. **Transaction Isolation**: Write operations are wrapped in SQLite `BEGIN IMMEDIATE TRANSACTION` blocks. This ensures that the writer lock is acquired immediately, blocking other concurrent writes until the transaction commits or rolls back.
2. **Atomic Write Double-Checks**: The seat hold operation performs an atomic check-and-update query:
   ```sql
   UPDATE seat_status 
   SET status = 'HELD', held_by = ?, held_until = ? 
   WHERE event_id = ? AND seat_id = ? AND status = 'AVAILABLE';
   ```
   If the affected rows count is `0`, it indicates that another customer has changed the status of that seat to `HELD` or `BOOKED` in the microsecond interval since the client read the map. The backend instantly triggers a rollback and returns a `409 Conflict` response to the client, keeping the database consistent.

---

## 3. Waitlist Auto-Assignment and Reallocation Flow

When an event is sold out (no seats are `AVAILABLE` in a category), customers can join a First-In-First-Out (FIFO) waitlist queue.

```mermaid
sequenceDiagram
    participant UserA as Customer A
    participant Sys as Express Server & SQLite
    participant UserB as Waitlisted Customer B

    UserA->>Sys: Cancel Booking #101
    activate Sys
    Note over Sys: Release Seat & Find Oldest Waitlist User
    Sys->>Sys: Find Oldest PENDING Waitlist Entry for Category
    Sys->>Sys: Update Waitlist Status to 'OFFERED'
    Sys->>Sys: Set Seat to HELD & held_until = Now + 5 Minutes
    Sys->>UserB: Send Waitlist Offer Email with Token Link
    Sys->>UserA: Return Success & Broadcast SSE Seat Change
    deactivate Sys
```

### The Reallocation Pipeline:
1. **Cancellation**: A customer cancels their booking. The database changes the booking status to `CANCELLED` and reads the associated seat IDs.
2. **Category Queuing**: For each cancelled seat, the system searches the `waitlist` table for the oldest entry (`status = 'PENDING'`) matching the `event_id` and the seat's `category` (Premium or Standard), ensuring FIFO fairness:
   ```sql
   SELECT * FROM waitlist 
   WHERE event_id = ? AND seat_category = ? AND status = 'PENDING' 
   ORDER BY id ASC LIMIT 1;
   ```
3. **Promotion**: If a customer is found, they are promoted:
   - The waitlist status changes to `OFFERED`.
   - The seat status changes to `HELD`, `held_by` is set to the promoted user, and `held_until` is set to the current time plus a 5-minute checkout window.
4. **Notification**: A transactional email is logged, containing a direct checkout link: `/checkout?waitlist_id=X`.
5. **SSE Broadcast**: The seat remains shown as locked on the map (status `HELD` by another user) for other clients.

---

## 4. Time-Limited Offer Handling

Waitlisted customers have a 5-minute checkout window to accept the seat.

- **Offer Timeout**: The scheduler cron checks for expired offers:
  ```sql
  SELECT w.id, w.event_id, w.offered_seat_id, s.category 
  FROM waitlist w 
  JOIN seats s ON w.offered_seat_id = s.id 
  WHERE w.status = 'OFFERED' AND w.offer_expires_at < CURRENT_TIME;
  ```
- **Recursive Queue Progression**:
  - The expired waitlist entry is updated to `EXPIRED`.
  - The seat is freed.
  - The reallocation algorithm is recursively triggered for that seat. If a second waitlisted customer exists, they are immediately offered the seat with a new 5-minute window. If the queue is empty, the seat reverts to `AVAILABLE`.
