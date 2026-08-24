import React from 'react';
import { Calendar, MapPin, Clock, Users } from 'lucide-react';

export default function EventCard({ event, onClick }) {
  const isSoldOut = event.booked_seats >= event.total_seats;
  const percentBooked = Math.round((event.booked_seats / event.total_seats) * 100) || 0;

  return (
    <div className="glass-panel event-card" onClick={onClick}>
      <div className="event-card-header">
        <span className={`badge ${isSoldOut ? 'danger' : 'success'}`}>
          {isSoldOut ? 'Sold Out' : 'Seats Available'}
        </span>
      </div>

      <h3 className="event-title">{event.title}</h3>
      <p className="event-desc">{event.description}</p>

      <div className="event-meta">
        <div className="meta-item">
          <Calendar size={14} color="#94a3b8" />
          <span>{event.date}</span>
        </div>
        <div className="meta-item">
          <Clock size={14} color="#94a3b8" />
          <span>{event.time}</span>
        </div>
        <div className="meta-item">
          <MapPin size={14} color="#94a3b8" />
          <span>{event.venue_name}</span>
        </div>
        <div className="meta-item">
          <Users size={14} color="#94a3b8" />
          <span>
            {event.booked_seats} / {event.total_seats} seats booked ({percentBooked}%)
          </span>
        </div>
      </div>

      <div className="event-prices">
        <div className="price-box">
          <span>Premium Pass</span>
          <strong>${event.premium_price}</strong>
        </div>
        <div className="price-box" style={{ textAlign: 'right' }}>
          <span>Standard Pass</span>
          <strong className="std">${event.standard_price}</strong>
        </div>
      </div>
    </div>
  );
}
