import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const emailsDir = path.join(__dirname, 'emails');

// Create emails directory if not exists
if (!fs.existsSync(emailsDir)) {
  fs.mkdirSync(emailsDir, { recursive: true });
}

export async function sendEmail({ to, subject, type, data }) {
  const timestamp = Date.now();
  const filename = `${timestamp}_${type}_${to.replace(/[^a-zA-Z0-9]/g, '_')}.json`;
  const filePath = path.join(emailsDir, filename);

  let bodyHtml = '';

  if (type === 'booking_confirmation') {
    bodyHtml = `
      <div style="font-family: 'Outfit', 'Inter', sans-serif; background-color: #0d0f14; color: #e2e8f0; padding: 40px; border-radius: 12px; max-width: 600px; margin: 0 auto; border: 1px solid #1f2937;">
        <div style="text-align: center; margin-bottom: 30px;">
          <h1 style="color: #00ffd5; margin: 0; font-size: 28px; font-weight: 800; letter-spacing: 1px;">NEXSEATS</h1>
          <p style="color: #94a3b8; margin: 5px 0 0 0; font-size: 14px;">Your Ticket is Confirmed</p>
        </div>
        
        <div style="background: linear-gradient(135deg, #1e1b4b 0%, #0f172a 100%); padding: 25px; border-radius: 8px; border-left: 4px solid #00ffd5; margin-bottom: 25px;">
          <h2 style="margin-top: 0; color: #ffffff; font-size: 20px;">Booking Ref: <span style="color: #00ffd5; font-family: monospace;">${data.bookingReference}</span></h2>
          <p style="margin: 10px 0 0 0; font-size: 15px; line-height: 1.6;">
            Hi <strong>${data.userName}</strong>,<br/>
            Your seat(s) for <strong>${data.eventTitle}</strong> are officially secured.
          </p>
        </div>
        
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 25px; font-size: 14px;">
          <tr>
            <td style="padding: 10px 0; color: #94a3b8;">Event Date & Time:</td>
            <td style="padding: 10px 0; text-align: right; font-weight: 600; color: #ffffff;">${data.eventDate} @ ${data.eventTime}</td>
          </tr>
          <tr>
            <td style="padding: 10px 0; color: #94a3b8;">Venue:</td>
            <td style="padding: 10px 0; text-align: right; font-weight: 600; color: #ffffff;">${data.venueName}</td>
          </tr>
          <tr>
            <td style="padding: 10px 0; color: #94a3b8;">Seats:</td>
            <td style="padding: 10px 0; text-align: right; font-weight: 600; color: #00ffd5;">${data.seats.join(', ')}</td>
          </tr>
          <tr style="border-top: 1px solid #334155;">
            <td style="padding: 15px 0 10px 0; color: #94a3b8; font-size: 16px;">Total Paid:</td>
            <td style="padding: 15px 0 10px 0; text-align: right; font-size: 18px; font-weight: 700; color: #f43f5e;">$${data.totalPrice.toFixed(2)}</td>
          </tr>
        </table>
        
        <div style="text-align: center; padding: 25px; background-color: #111827; border-radius: 8px; margin-bottom: 25px; border: 1px dashed #374151;">
          <p style="margin: 0 0 15px 0; color: #94a3b8; font-size: 13px;">Present this QR code ticket at the venue entry</p>
          <img src="${data.qrCode}" alt="Ticket QR Code" style="background-color: white; padding: 10px; border-radius: 8px; display: inline-block; width: 160px; height: 160px;" />
        </div>
        
        <div style="text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #1f2937; padding-top: 20px;">
          <p style="margin: 0;">&copy; 2026 NexSeats. All rights reserved.</p>
        </div>
      </div>
    `;
  } else if (type === 'waitlist_offer') {
    bodyHtml = `
      <div style="font-family: 'Outfit', 'Inter', sans-serif; background-color: #0d0f14; color: #e2e8f0; padding: 40px; border-radius: 12px; max-width: 600px; margin: 0 auto; border: 1px solid #1f2937;">
        <div style="text-align: center; margin-bottom: 30px;">
          <h1 style="color: #f43f5e; margin: 0; font-size: 28px; font-weight: 800; letter-spacing: 1px;">NEXSEATS</h1>
          <p style="color: #94a3b8; margin: 5px 0 0 0; font-size: 14px;">Waitlist Reservation Promoted</p>
        </div>
        
        <div style="background: linear-gradient(135deg, #31101e 0%, #0f172a 100%); padding: 25px; border-radius: 8px; border-left: 4px solid #f43f5e; margin-bottom: 25px;">
          <h2 style="margin-top: 0; color: #ffffff; font-size: 20px;">A Seat is Open for You!</h2>
          <p style="margin: 10px 0 0 0; font-size: 15px; line-height: 1.6;">
            Hi <strong>${data.userName}</strong>,<br/>
            An event ticket for <strong>${data.eventTitle}</strong> was cancelled and has been allocated to you. We are holding this reservation for you for exactly <strong>5 minutes</strong>.
          </p>
        </div>
        
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 25px; font-size: 14px;">
          <tr>
            <td style="padding: 10px 0; color: #94a3b8;">Event Date & Time:</td>
            <td style="padding: 10px 0; text-align: right; font-weight: 600; color: #ffffff;">${data.eventDate} @ ${data.eventTime}</td>
          </tr>
          <tr>
            <td style="padding: 10px 0; color: #94a3b8;">Category Offered:</td>
            <td style="padding: 10px 0; text-align: right; font-weight: 600; color: #00ffd5;">${data.seatCategory}</td>
          </tr>
          <tr>
            <td style="padding: 10px 0; color: #94a3b8;">Offered Seat:</td>
            <td style="padding: 10px 0; text-align: right; font-weight: 600; color: #ffffff;">Row ${data.rowNum}, Seat ${data.colNum}</td>
          </tr>
          <tr>
            <td style="padding: 10px 0; color: #94a3b8;">Reservation Expiry:</td>
            <td style="padding: 10px 0; text-align: right; font-weight: 700; color: #f43f5e;">${new Date(data.expiresAt).toLocaleTimeString()}</td>
          </tr>
        </table>
        
        <div style="text-align: center; margin-bottom: 30px;">
          <a href="${data.checkoutUrl}" style="background-color: #f43f5e; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 15px; display: inline-block; box-shadow: 0 4px 14px rgba(244, 63, 94, 0.4);">
            Complete Your Booking Now
          </a>
          <p style="margin: 15px 0 0 0; color: #64748b; font-size: 12px;">If you do not complete the booking in 5 minutes, this seat will automatically pass to the next customer in line.</p>
        </div>
        
        <div style="text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #1f2937; padding-top: 20px;">
          <p style="margin: 0;">&copy; 2026 NexSeats. All rights reserved.</p>
        </div>
      </div>
    `;
  }

  const emailRecord = {
    id: timestamp,
    to,
    subject,
    type,
    sent_at: new Date().toISOString(),
    body_html: bodyHtml
  };

  fs.writeFileSync(filePath, JSON.stringify(emailRecord, null, 2), 'utf-8');
  console.log(`Mock Email written to ${filePath} (Subject: ${subject})`);
  return emailRecord;
}

export function getAllEmails() {
  try {
    const files = fs.readdirSync(emailsDir);
    const emails = [];
    for (const file of files) {
      if (file.endsWith('.json')) {
        const filePath = path.join(emailsDir, file);
        const data = fs.readFileSync(filePath, 'utf-8');
        emails.push(JSON.parse(data));
      }
    }
    return emails.sort((a, b) => new Date(b.sent_at) - new Date(a.sent_at));
  } catch (error) {
    console.error('Error listing emails:', error);
    return [];
  }
}

export function clearEmails() {
  try {
    const files = fs.readdirSync(emailsDir);
    for (const file of files) {
      if (file.endsWith('.json')) {
        fs.unlinkSync(path.join(emailsDir, file));
      }
    }
    return true;
  } catch (error) {
    console.error('Error clearing emails:', error);
    return false;
  }
}
