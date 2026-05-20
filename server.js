import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import handler from './api/chat.js';

dotenv.config();

const app = express();
app.use(express.json());

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Serve static files from public directory
app.use(express.static(path.join(__dirname, 'public')));

// =============================================
// AUTH UTILITIES (stateless JWT-like tokens)
// =============================================
const SESSION_SECRET = process.env.SESSION_SECRET || 'clearsmile-default-secret';

function generateToken(username) {
  const payload = JSON.stringify({ username, exp: Date.now() + 24 * 60 * 60 * 1000 });
  const signature = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
  return Buffer.from(payload).toString('base64') + '.' + signature;
}

function verifyToken(token) {
  try {
    const [payloadB64, signature] = token.split('.');
    const payload = Buffer.from(payloadB64, 'base64').toString();
    const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
    if (signature !== expectedSig) return null;
    const data = JSON.parse(payload);
    if (data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const token = authHeader.split(' ')[1];
  const decoded = verifyToken(token);
  if (!decoded) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
  req.user = decoded;
  next();
}

// =============================================
// AUTH ROUTES
// =============================================
app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body;
  const validUser = process.env.ADMIN_USER || 'admin';
  const validPass = process.env.ADMIN_PASS || 'admin';

  if (username === validUser && password === validPass) {
    const token = generateToken(username);
    res.json({ success: true, token });
  } else {
    res.status(401).json({ error: 'Invalid username or password' });
  }
});

app.get('/api/admin/verify', requireAuth, (req, res) => {
  res.json({ success: true, user: req.user.username });
});

// =============================================
// CHAT ROUTE (public)
// =============================================
app.post('/api/chat', (req, res) => {
  handler(req, res);
});

// =============================================
// IMPORTS
// =============================================
import {
  isSlotAvailable,
  getAvailableSlotsForDate,
  createBooking,
  updateBookingToPaid,
  getAllBookings,
  updateAdminBooking,
  deleteAdminBooking,
  getFullScheduleForDate
} from './api/supabase.js';
import { generatePaymentLink } from './api/services.js';
import { sendConfirmationEmail } from './api/email.js';

// =============================================
// WEBHOOK ROUTES (public)
// =============================================

// WORKFLOW 1: Check Availability
app.post('/webhook/check-availability', async (req, res) => {
  try {
    const { date, time } = req.body;
    if (!date || !time) return res.status(400).json({ error: "Missing date or time" });

    const isAvailable = await isSlotAvailable(date, time);

    if (isAvailable) {
      return res.json({
        available: true,
        message: "Slot is available"
      });
    } else {
      const alternatives = await getAvailableSlotsForDate(date);
      return res.json({
        available: false,
        message: "Slot is booked",
        alternatives: alternatives.map(s => s.time)
      });
    }
  } catch (error) {
    console.error("Check availability error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// WORKFLOW 2: Confirm Booking (Immediate)
app.post('/webhook/create-booking', async (req, res) => {
  try {
    const { name, phone, email, date, time, reason } = req.body;

    // 1. Double check slot status
    const isAvailable = await isSlotAvailable(date, time);
    if (!isAvailable) {
      return res.status(400).json({ error: "Slot is no longer available" });
    }

    // 2. Generate booking_id
    const random4 = Math.floor(1000 + Math.random() * 9000);
    const dateFormatted = date.replace(/-/g, '');
    const booking_id = `CLN-${dateFormatted}-${random4}`;

    // 3. Add new row to Bookings
    await createBooking({
      booking_id,
      name,
      phone,
      email: email || '',
      date,
      time,
      reason: reason || '',
      status: "confirmed",
      payment_status: "paid",
      created_at: new Date().toISOString()
    });

    // 5. Send Confirmation Email
    let emailSent = false;
    if (email) {
      emailSent = await sendConfirmationEmail(email, name, booking_id, date, time, reason || 'Dental Service');
    }

    res.json({
      success: true,
      booking_id,
      email_sent: emailSent,
      message: "Booking confirmed successfully!"
    });
  } catch (error) {
    console.error("Create booking error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// WORKFLOW 3: Payment Confirmation + Gmail
app.post('/webhook/payment-confirm', async (req, res) => {
  try {
    let obj = null;
    if (req.body && req.body.obj) {
      obj = req.body.obj;
    } else if (req.body && req.body.success !== undefined) {
      obj = req.body;
    }

    if (obj && obj.success === true) {
      let orderId = obj.order ? obj.order.merchant_order_id : obj.order_id;
      if (!orderId) {
        return res.status(400).json({ error: "Missing order_id" });
      }

      const booking_id = orderId.split('-').slice(0, 3).join('-');
      const bookingData = await updateBookingToPaid(booking_id);

      if (bookingData && bookingData.email) {
        const emailSent = await sendConfirmationEmail(
          bookingData.email, bookingData.name, bookingData.booking_id,
          bookingData.date, bookingData.time, bookingData.reason
        );
        return res.json({ confirmed: true, booking_id: bookingData.booking_id, email_sent: emailSent });
      }

      return res.json({ confirmed: true, booking_id, email_sent: false });
    }

    res.status(200).send('OK');
  } catch (error) {
    console.error("Payment confirm error:", error);
    res.status(500).send('Error');
  }
});

// =============================================
// ADMIN ROUTES (all protected)
// =============================================

// --- Bookings ---
app.get('/api/admin/bookings', requireAuth, async (req, res) => {
  try {
    const bookings = await getAllBookings();
    res.json({ success: true, bookings });
  } catch (error) {
    console.error("Admin get bookings error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

app.put('/api/admin/bookings/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const updateData = req.body;
    const result = await updateAdminBooking(id, updateData);

    if (result && result.error) {
      return res.status(400).json({ error: result.error });
    }
    if (result) {
      res.json({ success: true, booking: result });
    } else {
      res.status(400).json({ error: "Failed to update booking" });
    }
  } catch (error) {
    console.error("Admin update booking error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

app.delete('/api/admin/bookings/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const deleted = await deleteAdminBooking(id);
    if (deleted) {
      res.json({ success: true });
    } else {
      res.status(400).json({ error: "Failed to delete booking" });
    }
  } catch (error) {
    console.error("Admin delete booking error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// --- Schedule ---
app.get('/api/admin/schedule', requireAuth, async (req, res) => {
  try {
    const dateFilter = req.query.date || new Date().toISOString().split('T')[0];
    const schedule = await getFullScheduleForDate(dateFilter);
    res.json({ success: true, schedule });
  } catch (error) {
    console.error("Admin get schedule error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// Health check (Railway / uptime monitors)
app.get('/health', (req, res) => {
  res.status(200).json({ ok: true });
});

// =============================================
// FALLBACK (SPA — patient chat; admin is /admin.html)
// =============================================
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0';

// Standalone server: local dev, Railway, Render, etc.
// Vercel imports this module without calling listen()
if (!process.env.VERCEL) {
  app.listen(PORT, HOST, () => {
    console.log(`🦷 Dental Receptionist listening on http://${HOST}:${PORT}`);
  });
}

export default app;
