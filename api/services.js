import { google } from 'googleapis';
import axios from 'axios';
import nodemailer from 'nodemailer';
import { v4 as uuidv4 } from 'uuid';

// Google Calendar Setup
let calendar, auth;
if (process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY) {
  auth = new google.auth.GoogleAuth({
    credentials: {
      client_email: process.env.GOOGLE_CLIENT_EMAIL,
      private_key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    },
    scopes: ['https://www.googleapis.com/auth/calendar'],
  });
  calendar = google.calendar('v3');
}

const googleCalendarId = process.env.GOOGLE_CALENDAR_ID || 'primary';

export async function checkAvailability(date, time) {
  if (!calendar) return { isAvailable: true }; // Fallback if no calendar configured

  const startTime = new Date(`${date}T${time}:00+02:00`); // Assuming Egypt Time
  const endTime = new Date(startTime.getTime() + 60 * 60 * 1000);

  try {
    const response = await calendar.events.list({
      auth,
      calendarId: googleCalendarId,
      timeMin: startTime.toISOString(),
      timeMax: endTime.toISOString(),
      singleEvents: true,
      orderBy: 'startTime',
    });

    const events = response.data.items || [];
    if (events.length === 0) {
      return { isAvailable: true };
    }

    // Find next 3 available slots on the same day
    const availableSlots = [];
    let currentCheck = new Date(`${date}T09:00:00+02:00`); // Start checking from 9 AM
    const endOfDay = new Date(`${date}T20:00:00+02:00`); // End of day 8 PM
    
    // Fetch all events for the day to find gaps
    const dayResponse = await calendar.events.list({
      auth,
      calendarId: googleCalendarId,
      timeMin: currentCheck.toISOString(),
      timeMax: endOfDay.toISOString(),
      singleEvents: true,
      orderBy: 'startTime',
    });
    
    const dayEvents = dayResponse.data.items || [];
    const busyTimes = dayEvents.map(e => ({
      start: new Date(e.start.dateTime || e.start.date).getTime(),
      end: new Date(e.end.dateTime || e.end.date).getTime()
    }));

    while (currentCheck < endOfDay && availableSlots.length < 3) {
      const slotStart = currentCheck.getTime();
      const slotEnd = slotStart + 60 * 60 * 1000;
      
      const isOverlap = busyTimes.some(b => slotStart < b.end && slotEnd > b.start);
      if (!isOverlap && slotStart >= Date.now()) {
        const hours = currentCheck.getHours().toString().padStart(2, '0');
        const mins = currentCheck.getMinutes().toString().padStart(2, '0');
        availableSlots.push(`${hours}:${mins}`);
      }
      
      currentCheck = new Date(currentCheck.getTime() + 60 * 60 * 1000);
    }

    return { isAvailable: false, nextSlots: availableSlots };
  } catch (err) {
    console.error('Calendar error:', err);
    return { isAvailable: true };
  }
}

export async function createCalendarEvent(booking) {
  if (!calendar) return { id: 'mock-event-id' };

  const startTime = new Date(`${booking.date}T${booking.time}:00+02:00`);
  const endTime = new Date(startTime.getTime() + 60 * 60 * 1000);

  const eventDetails = {
    summary: `Dental Appointment - ${booking.name}`,
    description: `Phone: ${booking.phone} | Reason: ${booking.reason}`,
    start: {
      dateTime: startTime.toISOString(),
    },
    end: {
      dateTime: endTime.toISOString(),
    },
  };

  try {
    const response = await calendar.events.insert({
      auth,
      calendarId: googleCalendarId,
      resource: eventDetails,
    });
    return response.data;
  } catch (err) {
    console.error('Create event error:', err);
    return { id: null };
  }
}

export async function updateCalendarEventStatus(eventId, statusText) {
  if (!calendar || !eventId || eventId === 'mock-event-id') return;
  try {
    const event = await calendar.events.get({
      auth,
      calendarId: googleCalendarId,
      eventId: eventId,
    });
    
    const updatedEvent = {
      ...event.data,
      summary: `${event.data.summary} [${statusText}]`
    };
    
    await calendar.events.update({
      auth,
      calendarId: googleCalendarId,
      eventId: eventId,
      resource: updatedEvent
    });
  } catch (err) {
    console.error('Update event error:', err);
  }
}

// Paymob Setup
const PAYMOB_API_KEY = process.env.PAYMOB_API_KEY;
const PAYMOB_INTEGRATION_ID = process.env.PAYMOB_INTEGRATION_ID; // Wallet integration ID

export async function generatePaymentLink(bookingId, amountEGP, phone, name, email) {
  if (!PAYMOB_API_KEY) return 'https://mock-payment-link.com';

  try {
    const amountCents = Math.round(amountEGP * 100);
    
    // 1. Auth
    const authRes = await axios.post('https://accept.paymob.com/api/auth/tokens', {
      api_key: PAYMOB_API_KEY
    });
    const token = authRes.data.token;

    // 2. Order
    const orderRes = await axios.post('https://accept.paymob.com/api/ecommerce/orders', {
      auth_token: token,
      delivery_needed: "false",
      amount_cents: amountCents.toString(),
      currency: "EGP",
      merchant_order_id: `${bookingId}-${Date.now()}` // Must be unique
    });
    const orderId = orderRes.data.id;

    // 3. Payment Key
    const paymentKeyRes = await axios.post('https://accept.paymob.com/api/acceptance/payment_keys', {
      auth_token: token,
      amount_cents: amountCents.toString(),
      expiration: 3600,
      order_id: orderId,
      billing_data: {
        apartment: "NA",
        email: email || "patient@example.com",
        floor: "NA",
        first_name: name.split(' ')[0] || "Patient",
        street: "NA",
        building: "NA",
        phone_number: phone,
        shipping_method: "NA",
        postal_code: "NA",
        city: "NA",
        country: "EG",
        last_name: name.split(' ').slice(1).join(' ') || "Name",
        state: "NA"
      },
      currency: "EGP",
      integration_id: PAYMOB_INTEGRATION_ID
    });
    const paymentToken = paymentKeyRes.data.token;

    // 4. Pay (Wallet)
    const payRes = await axios.post('https://accept.paymob.com/api/acceptance/payments/pay', {
      source: {
        identifier: phone, // Vodafone Cash number
        subtype: "WALLET"
      },
      payment_token: paymentToken
    });
    
    return payRes.data.redirect_url; // Send this to user
  } catch (err) {
    console.error('Paymob error:', err.response?.data || err.message);
    return 'https://mock-payment-link.com?error=true';
  }
}

// Email setup
const transporter = process.env.SMTP_USER ? nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS
  }
}) : null;

export async function sendConfirmationEmail(email, name, date, time) {
  if (!transporter || !email) return;
  try {
    await transporter.sendMail({
      from: process.env.SMTP_USER,
      to: email,
      subject: 'Dental Appointment Confirmed ✅',
      html: `
        <h2>Appointment Confirmed!</h2>
        <p>Dear ${name},</p>
        <p>Your payment was successful and your appointment is confirmed for <strong>${date}</strong> at <strong>${time}</strong>.</p>
        <p>Thank you for choosing our clinic!</p>
      `
    });
  } catch (err) {
    console.error('Email error:', err);
  }
}

export function generateBookingId() {
  return `CLN-${Date.now()}`;
}
