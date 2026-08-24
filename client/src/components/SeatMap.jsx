import React, { useState } from 'react';
import { ShieldCheck, Flame, Trash2, ArrowRight } from 'lucide-react';

export default function SeatMap({ 
  event, 
  seats, 
  user, 
  selectedSeats, 
  onSeatClick, 
  onCheckout, 
  onJoinWaitlist,
  onReleaseAll,
  ttlMinutes,
  setTtlMinutes,
  holdExpiryTime,
  countdownSecs
}) {
  const [waitlistCategory, setWaitlistCategory] = useState('STANDARD');

  // Group seats by row
  const rows = {};
  seats.forEach(seat => {
    if (!rows[seat.row_num]) {
      rows[seat.row_num] = [];
    }
    rows[seat.row_num].push(seat);
  });

  const premiumAvailable = seats.some(s => s.category === 'PREMIUM' && s.status === 'AVAILABLE');
  const standardAvailable = seats.some(s => s.category === 'STANDARD' && s.status === 'AVAILABLE');

  // Calculate total checkout cost
  const totalPrice = selectedSeats.reduce((acc, seatId) => {
    const seat = seats.find(s => s.id === seatId);
    if (!seat) return acc;
    return acc + (seat.category === 'PREMIUM' ? event.premium_price : event.standard_price);
  }, 0);

  return (
    <div className="seat-map-layout">
      {/* Visual Seat Selector Grid */}
      <div className="glass-panel seat-grid-container">
        <div className="screen-indicator">
          <div className="screen-text">STAGE / SCREEN</div>
        </div>

        <div className="seats-grid">
          {Object.keys(rows).map(rowNum => (
            <div key={rowNum} className="seat-row">
              <div className="row-label">Row {rowNum}</div>
              {rows[rowNum].map(seat => {
                const isSelected = selectedSeats.includes(seat.id);
                const isBooked = seat.status === 'BOOKED';
                const isHeldByOthers = seat.status === 'HELD' && seat.held_by !== user?.id;
                const isHeldByMe = seat.status === 'HELD' && seat.held_by === user?.id;

                let seatClass = 'seat-cell';
                if (seat.category === 'PREMIUM') seatClass += ' premium';
                if (seat.category === 'STANDARD') seatClass += ' standard';
                if (isBooked) seatClass += ' booked';
                if (isHeldByOthers) seatClass += ' held-others';
                if (isHeldByMe || isSelected) seatClass += ' held-self';

                // Format price
                const seatPrice = seat.category === 'PREMIUM' ? event.premium_price : event.standard_price;

                return (
                  <button
                    key={seat.id}
                    className={seatClass}
                    onClick={() => onSeatClick(seat)}
                    disabled={isBooked || isHeldByOthers}
                    title={`Row ${seat.row_num}, Seat ${seat.col_num} (${seat.category}) - $${seatPrice}`}
                  />
                );
              })}
            </div>
          ))}
        </div>

        {/* Legend */}
        <div className="seating-legend">
          <div className="legend-item">
            <div className="legend-box available-p" />
            <span>Premium Available (${event.premium_price})</span>
          </div>
          <div className="legend-item">
            <div className="legend-box available-s" />
            <span>Standard Available (${event.standard_price})</span>
          </div>
          <div className="legend-item">
            <div className="legend-box held" />
            <span>Your Selection</span>
          </div>
          <div className="legend-item">
            <div className="legend-box held-o" />
            <span>Held by Others</span>
          </div>
          <div className="legend-item">
            <div className="legend-box booked-l" />
            <span>Booked</span>
          </div>
        </div>
      </div>

      {/* Reservation Sidebar */}
      <div className="glass-panel checkout-sidebar">
        <h3>Reservation Details</h3>

        {selectedSeats.length > 0 ? (
          <div>
            <div className="ttl-timer">
              <Flame size={16} />
              <span>
                Holds expire in: {Math.floor(countdownSecs / 60)}m {countdownSecs % 60}s
              </span>
            </div>

            <div className="sidebar-row">
              <span>Event:</span>
              <strong style={{ color: '#fff' }}>{event.title}</strong>
            </div>

            <div className="sidebar-row">
              <span>Selected Seats:</span>
              <strong style={{ color: '#fff' }}>
                {selectedSeats.map(id => {
                  const s = seats.find(item => item.id === id);
                  return s ? `R${s.row_num}-C${s.col_num}` : '';
                }).filter(Boolean).join(', ')}
              </strong>
            </div>

            <div className="sidebar-row total">
              <span>Total Price:</span>
              <span style={{ color: '#00ffd5' }}>${totalPrice.toFixed(2)}</span>
            </div>

            <div style={{ display: 'flex', gap: '10px', marginTop: '20px' }}>
              <button 
                className="nav-btn" 
                onClick={onReleaseAll} 
                style={{ flex: 1, borderColor: '#f43f5e', color: '#f43f5e' }}
              >
                <Trash2 size={16} />
                Cancel
              </button>
              
              <button 
                className="checkout-btn" 
                onClick={onCheckout}
                style={{ flex: 2, marginTop: 0 }}
                disabled={!user}
              >
                <ShieldCheck size={16} />
                {user ? 'Pay & Book' : 'Sign In to Book'}
              </button>
            </div>
            
            {!user && (
              <p style={{ color: '#94a3b8', fontSize: '12px', textAlign: 'center', marginTop: '12px' }}>
                * Please sign in or register as a customer to complete booking.
              </p>
            )}
          </div>
        ) : (
          <div style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '20px 0' }}>
            <p style={{ fontSize: '15px' }}>Click seats on the grid layout to hold and book.</p>
            
            <div style={{ marginTop: '25px', padding: '15px', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '8px', background: 'rgba(0,0,0,0.1)' }}>
              <label style={{ fontSize: '12px', display: 'block', marginBottom: '8px', color: '#94a3b8' }}>
                Simulate Hold Lock-time:
              </label>
              <select 
                value={ttlMinutes} 
                onChange={(e) => setTtlMinutes(Number(e.target.value))}
                style={{ background: '#111827', border: '1px solid var(--glass-border)', color: '#fff', padding: '6px', borderRadius: '4px', outline: 'none', fontSize: '13px' }}
              >
                <option value={1}>1 Minute (Speed Testing)</option>
                <option value={5}>5 Minutes</option>
                <option value={10}>10 Minutes (Production standard)</option>
              </select>
            </div>
          </div>
        )}

        {/* Waitlist join console */}
        {(!premiumAvailable || !standardAvailable) && (
          <div className="waitlist-panel">
            <h4>Join Waitlist Queue</h4>
            <p style={{ fontSize: '12px', color: '#94a3b8', margin: '5px 0 15px 0' }}>
              Category sold out? Join the queue. On cancellation, seats are offered in order with a 5-minute checkout link.
            </p>
            
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', justifyContent: 'center' }}>
              <select
                value={waitlistCategory}
                onChange={(e) => setWaitlistCategory(e.target.value)}
                style={{ background: '#111827', border: '1px solid var(--glass-border)', color: '#fff', padding: '8px', borderRadius: '4px', fontSize: '13px' }}
              >
                {!premiumAvailable && <option value="PREMIUM">Premium Category</option>}
                {!standardAvailable && <option value="STANDARD">Standard Category</option>}
              </select>

              <button 
                className="waitlist-btn" 
                style={{ margin: 0 }}
                onClick={() => onJoinWaitlist(waitlistCategory)}
              >
                Join Queue
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
