import React, { useState, useEffect } from 'react';
import { Mail, RefreshCw, Trash2, ShieldAlert } from 'lucide-react';
import { api } from '../utils/api';

export default function EmailInbox() {
  const [emails, setEmails] = useState([]);
  const [activeEmail, setActiveEmail] = useState(null);
  const [loading, setLoading] = useState(false);

  async function loadEmails() {
    setLoading(true);
    try {
      const data = await api.getEmails();
      setEmails(data);
      if (data.length > 0 && !activeEmail) {
        setActiveEmail(data[0]);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  async function handleClear() {
    if (window.confirm('Clear all logs in the mock inbox?')) {
      try {
        await api.clearEmails();
        setEmails([]);
        setActiveEmail(null);
      } catch (e) {
        console.error(e);
      }
    }
  }

  useEffect(() => {
    loadEmails();
  }, []);

  return (
    <div className="glass-panel" style={{ height: 'calc(100vh - 160px)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {/* Top Header */}
      <div style={{ padding: '15px 30px', borderBottom: '1px solid var(--glass-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h2 style={{ fontSize: '20px', color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Mail size={20} color="#00ffd5" />
            Mock System Mailbox
          </h2>
          <p style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>
            Inspect booking tickets, QR codes, and click waitlist checkout promotion offer links here.
          </p>
        </div>
        
        <div style={{ display: 'flex', gap: '10px' }}>
          <button className="nav-btn" onClick={loadEmails} disabled={loading} style={{ padding: '8px 12px' }}>
            <RefreshCw size={14} className={loading ? 'spin-anim' : ''} />
            Refresh
          </button>
          
          <button className="nav-btn" onClick={handleClear} style={{ padding: '8px 12px', borderColor: 'rgba(244, 63, 94, 0.3)', color: '#f43f5e' }}>
            <Trash2 size={14} />
            Purge Logs
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr', flex: 1, overflow: 'hidden' }}>
        {/* Sidebar Email List */}
        <div style={{ borderRight: '1px solid var(--glass-border)', overflowY: 'auto' }}>
          {emails.length === 0 ? (
            <div style={{ padding: '40px 20px', textAlignment: 'center', color: '#64748b', fontSize: '14px', textAlign: 'center' }}>
              <Mail size={32} style={{ margin: '0 auto 12px auto', opacity: 0.3, display: 'block' }} />
              No emails sent yet.<br/>
              Book a seat or cancel to trigger system emails.
            </div>
          ) : (
            emails.map(email => (
              <div 
                key={email.id} 
                className={`email-item ${activeEmail?.id === email.id ? 'active' : ''}`}
                onClick={() => setActiveEmail(email)}
              >
                <div className="email-item-subject">{email.subject}</div>
                <div className="email-item-to">To: {email.to}</div>
                <div className="email-item-time">
                  {new Date(email.sent_at).toLocaleTimeString()} | {new Date(email.sent_at).toLocaleDateString()}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Email View Area */}
        <div style={{ background: '#090a10', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          {activeEmail ? (
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
              {/* Header Info */}
              <div style={{ padding: '20px 30px', borderBottom: '1px solid rgba(255, 255, 255, 0.05)', background: 'rgba(255, 255, 255, 0.01)' }}>
                <h3 style={{ fontSize: '18px', color: '#fff' }}>{activeEmail.subject}</h3>
                <div style={{ fontSize: '13px', color: '#94a3b8', marginTop: '6px' }}>
                  <strong>From:</strong> system@nexseats.com &bull; <strong>To:</strong> {activeEmail.to}
                </div>
                <div style={{ fontSize: '11px', color: '#64748b', marginTop: '4px' }}>
                  <strong>Sent:</strong> {new Date(activeEmail.sent_at).toString()}
                </div>
              </div>

              {/* Render Body Frame */}
              <div style={{ flex: 1, padding: '30px', overflowY: 'auto', display: 'flex', justifyContent: 'center', background: '#05060a' }}>
                <div 
                  style={{ width: '100%', maxWidth: '600px', height: 'fit-content' }}
                  dangerouslySetInnerHTML={{ __html: activeEmail.body_html }}
                />
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirections: 'column', height: '100%', justifyContent: 'center', alignItems: 'center', color: '#64748b', flexDirection: 'column' }}>
              <ShieldAlert size={48} style={{ opacity: 0.15, marginBottom: '15px' }} />
              <span>Select an email from the left sidebar to read details.</span>
            </div>
          )}
        </div>
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        .spin-anim {
          animation: spin 1s linear infinite;
        }
      ` }} />
    </div>
  );
}
