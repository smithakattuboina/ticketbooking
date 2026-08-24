import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import bcrypt from 'bcryptjs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(__dirname, 'database.sqlite');

export async function getDbConnection() {
  return open({
    filename: dbPath,
    driver: sqlite3.Database
  });
}

export async function initDb() {
  const db = await getDbConnection();
  
  // Enable foreign keys
  await db.run('PRAGMA foreign_keys = ON;');

  // Create tables
  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('ADMIN', 'ORGANISER', 'CUSTOMER'))
    );

    CREATE TABLE IF NOT EXISTS venues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      rows_count INTEGER NOT NULL,
      cols_count INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS seats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      venue_id INTEGER NOT NULL,
      row_num INTEGER NOT NULL,
      col_num INTEGER NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('PREMIUM', 'STANDARD')),
      FOREIGN KEY (venue_id) REFERENCES venues(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT,
      date TEXT NOT NULL,
      time TEXT NOT NULL,
      venue_id INTEGER NOT NULL,
      organizer_id INTEGER NOT NULL,
      premium_price REAL NOT NULL,
      standard_price REAL NOT NULL,
      FOREIGN KEY (venue_id) REFERENCES venues(id) ON DELETE CASCADE,
      FOREIGN KEY (organizer_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      booking_reference TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('CONFIRMED', 'CANCELLED')),
      total_price REAL NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS booking_seats (
      booking_id INTEGER NOT NULL,
      seat_id INTEGER NOT NULL,
      PRIMARY KEY (booking_id, seat_id),
      FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
      FOREIGN KEY (seat_id) REFERENCES seats(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS seat_status (
      event_id INTEGER NOT NULL,
      seat_id INTEGER NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('AVAILABLE', 'HELD', 'BOOKED')),
      held_by INTEGER,
      held_until INTEGER,
      booking_id INTEGER,
      PRIMARY KEY (event_id, seat_id),
      FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
      FOREIGN KEY (seat_id) REFERENCES seats(id) ON DELETE CASCADE,
      FOREIGN KEY (held_by) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS waitlist (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      seat_category TEXT NOT NULL CHECK(seat_category IN ('PREMIUM', 'STANDARD')),
      status TEXT NOT NULL CHECK(status IN ('PENDING', 'OFFERED', 'COMPLETED', 'EXPIRED')),
      offered_seat_id INTEGER,
      offered_at INTEGER,
      offer_expires_at INTEGER,
      FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (offered_seat_id) REFERENCES seats(id) ON DELETE SET NULL
    );
  `);

  // Seed default data if empty
  const userCount = await db.get('SELECT COUNT(*) as count FROM users');
  if (userCount.count === 0) {
    console.log('Seeding initial database data...');
    
    // Create Users
    const salt = await bcrypt.genSalt(10);
    const adminHash = await bcrypt.hash('admin123', salt);
    const organiserHash = await bcrypt.hash('organiser123', salt);
    const customerHash = await bcrypt.hash('customer123', salt);

    await db.run('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)', ['System Admin', 'admin@nexseats.com', adminHash, 'ADMIN']);
    const orgResult = await db.run('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)', ['Concert Planner Ltd', 'organiser@nexseats.com', organiserHash, 'ORGANISER']);
    const orgId = orgResult.lastID;
    
    await db.run('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)', ['Alice Johnson', 'alice@nexseats.com', customerHash, 'CUSTOMER']);
    await db.run('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)', ['Bob Smith', 'bob@nexseats.com', customerHash, 'CUSTOMER']);

    // Create Venues
    const venue1Result = await db.run('INSERT INTO venues (name, rows_count, cols_count) VALUES (?, ?, ?)', ['Grand Arena', 6, 8]);
    const venue1Id = venue1Result.lastID;
    
    const venue2Result = await db.run('INSERT INTO venues (name, rows_count, cols_count) VALUES (?, ?, ?)', ['Luxe Cinema', 4, 6]);
    const venue2Id = venue2Result.lastID;

    // Create Seats for Venues
    // Venue 1: Grand Arena (6 rows, 8 columns). Premium: rows 1-2, Standard: rows 3-6.
    for (let r = 1; r <= 6; r++) {
      const category = r <= 2 ? 'PREMIUM' : 'STANDARD';
      for (let c = 1; c <= 8; c++) {
        await db.run('INSERT INTO seats (venue_id, row_num, col_num, category) VALUES (?, ?, ?, ?)', [venue1Id, r, c, category]);
      }
    }

    // Venue 2: Luxe Cinema (4 rows, 6 columns). Premium: rows 1, Standard: rows 2-4.
    for (let r = 1; r <= 4; r++) {
      const category = r === 1 ? 'PREMIUM' : 'STANDARD';
      for (let c = 1; c <= 6; c++) {
        await db.run('INSERT INTO seats (venue_id, row_num, col_num, category) VALUES (?, ?, ?, ?)', [venue2Id, r, c, category]);
      }
    }

    // Create Events
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const dateStr1 = tomorrow.toISOString().split('T')[0];

    const nextWeek = new Date();
    nextWeek.setDate(nextWeek.getDate() + 7);
    const dateStr2 = nextWeek.toISOString().split('T')[0];

    const event1Result = await db.run(
      'INSERT INTO events (title, description, date, time, venue_id, organizer_id, premium_price, standard_price) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ['Cyberpunk Symphony 2088', 'A futuristic synthwave orchestral live concert with neon laser shows.', dateStr1, '20:00', venue1Id, orgId, 120.0, 60.0]
    );
    const event1Id = event1Result.lastID;

    const event2Result = await db.run(
      'INSERT INTO events (title, description, date, time, venue_id, organizer_id, premium_price, standard_price) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ['Retro Cinematic Nights', 'Special screening of retro sci-fi classics with premium dining experience.', dateStr2, '19:30', venue2Id, orgId, 25.0, 12.5]
    );
    const event2Id = event2Result.lastID;

    // Seed seat_status for existing events
    const allSeats = await db.all('SELECT * FROM seats');
    for (const seat of allSeats) {
      const eventId = seat.venue_id === venue1Id ? event1Id : event2Id;
      await db.run('INSERT INTO seat_status (event_id, seat_id, status) VALUES (?, ?, ?)', [eventId, seat.id, 'AVAILABLE']);
    }
    
    console.log('Database seeded successfully.');
  }

  await db.close();
}
