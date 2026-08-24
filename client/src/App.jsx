import React, { useState, useEffect, useRef } from 'react';
import Navbar from './components/Navbar';
import EventCard from './components/EventCard';
import SeatMap from './components/SeatMap';
import AuthModal from './components/AuthModal';
import EmailInbox from './components/EmailInbox';
import { api } from './utils/api';
import { Calendar, Users, MapPin, DollarSign, Plus, ArrowLeft, Loader2, Sparkles, CheckCircle2, AlertTriangle, Clock } from 'lucide-react';

export default function App() {
  // Global States
  const [user, setUser] = useState(null);
  const [activeTab, setActiveTab] = useState('events');
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  // Events & Venue States
  const [events, setEvents] = useState([]);
  const [searchTitle, setSearchTitle] = useState('');
  const [searchDate, setSearchDate] = useState('');
  const [selectedEvent, setSelectedEvent] = useState(null);

  // Seating selection states
  const [seats, setSeats] = useState([]);
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [ttlMinutes, setTtlMinutes] = useState(1);
  const [holdExpiryTime, setHoldExpiryTime] = useState(null);
  const [countdownSecs, setCountdownSecs] = useState(0);

  // Waitlist Promotion Checkout States
  const [waitlistId, setWaitlistId] = useState(null);
  const [waitlistOffer, setWaitlistOffer] = useState(null);

  // History & Organiser States
  const [historyBookings, setHistoryBookings] = useState([]);
  const [historyWaitlist, setHistoryWaitlist] = useState([]);
  const [orgSummary, setOrgSummary] = useState([]);
  const [venues, setVenues] = useState([]);

  // Create Event Form States
  const [newEventTitle, setNewEventTitle] = useState('');
  const [newEventDesc, setNewEventDesc] = useState('');
  const [newEventDate, setNewEventDate] = useState('');
  const [newEventTime, setNewEventTime] = useState('');
  const [newEventVenue, setNewEventVenue] = useState('');
  const [newEventPremPrice, setNewEventPremPrice] = useState(100);
  const [newEventStdPrice, setNewEventStdPrice] = useState(50);

  // Create Venue Form States
  const [newVenueName, setNewVenueName] = useState('');
  const [newVenueRows, setNewVenueRows] = useState(5);
  const [newVenueCols, setNewVenueCols] = useState(6);
  const [newVenuePremRows, setNewVenuePremRows] = useState(1);

  // SSE stream reference
  const sseSourceRef = useRef(null);
  const countdownIntervalRef = useRef(null);

  // Bootstrapping
  useEffect(() => {
    async function checkAuth() {
      const profile = await api.getMe();
      if (profile) {
        setUser(profile.user);
      }
    }
    checkAuth();
    loadEvents();

    // Check for Waitlist Offer ID in URL query params on load
    const urlParams = new URLSearchParams(window.location.search);
    const wId = urlParams.get('waitlist_id');
    if (wId) {
      setWaitlistId(wId);
      setActiveTab('checkout');
      loadWaitlistOffer(wId);
    }
  }, []);

  // Poll event statistics when entering Organiser console
  useEffect(() => {
    if (user && (user.role === 'ORGANISER' || user.role === 'ADMIN') && activeTab === 'organiser') {
      loadOrganiserData();
    }
    if (user && activeTab === 'history') {
      loadHistory();
    }
  }, [activeTab, user]);

  // Handle SSE live stream initialization
  useEffect(() => {
    if (selectedEvent) {
      // Clean up previous SSE connections
      if (sseSourceRef.current) {
        sseSourceRef.current.close();
      }

      loadSeats(selectedEvent.id);

      // Establish new Server-Sent Events stream
      const sse = new EventSource(`/api/events/${selectedEvent.id}/live`);
      sseSourceRef.current = sse;

      sse.onmessage = (event) => {
        const update = JSON.parse(event.data);
        console.log('SSE message received:', update);

        if (update.seats && Array.isArray(update.seats)) {
          setSeats(prevSeats => {
            const seatsMap = new Map(prevSeats.map(s => [s.id, s]));
            update.seats.forEach(updatedSeat => {
              const current = seatsMap.get(updatedSeat.id);
              if (current) {
                seatsMap.set(updatedSeat.id, { ...current, ...updatedSeat });
              }
            });
            return Array.from(seatsMap.values());
          });
        }
      };

      sse.onerror = (err) => {
        console.error('SSE connection error:', err);
      };
    } else {
      if (sseSourceRef.current) {
        sseSourceRef.current.close();
        sseSourceRef.current = null;
      }
    }

    return () => {
      if (sseSourceRef.current) {
        sseSourceRef.current.close();
      }
    };
  }, [selectedEvent]);

  // Countdown timer for seat hold expiry
  useEffect(() => {
    if (holdExpiryTime) {
      if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
      
      const updateTimer = () => {
        const remaining = Math.max(0, Math.round((holdExpiryTime - Date.now()) / 1000));
        setCountdownSecs(remaining);
        
        if (remaining <= 0) {
          clearInterval(countdownIntervalRef.current);
          setSelectedSeats([]);
          setHoldExpiryTime(null);
          alert("Your seat reservation timer expired! The seats have been released.");
          if (selectedEvent) loadSeats(selectedEvent.id);
        }
      };
      
      updateTimer();
      countdownIntervalRef.current = setInterval(updateTimer, 1000);
    } else {
      if (countdownIntervalRef.current) {
        clearInterval(countdownIntervalRef.current);
      }
      setCountdownSecs(0);
    }

    return () => {
      if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
    };
  }, [holdExpiryTime]);


  // ==========================================
  // API INVOCATIONS
  // ==========================================

  async function loadEvents() {
    setLoading(true);
    try {
      const data = await api.getEvents(searchTitle, searchDate);
      setEvents(data);
    } catch (e) {
      alert('Error fetching events: ' + e.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadSeats(eventId) {
    try {
      const data = await api.getSeats(eventId);
      setSeats(data);
    } catch (e) {
      console.error('Error fetching seats:', e);
    }
  }

  async function loadWaitlistOffer(wId) {
    try {
      const offer = await api.getWaitlistOffer(wId);
      setWaitlistOffer(offer);
    } catch (e) {
      alert('Error loading waitlist promotion details: ' + e.message);
      setActiveTab('events');
      setWaitlistId(null);
    }
  }

  async function loadHistory() {
    try {
      const data = await api.getHistory();
      setHistoryBookings(data.bookings);
      setHistoryWaitlist(data.waitlist);
    } catch (e) {
      console.error('Error loading history:', e);
    }
  }

  async function loadOrganiserData() {
    try {
      const summary = await api.getOrganiserSummary();
      setOrgSummary(summary);
      const venueList = await api.getVenues();
      setVenues(venueList);
      if (venueList.length > 0 && !newEventVenue) {
        setNewEventVenue(venueList[0].id);
      }
    } catch (e) {
      console.error('Error loading organiser data:', e);
    }
  }

  // Handle seat clicks (Hold & Release API triggers)
  async function handleSeatClick(seat) {
    if (!user) {
      setIsAuthOpen(true);
      return;
    }

    const isSelected = selectedSeats.includes(seat.id);

    try {
      if (isSelected) {
        // Release hold
        await api.releaseSeats(selectedEvent.id, [seat.id]);
        setSelectedSeats(prev => prev.filter(id => id !== seat.id));
        if (selectedSeats.length <= 1) {
          setHoldExpiryTime(null);
        }
      } else {
        // Request hold
        const data = await api.holdSeats(selectedEvent.id, [seat.id], ttlMinutes);
        setSelectedSeats(prev => [...prev, seat.id]);
        setHoldExpiryTime(data.heldUntil);
      }
    } catch (e) {
      alert(e.message);
    }
  }

  async function handleReleaseAll() {
    if (selectedSeats.length === 0) return;
    try {
      await api.releaseSeats(selectedEvent.id, selectedSeats);
      setSelectedSeats([]);
      setHoldExpiryTime(null);
    } catch (e) {
      console.error(e);
    }
  }

  // Book Seats (checkout completion)
  async function handleCheckout() {
    if (selectedSeats.length === 0) return;
    setLoading(true);
    try {
      const result = await api.bookSeats(selectedEvent.id, selectedSeats);
      alert(`Payment Successful! Booking Confirmed.\nBooking Reference: ${result.booking.reference}`);
      setSelectedSeats([]);
      setHoldExpiryTime(null);
      loadSeats(selectedEvent.id);
      setActiveTab('history');
    } catch (e) {
      alert(e.message);
    } finally {
      setLoading(false);
    }
  }

  // Join Event Waitlist
  async function handleJoinWaitlist(category) {
    if (!user) {
      setIsAuthOpen(true);
      return;
    }
    try {
      await api.joinWaitlist(selectedEvent.id, category);
      alert('Success! You have joined the waitlist queue for this category. We will email you immediately if a seat opens.');
      loadHistory();
    } catch (e) {
      alert(e.message);
    }
  }

  // Cancel Existing Booking (Triggering autowaitlist reallocation!)
  async function handleCancelBooking(bookingId) {
    if (window.confirm('Are you sure you want to cancel this booking? This action is irreversible.')) {
      try {
        await api.cancelBooking(bookingId);
        alert('Booking cancelled successfully. The seats have been re-allocated to waitlist candidates.');
        loadHistory();
      } catch (e) {
        alert(e.message);
      }
    }
  }

  // Complete Booking for waitlist offer promotion
  async function handleCompleteWaitlistBooking() {
    if (!waitlistOffer) return;
    setLoading(true);
    try {
      const result = await api.completeWaitlistBooking(waitlistOffer.id);
      alert(`Booking Confirmed!\nBooking Reference: ${result.booking.reference}`);
      setWaitlistOffer(null);
      setWaitlistId(null);
      // Remove query string from URL
      window.history.replaceState({}, document.title, window.location.pathname);
      setActiveTab('history');
    } catch (e) {
      alert(e.message);
    } finally {
      setLoading(false);
    }
  }

  // Create Event Submit
  async function handleCreateEvent(e) {
    e.preventDefault();
    if (!newEventVenue) {
      alert('Please select or create a venue first.');
      return;
    }
    try {
      await api.createEvent({
        title: newEventTitle,
        description: newEventDesc,
        date: newEventDate,
        time: newEventTime,
        venue_id: Number(newEventVenue),
        premium_price: Number(newEventPremPrice),
        standard_price: Number(newEventStdPrice)
      });
      alert('Event published successfully!');
      setNewEventTitle('');
      setNewEventDesc('');
      setNewEventDate('');
      setNewEventTime('');
      loadOrganiserData();
    } catch (e) {
      alert(e.message);
    }
  }

  // Create Venue Submit
  async function handleCreateVenue(e) {
    e.preventDefault();
    try {
      await api.createVenue({
        name: newVenueName,
        rows_count: Number(newVenueRows),
        cols_count: Number(newVenueCols),
        premium_rows: Number(newVenuePremRows)
      });
      alert('Venue and Seat layouts created successfully!');
      setNewVenueName('');
      loadOrganiserData();
    } catch (e) {
      alert(e.message);
    }
  }

  function handleLogout() {
    api.logout();
    setUser(null);
    setActiveTab('events');
    setSelectedEvent(null);
    setSelectedSeats([]);
    setHoldExpiryTime(null);
  }

  return (
    <div className="app-container">
      <Navbar 
        user={user} 
        onAuthClick={() => setIsAuthOpen(true)} 
        onLogout={handleLogout}
        activeTab={activeTab}
        setActiveTab={(tab) => {
          setActiveTab(tab);
          if (tab === 'events') {
            setSelectedEvent(null);
            setSelectedSeats([]);
            setHoldExpiryTime(null);
          }
        }}
      />

      <main className="main-content">
        {/* ==========================================
            TAB: EVENTS LIST & DETAILS
            ========================================== */}
        {activeTab === 'events' && (
          <div>
            {!selectedEvent ? (
              <div>
                <div className="dashboard-hero">
                  <h2>Seamless Entertainment Bookings</h2>
                  <p>Secure seats in real-time, experience premium movies and concerts with zero conflicts.</p>
                </div>

                {/* Filters */}
                <div className="glass-panel filters-bar">
                  <div className="search-input-wrapper">
                    <input 
                      type="text" 
                      placeholder="Search event title..." 
                      value={searchTitle} 
                      onChange={(e) => setSearchTitle(e.target.value)}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: '10px' }}>
                    <input 
                      type="date" 
                      value={searchDate} 
                      onChange={(e) => setSearchDate(e.target.value)}
                      style={{ background: 'rgba(0,0,0,0.3)', border: '1px solid var(--glass-border)', color: '#fff', borderRadius: '10px', padding: '0 15px', outline: 'none' }}
                    />
                    <button className="nav-btn primary" onClick={loadEvents}>
                      Search
                    </button>
                  </div>
                </div>

                {loading ? (
                  <div style={{ display: 'flex', justifyContent: 'center', padding: '60px 0' }}>
                    <Loader2 className="spin-anim" size={36} color="#00ffd5" />
                  </div>
                ) : (
                  <div className="event-grid">
                    {events.map(event => (
                      <EventCard 
                        key={event.id} 
                        event={event} 
                        onClick={() => setSelectedEvent(event)} 
                      />
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div>
                {/* Seat Map Detail */}
                <div style={{ marginBottom: '25px', display: 'flex', alignItems: 'center', gap: '20px' }}>
                  <button className="nav-btn" onClick={() => { setSelectedEvent(null); setSelectedSeats([]); setHoldExpiryTime(null); }}>
                    <ArrowLeft size={16} />
                    Back to Listings
                  </button>
                  <div>
                    <h2 style={{ fontSize: '28px', color: '#fff' }}>{selectedEvent.title}</h2>
                    <p style={{ color: '#94a3b8', fontSize: '14px', display: 'flex', gap: '15px', marginTop: '4px' }}>
                      <span>Date: {selectedEvent.date}</span>
                      <span>Time: {selectedEvent.time}</span>
                      <span>Venue: {selectedEvent.venue_name}</span>
                    </p>
                  </div>
                </div>

                <SeatMap 
                  event={selectedEvent}
                  seats={seats}
                  user={user}
                  selectedSeats={selectedSeats}
                  onSeatClick={handleSeatClick}
                  onCheckout={handleCheckout}
                  onJoinWaitlist={handleJoinWaitlist}
                  onReleaseAll={handleReleaseAll}
                  ttlMinutes={ttlMinutes}
                  setTtlMinutes={setTtlMinutes}
                  holdExpiryTime={holdExpiryTime}
                  countdownSecs={countdownSecs}
                />
              </div>
            )}
          </div>
        )}

        {/* ==========================================
            TAB: BOOKING HISTORY
            ========================================== */}
        {activeTab === 'history' && user && (
          <div className="history-grid">
            {/* My Confirmed Tickets */}
            <div className="history-section">
              <h3>My Booking Tickets</h3>
              {historyBookings.length === 0 ? (
                <p style={{ color: '#64748b' }}>No tickets booked yet.</p>
              ) : (
                historyBookings.map(booking => (
                  <div key={booking.id} className={`glass-panel ticket-card ${booking.status === 'CANCELLED' ? 'cancelled' : ''}`}>
                    <div className="ticket-info">
                      <div className="ticket-ref">{booking.booking_reference}</div>
                      <h4 style={{ color: '#fff', fontSize: '18px', margin: '4px 0' }}>{booking.event_title}</h4>
                      <p style={{ fontSize: '13px', color: '#94a3b8' }}>
                        {booking.event_date} @ {booking.event_time} | {booking.venue_name}
                      </p>
                      <p style={{ fontSize: '13px', color: '#00ffd5', marginTop: '6px', fontWeight: '600' }}>
                        Seats: {booking.seats}
                      </p>
                      <p style={{ fontSize: '15px', color: '#f43f5e', fontWeight: '700', marginTop: '10px' }}>
                        Total Paid: ${booking.total_price.toFixed(2)}
                      </p>
                      {booking.status === 'CONFIRMED' ? (
                        <button className="cancel-booking-btn" onClick={() => handleCancelBooking(booking.id)}>
                          Cancel Booking
                        </button>
                      ) : (
                        <span className="badge danger" style={{ marginTop: '15px', display: 'inline-block' }}>Cancelled</span>
                      )}
                    </div>

                    {booking.status === 'CONFIRMED' && (
                      <div className="ticket-qr-container">
                        {/* We will write a small mock QR image, or render standard server base64 data URL */}
                        <img src={`https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${booking.booking_reference}`} alt="QR code" />
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* My Waitlist Inquiries */}
            <div className="history-section">
              <h3>My Active Waitlist Positions</h3>
              {historyWaitlist.length === 0 ? (
                <p style={{ color: '#64748b' }}>No active waitlist requests.</p>
              ) : (
                historyWaitlist.map(waitlist => (
                  <div key={waitlist.id} className="glass-panel" style={{ padding: '20px', marginBottom: '15px', borderLeft: '4px solid #ea580c' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <h4 style={{ color: '#fff', fontSize: '16px' }}>{waitlist.event_title}</h4>
                      <span className={`badge ${waitlist.status === 'PENDING' ? 'warning' : waitlist.status === 'OFFERED' ? 'success' : 'danger'}`}>
                        {waitlist.status}
                      </span>
                    </div>
                    <p style={{ fontSize: '12px', color: '#94a3b8', marginTop: '4px' }}>
                      Requested Category: <strong style={{ color: '#00ffd5' }}>{waitlist.seat_category}</strong>
                    </p>
                    {waitlist.status === 'OFFERED' && (
                      <div style={{ marginTop: '15px', padding: '10px', background: 'rgba(0, 255, 213, 0.05)', borderRadius: '6px', border: '1px solid rgba(0, 255, 213, 0.2)' }}>
                        <p style={{ fontSize: '13px', color: '#fff' }}>
                          A seat has been offered to you! Expiry: {new Date(waitlist.offer_expires_at).toLocaleTimeString()}
                        </p>
                        <button 
                          className="checkout-btn" 
                          style={{ padding: '8px 12px', fontSize: '12px', marginTop: '8px', width: 'auto' }}
                          onClick={() => {
                            setWaitlistId(waitlist.id);
                            setActiveTab('checkout');
                            loadWaitlistOffer(waitlist.id);
                          }}
                        >
                          Proceed to Checkout
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* ==========================================
            TAB: ORGANISER DASHBOARD
            ========================================== */}
        {activeTab === 'organiser' && user && (user.role === 'ORGANISER' || user.role === 'ADMIN') && (
          <div>
            <div className="organiser-stats-row">
              <div className="glass-panel stat-card">
                <span style={{ color: '#94a3b8', fontSize: '13px' }}>Gross Ticket Sales</span>
                <div className="stat-val revenue">
                  ${orgSummary.reduce((acc, e) => acc + e.total_revenue, 0).toFixed(2)}
                </div>
              </div>
              <div className="glass-panel stat-card">
                <span style={{ color: '#94a3b8', fontSize: '13px' }}>Published Events</span>
                <div className="stat-val">{orgSummary.length}</div>
              </div>
              <div className="glass-panel stat-card">
                <span style={{ color: '#94a3b8', fontSize: '13px' }}>Total Sold Tickets</span>
                <div className="stat-val">{orgSummary.reduce((acc, e) => acc + e.booked_seats, 0)}</div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: '30px', marginTop: '40px' }}>
              {/* Event listing summaries */}
              <div className="glass-panel" style={{ padding: '30px' }}>
                <h3 style={{ fontSize: '18px', color: '#fff', marginBottom: '20px' }}>Manage Event Listings</h3>
                <table className="event-summary-table">
                  <thead>
                    <tr>
                      <th>Event Details</th>
                      <th>Venue</th>
                      <th>Ticket Sales</th>
                      <th>Waitlist</th>
                      <th>Gross Rev.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orgSummary.map(e => (
                      <tr key={e.id}>
                        <td>
                          <div style={{ fontWeight: '600', color: '#fff' }}>{e.title}</div>
                          <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>{e.date} @ {e.time}</div>
                        </td>
                        <td>{e.venue_name}</td>
                        <td>
                          {e.booked_seats} / {e.total_seats} ({Math.round((e.booked_seats / e.total_seats) * 100) || 0}%)
                        </td>
                        <td>
                          <span className={`badge ${e.waitlist_count > 0 ? 'warning' : 'success'}`}>
                            {e.waitlist_count} pending
                          </span>
                        </td>
                        <td style={{ fontWeight: '600', color: '#00ffd5' }}>${e.total_revenue.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Sidebar forms */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '30px' }}>
                {/* Create Event */}
                <div className="glass-panel" style={{ padding: '30px' }}>
                  <h3 style={{ fontSize: '18px', color: '#fff', marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Plus size={18} color="#00ffd5" /> Create Event Listing
                  </h3>
                  <form onSubmit={handleCreateEvent}>
                    <div className="form-group">
                      <label>Event / Movie Title</label>
                      <input type="text" required value={newEventTitle} onChange={(e) => setNewEventTitle(e.target.value)} placeholder="e.g. Inception Live Concert" />
                    </div>
                    <div className="form-group">
                      <label>Description</label>
                      <input type="text" value={newEventDesc} onChange={(e) => setNewEventDesc(e.target.value)} placeholder="e.g. A visual and musical cinema concert" />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px' }}>
                      <div className="form-group">
                        <label>Date</label>
                        <input type="date" required value={newEventDate} onChange={(e) => setNewEventDate(e.target.value)} />
                      </div>
                      <div className="form-group">
                        <label>Time</label>
                        <input type="time" required value={newEventTime} onChange={(e) => setNewEventTime(e.target.value)} />
                      </div>
                    </div>
                    <div className="form-group">
                      <label>Venue Location</label>
                      <select value={newEventVenue} onChange={(e) => setNewEventVenue(e.target.value)}>
                        {venues.map(v => (
                          <option key={v.id} value={v.id}>{v.name} ({v.rows_count * v.cols_count} seats)</option>
                        ))}
                      </select>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px' }}>
                      <div className="form-group">
                        <label>Premium Price ($)</label>
                        <input type="number" required value={newEventPremPrice} onChange={(e) => setNewEventPremPrice(Number(e.target.value))} />
                      </div>
                      <div className="form-group">
                        <label>Standard Price ($)</label>
                        <input type="number" required value={newEventStdPrice} onChange={(e) => setNewEventStdPrice(Number(e.target.value))} />
                      </div>
                    </div>
                    <button type="submit" className="submit-btn" style={{ marginTop: '10px' }}>Publish Listing</button>
                  </form>
                </div>

                {/* Create Venue */}
                <div className="glass-panel" style={{ padding: '30px' }}>
                  <h3 style={{ fontSize: '18px', color: '#fff', marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Plus size={18} color="#f43f5e" /> Register Venue & Seat Config
                  </h3>
                  <form onSubmit={handleCreateVenue}>
                    <div className="form-group">
                      <label>Venue Name</label>
                      <input type="text" required value={newVenueName} onChange={(e) => setNewVenueName(e.target.value)} placeholder="e.g. IMAX Theater Hall C" />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                      <div className="form-group">
                        <label>Row Count</label>
                        <input type="number" min={1} max={15} required value={newVenueRows} onChange={(e) => setNewVenueRows(Number(e.target.value))} />
                      </div>
                      <div className="form-group">
                        <label>Col Count</label>
                        <input type="number" min={1} max={15} required value={newVenueCols} onChange={(e) => setNewVenueCols(Number(e.target.value))} />
                      </div>
                      <div className="form-group">
                        <label>Premium Rows</label>
                        <input type="number" min={0} max={15} required value={newVenuePremRows} onChange={(e) => setNewVenuePremRows(Number(e.target.value))} />
                      </div>
                    </div>
                    <button type="submit" className="submit-btn" style={{ background: 'linear-gradient(135deg, #f43f5e 0%, #be123c 100%)', color: '#fff' }}>
                      Register Venue Layout
                    </button>
                  </form>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ==========================================
            TAB: WAITLIST CHECKOUT PROMOTION
            ========================================== */}
        {activeTab === 'checkout' && (
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: '20px' }}>
            {waitlistOffer ? (
              <div className="glass-panel" style={{ width: '100%', maxWidth: '600px', padding: '40px' }}>
                <div style={{ textAlign: 'center', marginBottom: '25px' }}>
                  <span className="badge success" style={{ padding: '6px 12px', fontSize: '12px' }}>
                    Exclusive Reallocation Offer
                  </span>
                  <h2 style={{ fontSize: '28px', color: '#fff', marginTop: '12px' }}>Confirm Your Reserved Seat</h2>
                  <p style={{ color: '#94a3b8', fontSize: '14px', marginTop: '6px' }}>
                    You have been promoted from the waitlist! Secure your seat before the offer timer runs out.
                  </p>
                </div>

                <div style={{ background: 'rgba(255,255,255,0.02)', padding: '20px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.05)', marginBottom: '25px' }}>
                  <div className="sidebar-row">
                    <span>Event:</span>
                    <strong style={{ color: '#fff' }}>{waitlistOffer.event_title}</strong>
                  </div>
                  <div className="sidebar-row">
                    <span>Date & Time:</span>
                    <strong style={{ color: '#fff' }}>{waitlistOffer.event_date} @ {waitlistOffer.event_time}</strong>
                  </div>
                  <div className="sidebar-row">
                    <span>Venue Location:</span>
                    <strong style={{ color: '#fff' }}>{waitlistOffer.venue_name}</strong>
                  </div>
                  <div className="sidebar-row">
                    <span>Allocated Seat:</span>
                    <strong style={{ color: '#00ffd5' }}>Row {waitlistOffer.row_num}, Column {waitlistOffer.col_num} ({waitlistOffer.seat_category})</strong>
                  </div>
                  <div className="sidebar-row total" style={{ marginTop: '15px' }}>
                    <span>Amount Due:</span>
                    <span style={{ color: '#00ffd5' }}>
                      ${(waitlistOffer.seat_category === 'PREMIUM' ? waitlistOffer.premium_price : waitlistOffer.standard_price).toFixed(2)}
                    </span>
                  </div>
                </div>

                {/* Expiry Alarm */}
                <div 
                  className="ttl-timer" 
                  style={{ justifyContent: 'center', padding: '15px', marginBottom: '25px' }}
                >
                  <Clock size={16} />
                  <span>
                    Offer Checkout Expiry: {new Date(waitlistOffer.offer_expires_at).toLocaleTimeString()}
                  </span>
                </div>

                <button 
                  className="checkout-btn" 
                  onClick={handleCompleteWaitlistBooking}
                  disabled={loading}
                >
                  {loading ? 'Processing...' : 'Pay & Confirm Tickets'}
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', color: '#64748b', padding: '80px 0' }}>
                <Loader2 className="spin-anim" size={32} />
                <span style={{ marginTop: '15px' }}>Retrieving your waitlist promotion token...</span>
              </div>
            )}
          </div>
        )}

        {/* ==========================================
            TAB: SYSTEM LOGS / MOCK INBOX
            ========================================== */}
        {activeTab === 'inbox' && <EmailInbox />}
      </main>

      {/* Login & Register Modal Popup */}
      <AuthModal 
        isOpen={isAuthOpen} 
        onClose={() => setIsAuthOpen(false)} 
        onAuthSuccess={(userData) => {
          setUser(userData);
          loadEvents();
        }}
      />
    </div>
  );
}
