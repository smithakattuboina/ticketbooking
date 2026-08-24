import React from 'react';
import { LogIn, LogOut, Ticket, Calendar, BarChart3, Mail, User } from 'lucide-react';

export default function Navbar({ user, onAuthClick, onLogout, activeTab, setActiveTab }) {
  return (
    <nav className="navbar">
      <div className="nav-brand" onClick={() => setActiveTab('events')}>
        <Ticket size={24} color="#00ffd5" />
        <span>NEXSEATS</span>
      </div>

      <div className="nav-links">
        <button 
          className={`nav-btn ${activeTab === 'events' ? 'active' : ''}`}
          onClick={() => setActiveTab('events')}
        >
          <Calendar size={16} />
          Browse Events
        </button>

        {user && user.role === 'CUSTOMER' && (
          <button 
            className={`nav-btn ${activeTab === 'history' ? 'active' : ''}`}
            onClick={() => setActiveTab('history')}
          >
            <Ticket size={16} />
            My Tickets
          </button>
        )}

        {user && (user.role === 'ORGANISER' || user.role === 'ADMIN') && (
          <button 
            className={`nav-btn ${activeTab === 'organiser' ? 'active' : ''}`}
            onClick={() => setActiveTab('organiser')}
          >
            <BarChart3 size={16} />
            Organiser Console
          </button>
        )}

        <button 
          className={`nav-btn ${activeTab === 'inbox' ? 'active' : ''}`}
          onClick={() => setActiveTab('inbox')}
        >
          <Mail size={16} />
          Mock Inbox
        </button>

        <div style={{ width: '1px', height: '24px', background: 'rgba(255,255,255,0.1)' }} />

        {user ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '13px', fontWeight: '600', color: '#fff', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <User size={13} color="#00ffd5" />
                {user.name}
              </div>
              <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                {user.role} | {user.email}
              </div>
            </div>
            <button className="nav-btn" onClick={onLogout} style={{ padding: '8px 12px' }}>
              <LogOut size={16} color="#f43f5e" />
            </button>
          </div>
        ) : (
          <button className="nav-btn primary" onClick={onAuthClick}>
            <LogIn size={16} />
            Sign In
          </button>
        )}
      </div>
    </nav>
  );
}
