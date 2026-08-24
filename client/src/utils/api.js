// API client utilities for NexSeats

const BASE_URL = '/api';

function getHeaders() {
  const token = localStorage.getItem('token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {})
  };
}

async function handleResponse(response) {
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || `HTTP error! Status: ${response.status}`);
  }
  return response.json();
}

export const api = {
  // Auth APIs
  async login(email, password) {
    const data = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ email, password })
    }).then(handleResponse);
    if (data.token) {
      localStorage.setItem('token', data.token);
    }
    return data;
  },

  async register(name, email, password, role) {
    const data = await fetch(`${BASE_URL}/auth/register`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ name, email, password, role })
    }).then(handleResponse);
    if (data.token) {
      localStorage.setItem('token', data.token);
    }
    return data;
  },

  async getMe() {
    const token = localStorage.getItem('token');
    if (!token) return null;
    try {
      return await fetch(`${BASE_URL}/auth/me`, {
        headers: getHeaders()
      }).then(handleResponse);
    } catch (e) {
      localStorage.removeItem('token');
      return null;
    }
  },

  logout() {
    localStorage.removeItem('token');
  },

  // Event APIs
  async getEvents(title = '', date = '') {
    const params = new URLSearchParams();
    if (title) params.append('title', title);
    if (date) params.append('date', date);
    return fetch(`${BASE_URL}/events?${params.toString()}`).then(handleResponse);
  },

  async getEventDetails(eventId) {
    return fetch(`${BASE_URL}/events/${eventId}`).then(handleResponse);
  },

  async createEvent(eventData) {
    return fetch(`${BASE_URL}/events`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(eventData)
    }).then(handleResponse);
  },

  async getVenues() {
    return fetch(`${BASE_URL}/venues`, {
      headers: getHeaders()
    }).then(handleResponse);
  },

  async createVenue(venueData) {
    return fetch(`${BASE_URL}/venues`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(venueData)
    }).then(handleResponse);
  },

  async getOrganiserSummary() {
    return fetch(`${BASE_URL}/organiser/summary`, {
      headers: getHeaders()
    }).then(handleResponse);
  },

  // Seating APIs
  async getSeats(eventId) {
    return fetch(`${BASE_URL}/events/${eventId}/seats`).then(handleResponse);
  },

  async holdSeats(eventId, seatIds, ttlMinutes = 1) {
    return fetch(`${BASE_URL}/events/${eventId}/hold`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ seatIds, ttlMinutes })
    }).then(handleResponse);
  },

  async releaseSeats(eventId, seatIds) {
    return fetch(`${BASE_URL}/events/${eventId}/release`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ seatIds })
    }).then(handleResponse);
  },

  // Booking and Waitlist APIs
  async bookSeats(eventId, seatIds) {
    return fetch(`${BASE_URL}/bookings`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ eventId, seatIds })
    }).then(handleResponse);
  },

  async joinWaitlist(eventId, seatCategory) {
    return fetch(`${BASE_URL}/waitlist/join`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ eventId, seatCategory })
    }).then(handleResponse);
  },

  async getHistory() {
    return fetch(`${BASE_URL}/users/history`, {
      headers: getHeaders()
    }).then(handleResponse);
  },

  async cancelBooking(bookingId) {
    return fetch(`${BASE_URL}/bookings/${bookingId}/cancel`, {
      method: 'POST',
      headers: getHeaders()
    }).then(handleResponse);
  },

  // Waitlist Promotion Checkout APIs
  async getWaitlistOffer(waitlistId) {
    return fetch(`${BASE_URL}/waitlist/offers/${waitlistId}`).then(handleResponse);
  },

  async completeWaitlistBooking(waitlistId) {
    return fetch(`${BASE_URL}/waitlist/offers/${waitlistId}/complete`, {
      method: 'POST',
      headers: getHeaders()
    }).then(handleResponse);
  },

  // Mock Email Server Logs
  async getEmails() {
    return fetch(`${BASE_URL}/admin/emails`).then(handleResponse);
  },

  async clearEmails() {
    return fetch(`${BASE_URL}/admin/emails`, {
      method: 'DELETE'
    }).then(handleResponse);
  }
};
