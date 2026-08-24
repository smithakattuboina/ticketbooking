import express from 'express';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import qrCode from 'qrcode';
import { initDb, getDbConnection } from './db.js';
import { sendEmail, getAllEmails, clearEmails } from './emailService.js';

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = 'nexseats-super-secret-key-12345';

app.use(cors());
app.use(express.json());

// Initialize database
await initDb();

// Active SSE client connections grouped by eventId
// Map<eventId, Set<res>>
const sseClients = new Map();

// Helper to broadcast seat updates to all clients viewing an event
function broadcastSeatUpdate(eventId, eventData) {
  const clients = sseClients.get(Number(eventId));
  if (clients) {
    const message = `data: ${JSON.stringify(eventData)}\n\n`;
    clients.forEach(client => client.write(message));
  }
}

// ==========================================
// AUTH MIDDLEWARES & ROUTES
// ==========================================

function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  
  if (!token) return res.status(401).json({ error: 'Access token required' });
  
  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: 'Invalid or expired token' });
    req.user = user;
    next();
  });
}

function requireRole(roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Unauthorized role permissions' });
    }
    next();
  };
}

// User registration
app.post('/api/auth/register', async (req, res) => {
  const { name, email, password, role } = req.body;
  if (!name || !email || !password || !role) {
    return res.status(400).json({ error: 'All fields are required' });
  }
  
  const userRole = role.toUpperCase();
  if (!['ADMIN', 'ORGANISER', 'CUSTOMER'].includes(userRole)) {
    return res.status(400).json({ error: 'Invalid role' });
  }

  const db = await getDbConnection();
  try {
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const result = await db.run(
      'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
      [name, email, passwordHash, userRole]
    );

    const token = jwt.sign({ id: result.lastID, name, email, role: userRole }, JWT_SECRET, { expiresIn: '24h' });
    res.status(201).json({ token, user: { id: result.lastID, name, email, role: userRole } });
  } catch (error) {
    if (error.message.includes('UNIQUE constraint failed')) {
      res.status(400).json({ error: 'Email already registered' });
    } else {
      res.status(500).json({ error: 'Server error during registration' });
    }
  } finally {
    await db.close();
  }
});

// User Login
app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  const db = await getDbConnection();
  try {
    const user = await db.get('SELECT * FROM users WHERE email = ?', [email]);
    if (!user) {
      return res.status(400).json({ error: 'Invalid email or password' });
    }

    const validPassword = await bcrypt.compare(password, user.password_hash);
    if (!validPassword) {
      return res.status(400).json({ error: 'Invalid email or password' });
    }

    const token = jwt.sign({ id: user.id, name: user.name, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '24h' });
    res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
  } catch (error) {
    res.status(500).json({ error: 'Server error during login' });
  } finally {
    await db.close();
  }
});

// Get current profile
app.get('/api/auth/me', authenticateToken, async (req, res) => {
  res.json({ user: req.user });
});


// ==========================================
// VENUE AND EVENT MANAGEMENT API
// ==========================================

// Get list of venues (Admin / Organiser)
app.get('/api/venues', authenticateToken, async (req, res) => {
  const db = await getDbConnection();
  try {
    const venues = await db.all('SELECT * FROM venues');
    res.json(venues);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve venues' });
  } finally {
    await db.close();
  }
});

// Admin creates a venue
app.post('/api/venues', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  const { name, rows_count, cols_count, premium_rows } = req.body;
  if (!name || !rows_count || !cols_count) {
    return res.status(400).json({ error: 'Venue name, rows, and cols counts are required' });
  }

  const db = await getDbConnection();
  try {
    // Run inside transaction
    await db.run('BEGIN TRANSACTION');
    
    const result = await db.run(
      'INSERT INTO venues (name, rows_count, cols_count) VALUES (?, ?, ?)',
      [name, rows_count, cols_count]
    );
    const venueId = result.lastID;

    // Create seats with categories
    const premRowsLimit = Number(premium_rows) || 0;
    for (let r = 1; r <= rows_count; r++) {
      const category = r <= premRowsLimit ? 'PREMIUM' : 'STANDARD';
      for (let c = 1; c <= cols_count; c++) {
        await db.run(
          'INSERT INTO seats (venue_id, row_num, col_num, category) VALUES (?, ?, ?, ?)',
          [venueId, r, c, category]
        );
      }
    }
    
    await db.run('COMMIT');
    res.status(201).json({ id: venueId, name, rows_count, cols_count });
  } catch (error) {
    await db.run('ROLLBACK');
    res.status(500).json({ error: 'Failed to create venue and seats' });
  } finally {
    await db.close();
  }
});

// Browse and filter events
app.get('/api/events', async (req, res) => {
  const { title, date } = req.query;
  const db = await getDbConnection();
  try {
    let query = `
      SELECT e.*, v.name as venue_name,
             (SELECT COUNT(*) FROM seats s WHERE s.venue_id = e.venue_id) as total_seats,
             (SELECT COUNT(*) FROM seat_status ss WHERE ss.event_id = e.id AND ss.status = 'BOOKED') as booked_seats
      FROM events e
      JOIN venues v ON e.venue_id = v.id
      WHERE 1=1
    `;
    const params = [];
    if (title) {
      query += ` AND e.title LIKE ?`;
      params.push(`%${title}%`);
    }
    if (date) {
      query += ` AND e.date = ?`;
      params.push(date);
    }
    
    query += ` ORDER BY e.date ASC`;

    const events = await db.all(query, params);
    res.json(events);
  } catch (error) {
    res.status(500).json({ error: 'Failed to load events list' });
  } finally {
    await db.close();
  }
});

// Get single event details
app.get('/api/events/:id', async (req, res) => {
  const db = await getDbConnection();
  try {
    const event = await db.get(
      'SELECT e.*, v.name as venue_name FROM events e JOIN venues v ON e.venue_id = v.id WHERE e.id = ?',
      [req.params.id]
    );
    if (!event) return res.status(404).json({ error: 'Event not found' });
    res.json(event);
  } catch (error) {
    res.status(500).json({ error: 'Failed to load event details' });
  } finally {
    await db.close();
  }
});

// Organiser creates an event listing
app.post('/api/events', authenticateToken, requireRole(['ORGANISER', 'ADMIN']), async (req, res) => {
  const { title, description, date, time, venue_id, premium_price, standard_price } = req.body;
  if (!title || !date || !time || !venue_id || premium_price == null || standard_price == null) {
    return res.status(400).json({ error: 'Missing required event fields' });
  }

  const db = await getDbConnection();
  try {
    await db.run('BEGIN TRANSACTION');

    const result = await db.run(
      'INSERT INTO events (title, description, date, time, venue_id, organizer_id, premium_price, standard_price) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [title, description, date, time, venue_id, req.user.id, premium_price, standard_price]
    );
    const eventId = result.lastID;

    // Populating default AVAILABLE status for all seats of this venue for this event
    const seats = await db.all('SELECT id FROM seats WHERE venue_id = ?', [venue_id]);
    for (const seat of seats) {
      await db.run(
        'INSERT INTO seat_status (event_id, seat_id, status) VALUES (?, ?, ?)',
        [eventId, seat.id, 'AVAILABLE']
      );
    }

    await db.run('COMMIT');
    res.status(201).json({ id: eventId, title, date, time, venue_id });
  } catch (error) {
    await db.run('ROLLBACK');
    res.status(500).json({ error: 'Failed to publish event listing' });
  } finally {
    await db.close();
  }
});

// Organiser Event Summary & Revenue per Event
app.get('/api/organiser/summary', authenticateToken, requireRole(['ORGANISER', 'ADMIN']), async (req, res) => {
  const db = await getDbConnection();
  try {
    // Only return events created by this organizer (unless Admin, who sees all)
    let query = `
      SELECT e.id, e.title, e.date, e.time, v.name as venue_name,
             COALESCE(SUM(CASE WHEN b.status = 'CONFIRMED' THEN b.total_price ELSE 0 END), 0) as total_revenue,
             COUNT(DISTINCT CASE WHEN b.status = 'CONFIRMED' THEN b.id END) as total_bookings,
             (SELECT COUNT(*) FROM seat_status ss WHERE ss.event_id = e.id AND ss.status = 'BOOKED') as booked_seats,
             (SELECT COUNT(*) FROM seats s WHERE s.venue_id = e.venue_id) as total_seats,
             (SELECT COUNT(*) FROM waitlist w WHERE w.event_id = e.id AND w.status = 'PENDING') as waitlist_count
      FROM events e
      JOIN venues v ON e.venue_id = v.id
      LEFT JOIN bookings b ON e.id = b.event_id
    `;
    const params = [];
    if (req.user.role === 'ORGANISER') {
      query += ` WHERE e.organizer_id = ?`;
      params.push(req.user.id);
    }
    query += ` GROUP BY e.id ORDER BY e.date DESC`;

    const summary = await db.all(query, params);
    res.json(summary);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve event summaries' });
  } finally {
    await db.close();
  }
});


// ==========================================
// SEAT GRID & LIVE SSE UPDATES
// ==========================================

// Get seats for an event along with statuses
app.get('/api/events/:eventId/seats', async (req, res) => {
  const { eventId } = req.params;
  const db = await getDbConnection();
  try {
    const seats = await db.all(`
      SELECT s.id, s.row_num, s.col_num, s.category,
             ss.status, ss.held_by, ss.held_until
      FROM seats s
      JOIN events e ON e.venue_id = s.venue_id
      JOIN seat_status ss ON ss.seat_id = s.id AND ss.event_id = e.id
      WHERE e.id = ?
      ORDER BY s.row_num ASC, s.col_num ASC
    `, [eventId]);
    
    res.json(seats);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve seat status grid' });
  } finally {
    await db.close();
  }
});

// SSE endpoint for live seat map updates
app.get('/api/events/:eventId/live', (req, res) => {
  const eventId = Number(req.params.eventId);
  
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive'
  });
  
  if (!sseClients.has(eventId)) {
    sseClients.set(eventId, new Set());
  }
  sseClients.get(eventId).add(res);
  
  // Heartbeat to keep connection alive
  const heartbeat = setInterval(() => {
    res.write(': keep-alive\n\n');
  }, 30000);
  
  req.on('close', () => {
    clearInterval(heartbeat);
    const clients = sseClients.get(eventId);
    if (clients) {
      clients.delete(res);
      if (clients.size === 0) {
        sseClients.delete(eventId);
      }
    }
  });
});


// ==========================================
// CONCURRENT SEAT HOLD & TTL RELEASE
// ==========================================

// Hold seats api
app.post('/api/events/:eventId/hold', authenticateToken, async (req, res) => {
  const eventId = Number(req.params.eventId);
  const { seatIds, ttlMinutes } = req.body; // Array of seat IDs
  
  if (!Array.isArray(seatIds) || seatIds.length === 0) {
    return res.status(400).json({ error: 'seatIds array is required' });
  }

  const durationMs = (Number(ttlMinutes) || 10) * 60 * 1000;
  const heldUntil = Date.now() + durationMs;
  const userId = req.user.id;

  const db = await getDbConnection();
  try {
    // Optimistic Transaction for Concurrency Lock
    await db.run('BEGIN IMMEDIATE TRANSACTION');

    // 1. Verify all selected seats are actually AVAILABLE for this event
    const placeholders = seatIds.map(() => '?').join(',');
    const seats = await db.all(
      `SELECT seat_id, status FROM seat_status WHERE event_id = ? AND seat_id IN (${placeholders})`,
      [eventId, ...seatIds]
    );

    // Validate that all seats are present and available
    const unavailableSeats = seats.filter(s => s.status !== 'AVAILABLE');
    if (unavailableSeats.length > 0 || seats.length !== seatIds.length) {
      await db.run('ROLLBACK');
      return res.status(409).json({ 
        error: 'One or more selected seats have just been held or booked by another customer. Please select different seats.',
        unavailableIds: unavailableSeats.map(s => s.seat_id)
      });
    }

    // 2. Perform atomic updates
    for (const seatId of seatIds) {
      const updateResult = await db.run(
        `UPDATE seat_status 
         SET status = 'HELD', held_by = ?, held_until = ? 
         WHERE event_id = ? AND seat_id = ? AND status = 'AVAILABLE'`,
        [userId, heldUntil, eventId, seatId]
      );
      
      // Safety check: if update changed 0 rows, another connection did it between select and update (rare but possible under massive concurrent loads)
      if (updateResult.changes === 0) {
        await db.run('ROLLBACK');
        return res.status(409).json({ error: 'Seat reservation clash. Please try selecting your seats again.' });
      }
    }

    await db.run('COMMIT');
    
    // Broadcast the update via SSE
    const updatedSeats = seatIds.map(id => ({ id, status: 'HELD', held_by: userId, held_until: heldUntil }));
    broadcastSeatUpdate(eventId, { type: 'seats_held', seats: updatedSeats });
    
    res.json({ success: true, message: 'Seats are temporarily locked for checkout', heldUntil });
  } catch (error) {
    await db.run('ROLLBACK');
    res.status(500).json({ error: 'Database error holding seats: ' + error.message });
  } finally {
    await db.close();
  }
});

// Release held seats
app.post('/api/events/:eventId/release', authenticateToken, async (req, res) => {
  const eventId = Number(req.params.eventId);
  const { seatIds } = req.body;

  if (!Array.isArray(seatIds) || seatIds.length === 0) {
    return res.status(400).json({ error: 'seatIds array is required' });
  }

  const db = await getDbConnection();
  try {
    await db.run('BEGIN TRANSACTION');
    
    const placeholders = seatIds.map(() => '?').join(',');
    await db.run(
      `UPDATE seat_status 
       SET status = 'AVAILABLE', held_by = NULL, held_until = NULL 
       WHERE event_id = ? AND status = 'HELD' AND held_by = ? AND seat_id IN (${placeholders})`,
      [eventId, req.user.id, ...seatIds]
    );

    await db.run('COMMIT');

    // Broadcast the release via SSE
    const releasedSeats = seatIds.map(id => ({ id, status: 'AVAILABLE', held_by: null, held_until: null }));
    broadcastSeatUpdate(eventId, { type: 'seats_released', seats: releasedSeats });

    res.json({ success: true, message: 'Seats released successfully' });
  } catch (error) {
    await db.run('ROLLBACK');
    res.status(500).json({ error: 'Database error releasing seats' });
  } finally {
    await db.close();
  }
});


// ==========================================
// BOOKING, CANCELLATION & WAITLIST AUTOMATION
// ==========================================

// Create booking (checkout)
app.post('/api/bookings', authenticateToken, async (req, res) => {
  const { eventId, seatIds } = req.body;
  if (!eventId || !Array.isArray(seatIds) || seatIds.length === 0) {
    return res.status(400).json({ error: 'Event ID and seatIds are required' });
  }

  const db = await getDbConnection();
  try {
    await db.run('BEGIN IMMEDIATE TRANSACTION');

    // Verify seats are held by this user and hold hasn't expired
    const placeholders = seatIds.map(() => '?').join(',');
    const seats = await db.all(
      `SELECT ss.seat_id, ss.status, ss.held_until, ss.held_by, s.category
       FROM seat_status ss
       JOIN seats s ON ss.seat_id = s.id
       WHERE ss.event_id = ? AND ss.seat_id IN (${placeholders})`,
      [eventId, ...seatIds]
    );

    const now = Date.now();
    const invalidSeats = seats.filter(s => s.status !== 'HELD' || s.held_by !== req.user.id || s.held_until < now);
    
    if (invalidSeats.length > 0 || seats.length !== seatIds.length) {
      await db.run('ROLLBACK');
      return res.status(400).json({ 
        error: 'Your seat reservation lock has expired or is invalid. Please select your seats and try again.' 
      });
    }

    // Load event pricing
    const event = await db.get('SELECT e.*, v.name as venue_name FROM events e JOIN venues v ON e.venue_id = v.id WHERE e.id = ?', [eventId]);
    
    // Calculate total price
    let totalPrice = 0;
    seats.forEach(s => {
      totalPrice += s.category === 'PREMIUM' ? event.premium_price : event.standard_price;
    });

    // Create booking reference
    const bookingRef = `NS-${Math.random().toString(36).substring(2, 8).toUpperCase()}-${Date.now().toString().slice(-4)}`;

    // Create booking record
    const bookingResult = await db.run(
      `INSERT INTO bookings (event_id, user_id, booking_reference, status, total_price, created_at) 
       VALUES (?, ?, ?, 'CONFIRMED', ?, ?)`,
      [eventId, req.user.id, bookingRef, totalPrice, now]
    );
    const bookingId = bookingResult.lastID;

    // Link booking to seats and update status to BOOKED
    for (const seatId of seatIds) {
      await db.run('INSERT INTO booking_seats (booking_id, seat_id) VALUES (?, ?)', [bookingId, seatId]);
      await db.run(
        `UPDATE seat_status 
         SET status = 'BOOKED', held_by = NULL, held_until = NULL, booking_id = ? 
         WHERE event_id = ? AND seat_id = ?`,
        [bookingId, eventId, seatId]
      );
    }

    await db.run('COMMIT');

    // Generate Base64 QR Code
    const qrData = JSON.stringify({
      ref: bookingRef,
      event: event.title,
      date: event.date,
      time: event.time,
      seats: seats.map(s => `Row ${s.seat_id}`).join(', ') // simplify seat descriptions
    });
    const qrCodeUrl = await qrCode.toDataURL(qrData);

    // Send confirmation email asynchronously (background logging)
    const seatNames = seats.map(s => `Seat #${s.seat_id} (${s.category})`);
    sendEmail({
      to: req.user.email,
      subject: `Booking Confirmed: ${event.title} [${bookingRef}]`,
      type: 'booking_confirmation',
      data: {
        bookingReference: bookingRef,
        userName: req.user.name,
        eventTitle: event.title,
        eventDate: event.date,
        eventTime: event.time,
        venueName: event.venue_name,
        seats: seatNames,
        totalPrice,
        qrCode: qrCodeUrl
      }
    }).catch(e => console.error('Error sending confirmation email:', e));

    // Broadcast SSE update
    const bookedSeats = seatIds.map(id => ({ id, status: 'BOOKED', held_by: null, held_until: null, booking_id: bookingId }));
    broadcastSeatUpdate(eventId, { type: 'seats_booked', seats: bookedSeats });

    res.json({
      success: true,
      booking: {
        id: bookingId,
        reference: bookingRef,
        totalPrice,
        seats: seatNames,
        qrCode: qrCodeUrl
      }
    });

  } catch (error) {
    await db.run('ROLLBACK');
    res.status(500).json({ error: 'Checkout failed due to server error: ' + error.message });
  } finally {
    await db.close();
  }
});

// Join event waitlist
app.post('/api/waitlist/join', authenticateToken, async (req, res) => {
  const { eventId, seatCategory } = req.body;
  if (!eventId || !seatCategory) {
    return res.status(400).json({ error: 'Event ID and seatCategory (PREMIUM/STANDARD) are required' });
  }

  const category = seatCategory.toUpperCase();
  if (!['PREMIUM', 'STANDARD'].includes(category)) {
    return res.status(400).json({ error: 'Invalid seat category' });
  }

  const db = await getDbConnection();
  try {
    // 1. Verify if event is actually sold out for this category
    // Sold out means no seats in this category are AVAILABLE for this event
    const availableSeatsCount = await db.get(`
      SELECT COUNT(*) as count 
      FROM seat_status ss
      JOIN seats s ON ss.seat_id = s.id
      WHERE ss.event_id = ? AND s.category = ? AND ss.status = 'AVAILABLE'
    `, [eventId, category]);

    if (availableSeatsCount.count > 0) {
      return res.status(400).json({ 
        error: `Seats are still available in the ${category} category. Please book from the seat map directly.` 
      });
    }

    // 2. Check if user already on waitlist for this event and category
    const existing = await db.get(
      'SELECT id FROM waitlist WHERE event_id = ? AND user_id = ? AND seat_category = ? AND status = "PENDING"',
      [eventId, req.user.id, category]
    );

    if (existing) {
      return res.status(409).json({ error: 'You are already in the waitlist queue for this category.' });
    }

    // 3. Join waitlist
    await db.run(
      `INSERT INTO waitlist (event_id, user_id, seat_category, status) VALUES (?, ?, ?, 'PENDING')`,
      [eventId, req.user.id, category]
    );

    res.status(201).json({ success: true, message: 'Successfully joined the waitlist queue' });
  } catch (error) {
    res.status(500).json({ error: 'Database error joining waitlist' });
  } finally {
    await db.close();
  }
});

// Get user waitlist and booking histories
app.get('/api/users/history', authenticateToken, async (req, res) => {
  const db = await getDbConnection();
  try {
    const bookings = await db.all(`
      SELECT b.*, e.title as event_title, e.date as event_date, e.time as event_time, v.name as venue_name,
             (SELECT GROUP_CONCAT('Seat #' || bs.seat_id) FROM booking_seats bs WHERE bs.booking_id = b.id) as seats
      FROM bookings b
      JOIN events e ON b.event_id = e.id
      JOIN venues v ON e.venue_id = v.id
      WHERE b.user_id = ?
      ORDER BY b.created_at DESC
    `, [req.user.id]);

    const waitlist = await db.all(`
      SELECT w.*, e.title as event_title, e.date as event_date, e.time as event_time
      FROM waitlist w
      JOIN events e ON w.event_id = e.id
      WHERE w.user_id = ?
      ORDER BY w.id DESC
    `, [req.user.id]);

    res.json({ bookings, waitlist });
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve user history' });
  } finally {
    await db.close();
  }
});

// Reallocation function (Queue auto-assignment logic)
// Separated to run on cancellation and waitlist TTL expiry
async function promoteNextWaitlistUser(db, eventId, seatId, seatCategory) {
  // 1. Find oldest PENDING waitlist user for this event and category
  const nextCandidate = await db.get(`
    SELECT w.*, u.name, u.email 
    FROM waitlist w
    JOIN users u ON w.user_id = u.id
    WHERE w.event_id = ? AND w.seat_category = ? AND w.status = 'PENDING'
    ORDER BY w.id ASC
    LIMIT 1
  `, [eventId, seatCategory]);

  if (!nextCandidate) {
    // No waitlist candidates, seat reverts to AVAILABLE
    await db.run(
      `UPDATE seat_status SET status = 'AVAILABLE', held_by = NULL, held_until = NULL, booking_id = NULL 
       WHERE event_id = ? AND seat_id = ?`,
      [eventId, seatId]
    );
    return false;
  }

  // 2. We have a waitlist candidate! Promote them.
  const offerDuration = 5 * 60 * 1000; // 5 minute reservation
  const offeredAt = Date.now();
  const expiresAt = offeredAt + offerDuration;

  // Update waitlist entry
  await db.run(`
    UPDATE waitlist 
    SET status = 'OFFERED', offered_seat_id = ?, offered_at = ?, offer_expires_at = ? 
    WHERE id = ?
  `, [seatId, offeredAt, expiresAt, nextCandidate.id]);

  // Lock seat status for this user
  await db.run(`
    UPDATE seat_status 
    SET status = 'HELD', held_by = ?, held_until = ? 
    WHERE event_id = ? AND seat_id = ?
  `, [nextCandidate.user_id, expiresAt, eventId, seatId]);

  // Load Event and Seat detail
  const event = await db.get('SELECT e.*, v.name as venue_name FROM events e JOIN venues v ON e.venue_id = v.id WHERE e.id = ?', [eventId]);
  const seat = await db.get('SELECT * FROM seats WHERE id = ?', [seatId]);

  // Send waitlist offer email
  const checkoutUrl = `http://localhost:5173/checkout?waitlist_id=${nextCandidate.id}`;
  sendEmail({
    to: nextCandidate.email,
    subject: `WAITLIST OFFER: Your seat is ready for ${event.title}!`,
    type: 'waitlist_offer',
    data: {
      userName: nextCandidate.name,
      eventTitle: event.title,
      eventDate: event.date,
      eventTime: event.time,
      seatCategory,
      rowNum: seat.row_num,
      colNum: seat.col_num,
      expiresAt,
      checkoutUrl
    }
  }).catch(e => console.error('Error sending waitlist email:', e));

  return true;
}

// Cancel Booking & Reallocate seat
app.post('/api/bookings/:id/cancel', authenticateToken, async (req, res) => {
  const bookingId = Number(req.params.id);

  const db = await getDbConnection();
  try {
    await db.run('BEGIN IMMEDIATE TRANSACTION');

    // 1. Fetch booking status and authorization
    const booking = await db.get('SELECT * FROM bookings WHERE id = ?', [bookingId]);
    if (!booking) {
      await db.run('ROLLBACK');
      return res.status(404).json({ error: 'Booking not found' });
    }

    if (booking.user_id !== req.user.id && req.user.role !== 'ADMIN') {
      await db.run('ROLLBACK');
      return res.status(403).json({ error: 'Unauthorized to cancel this booking' });
    }

    if (booking.status === 'CANCELLED') {
      await db.run('ROLLBACK');
      return res.status(400).json({ error: 'Booking is already cancelled' });
    }

    // 2. Update booking status
    await db.run("UPDATE bookings SET status = 'CANCELLED' WHERE id = ?", [bookingId]);

    // 3. Find seats linked to this booking
    const bookedSeats = await db.all(`
      SELECT bs.seat_id, s.category, s.row_num, s.col_num
      FROM booking_seats bs
      JOIN seats s ON bs.seat_id = s.id
      WHERE bs.booking_id = ?
    `, [bookingId]);

    // 4. For each seat, trigger the reallocation pipeline
    const sseUpdates = [];
    for (const seat of bookedSeats) {
      const wasPromoted = await promoteNextWaitlistUser(db, booking.event_id, seat.seat_id, seat.category);
      if (wasPromoted) {
        // Seat status is HELD by promoted user
        const waitlistUser = await db.get(`
          SELECT user_id, offer_expires_at FROM waitlist 
          WHERE event_id = ? AND offered_seat_id = ? AND status = 'OFFERED'
        `, [booking.event_id, seat.seat_id]);
        
        sseUpdates.push({ 
          id: seat.seat_id, 
          status: 'HELD', 
          held_by: waitlistUser.user_id, 
          held_until: waitlistUser.offer_expires_at 
        });
      } else {
        // Seat status is AVAILABLE
        sseUpdates.push({ id: seat.seat_id, status: 'AVAILABLE', held_by: null, held_until: null });
      }
    }

    await db.run('COMMIT');

    // Broadcast update via SSE
    broadcastSeatUpdate(booking.event_id, { type: 'seats_cancelled', seats: sseUpdates });

    res.json({ success: true, message: 'Booking cancelled successfully and seats reallocated' });

  } catch (error) {
    await db.run('ROLLBACK');
    res.status(500).json({ error: 'Cancellation failed due to server error: ' + error.message });
  } finally {
    await db.close();
  }
});

// Get Waitlist Offer Details
app.get('/api/waitlist/offers/:waitlistId', async (req, res) => {
  const { waitlistId } = req.params;
  const db = await getDbConnection();
  try {
    const offer = await db.get(`
      SELECT w.*, e.title as event_title, e.date as event_date, e.time as event_time, 
             e.premium_price, e.standard_price, v.name as venue_name,
             s.row_num, s.col_num, u.name as user_name
      FROM waitlist w
      JOIN events e ON w.event_id = e.id
      JOIN venues v ON e.venue_id = v.id
      JOIN seats s ON w.offered_seat_id = s.id
      JOIN users u ON w.user_id = u.id
      WHERE w.id = ? AND w.status = 'OFFERED'
    `, [waitlistId]);

    if (!offer) {
      return res.status(404).json({ error: 'Active waitlist offer not found or expired' });
    }
    
    if (offer.offer_expires_at < Date.now()) {
      return res.status(410).json({ error: 'This waitlist checkout window has expired' });
    }

    res.json(offer);
  } catch (error) {
    res.status(500).json({ error: 'Failed to load waitlist offer' });
  } finally {
    await db.close();
  }
});

// Complete Waitlist Booking
app.post('/api/waitlist/offers/:waitlistId/complete', authenticateToken, async (req, res) => {
  const waitlistId = Number(req.params.waitlistId);
  const db = await getDbConnection();
  try {
    await db.run('BEGIN IMMEDIATE TRANSACTION');

    // Fetch offer
    const offer = await db.get('SELECT * FROM waitlist WHERE id = ?', [waitlistId]);
    if (!offer || offer.status !== 'OFFERED' || offer.user_id !== req.user.id) {
      await db.run('ROLLBACK');
      return res.status(400).json({ error: 'Invalid or unauthorized waitlist offer' });
    }

    if (offer.offer_expires_at < Date.now()) {
      await db.run('ROLLBACK');
      return res.status(400).json({ error: 'Waitlist checkout offer has expired' });
    }

    // Load Pricing & Event Details
    const event = await db.get('SELECT e.*, v.name as venue_name FROM events e JOIN venues v ON e.venue_id = v.id WHERE e.id = ?', [offer.event_id]);
    const price = offer.seat_category === 'PREMIUM' ? event.premium_price : event.standard_price;
    const now = Date.now();

    // Create Booking
    const bookingRef = `NS-WL-${Math.random().toString(36).substring(2, 8).toUpperCase()}-${Date.now().toString().slice(-4)}`;
    const bookingResult = await db.run(
      `INSERT INTO bookings (event_id, user_id, booking_reference, status, total_price, created_at) 
       VALUES (?, ?, ?, 'CONFIRMED', ?, ?)`,
      [offer.event_id, req.user.id, bookingRef, price, now]
    );
    const bookingId = bookingResult.lastID;

    // Link booking seat
    await db.run('INSERT INTO booking_seats (booking_id, seat_id) VALUES (?, ?)', [bookingId, offer.offered_seat_id]);

    // Update Seat Status to BOOKED
    await db.run(
      `UPDATE seat_status 
       SET status = 'BOOKED', held_by = NULL, held_until = NULL, booking_id = ? 
       WHERE event_id = ? AND seat_id = ?`,
      [bookingId, offer.event_id, offer.offered_seat_id]
    );

    // Update Waitlist to COMPLETED
    await db.run(`UPDATE waitlist SET status = 'COMPLETED' WHERE id = ?`, [waitlistId]);

    await db.run('COMMIT');

    // Generate Base64 QR Code
    const qrData = JSON.stringify({
      ref: bookingRef,
      event: event.title,
      date: event.date,
      seats: `Seat #${offer.offered_seat_id}`
    });
    const qrCodeUrl = await qrCode.toDataURL(qrData);

    // Send confirmation email
    sendEmail({
      to: req.user.email,
      subject: `Booking Confirmed (Waitlist): ${event.title} [${bookingRef}]`,
      type: 'booking_confirmation',
      data: {
        bookingReference: bookingRef,
        userName: req.user.name,
        eventTitle: event.title,
        eventDate: event.date,
        eventTime: event.time,
        venueName: event.venue_name,
        seats: [`Seat #${offer.offered_seat_id} (${offer.seat_category})`],
        totalPrice: price,
        qrCode: qrCodeUrl
      }
    }).catch(e => console.error('Error sending confirmation email:', e));

    // Broadcast SSE update
    broadcastSeatUpdate(offer.event_id, { 
      type: 'seats_booked', 
      seats: [{ id: offer.offered_seat_id, status: 'BOOKED', held_by: null, held_until: null, booking_id: bookingId }] 
    });

    res.json({
      success: true,
      booking: {
        id: bookingId,
        reference: bookingRef,
        totalPrice: price,
        qrCode: qrCodeUrl
      }
    });

  } catch (error) {
    await db.run('ROLLBACK');
    res.status(500).json({ error: 'Checkout failed due to server error: ' + error.message });
  } finally {
    await db.close();
  }
});


// ==========================================
// MOCK EMAIL LOGS VIEWER
// ==========================================

// Get sent emails logs (for demonstration purposes)
app.get('/api/admin/emails', async (req, res) => {
  try {
    const emails = getAllEmails();
    res.json(emails);
  } catch (error) {
    res.status(500).json({ error: 'Failed to read email logs' });
  }
});

// Clear email logs
app.delete('/api/admin/emails', async (req, res) => {
  try {
    clearEmails();
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to clear emails' });
  }
});


// ==========================================
// BACKGROUND CRON: SEAT TTL CLEANUP & WAITLIST CYCLE
// ==========================================

async function runCleanupCron() {
  const db = await getDbConnection();
  try {
    const now = Date.now();
    
    // ----------------------------------------------------
    // 1. Release expired standard seat holds (10-minute TTL)
    // ----------------------------------------------------
    const expiredHolds = await db.all(
      `SELECT event_id, seat_id FROM seat_status 
       WHERE status = 'HELD' 
         AND held_until < ? 
         AND seat_id NOT IN (SELECT COALESCE(offered_seat_id, 0) FROM waitlist WHERE status = 'OFFERED')`,
      [now]
    );

    if (expiredHolds.length > 0) {
      console.log(`Releasing ${expiredHolds.length} expired seat holds...`);
      
      // We process seats grouped by eventId to minimize SSE broadcast noise
      const eventGroups = {};
      
      await db.run('BEGIN TRANSACTION');
      for (const hold of expiredHolds) {
        await db.run(
          `UPDATE seat_status 
           SET status = 'AVAILABLE', held_by = NULL, held_until = NULL 
           WHERE event_id = ? AND seat_id = ?`,
          [hold.event_id, hold.seat_id]
        );
        
        if (!eventGroups[hold.event_id]) eventGroups[hold.event_id] = [];
        eventGroups[hold.event_id].push({ id: hold.seat_id, status: 'AVAILABLE', held_by: null, held_until: null });
      }
      await db.run('COMMIT');

      // Send broadcasts
      Object.keys(eventGroups).forEach(eventId => {
        broadcastSeatUpdate(eventId, { type: 'seats_released', seats: eventGroups[eventId] });
      });
    }

    // ----------------------------------------------------
    // 2. Reclaim expired waitlist offers (5-minute TTL)
    // ----------------------------------------------------
    const expiredOffers = await db.all(`
      SELECT w.id as waitlist_id, w.event_id, w.offered_seat_id, s.category 
      FROM waitlist w
      JOIN seats s ON w.offered_seat_id = s.id
      WHERE w.status = 'OFFERED' AND w.offer_expires_at < ?
    `, [now]);

    if (expiredOffers.length > 0) {
      console.log(`Waitlist Offer Timeout: Expiring ${expiredOffers.length} offers...`);
      
      for (const offer of expiredOffers) {
        await db.run('BEGIN IMMEDIATE TRANSACTION');
        
        // Mark waitlist entry as EXPIRED
        await db.run('UPDATE waitlist SET status = "EXPIRED" WHERE id = ?', [offer.waitlist_id]);
        
        // Reallocate the seat to the next waitlisted user immediately
        const wasReallocated = await promoteNextWaitlistUser(db, offer.event_id, offer.offered_seat_id, offer.category);
        
        await db.run('COMMIT');

        // Broadcast updates
        if (wasReallocated) {
          const waitlistUser = await db.get(`
            SELECT user_id, offer_expires_at FROM waitlist 
            WHERE event_id = ? AND offered_seat_id = ? AND status = 'OFFERED'
          `, [offer.event_id, offer.offered_seat_id]);
          
          broadcastSeatUpdate(offer.event_id, { 
            type: 'waitlist_expired', 
            seats: [{ id: offer.offered_seat_id, status: 'HELD', held_by: waitlistUser.user_id, held_until: waitlistUser.offer_expires_at }] 
          });
        } else {
          broadcastSeatUpdate(offer.event_id, { 
            type: 'waitlist_expired', 
            seats: [{ id: offer.offered_seat_id, status: 'AVAILABLE', held_by: null, held_until: null }] 
          });
        }
      }
    }

  } catch (error) {
    console.error('Error during cleanup scheduler execution:', error);
  } finally {
    await db.close();
  }
}

// Start cron interval (every 5 seconds)
setInterval(runCleanupCron, 5000);


// Start listening
app.listen(PORT, () => {
  console.log(`NexSeats Express backend running on port ${PORT}`);
});
