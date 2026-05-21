import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.warn("Supabase credentials not found. Ensure SUPABASE_URL and SUPABASE_ANON_KEY are set in .env");
}

export const supabase = createClient(supabaseUrl || 'https://mock.supabase.co', supabaseKey || 'mock-key');

const CLINIC_SCHEDULE = {
  
  
  days: {
    0: null,                                        
    1: { start: '09:00', end: '17:00', break_start: '13:00', break_end: '14:00' }, 
    2: { start: '09:00', end: '17:00', break_start: '13:00', break_end: '14:00' }, 
    3: { start: '09:00', end: '17:00', break_start: '13:00', break_end: '14:00' }, 
    4: { start: '09:00', end: '17:00', break_start: '13:00', break_end: '14:00' }, 
    5: { start: '09:00', end: '17:00', break_start: '13:00', break_end: '14:00' }, 
    6: { start: '10:00', end: '14:00', break_start: null, break_end: null },       
  },
  appointment_duration_minutes: 60, 
};

function generateTimeSlotsForDate(dateStr) {
  const date = new Date(dateStr + 'T00:00:00');
  const dayOfWeek = date.getDay();
  const daySchedule = CLINIC_SCHEDULE.days[dayOfWeek];

  
  if (!daySchedule) return [];

  const slots = [];
  const [startH, startM] = daySchedule.start.split(':').map(Number);
  const [endH, endM] = daySchedule.end.split(':').map(Number);
  const duration = CLINIC_SCHEDULE.appointment_duration_minutes;

  let current = startH * 60 + startM; 
  const endMinutes = endH * 60 + endM;

  
  let breakStart = null;
  let breakEnd = null;
  if (daySchedule.break_start && daySchedule.break_end) {
    const [bsH, bsM] = daySchedule.break_start.split(':').map(Number);
    const [beH, beM] = daySchedule.break_end.split(':').map(Number);
    breakStart = bsH * 60 + bsM;
    breakEnd = beH * 60 + beM;
  }

  while (current + duration <= endMinutes) {
    
    if (breakStart !== null && current >= breakStart && current < breakEnd) {
      current += duration;
      continue;
    }

    const hours = Math.floor(current / 60).toString().padStart(2, '0');
    const mins = (current % 60).toString().padStart(2, '0');
    slots.push(`${hours}:${mins}`);
    current += duration;
  }

  return slots;
}

async function getBookedTimesForDate(date) {
  const { data, error } = await supabase
    .from('bookings')
    .select('time')
    .eq('date', date)
    .in('status', ['confirmed', 'pending']);

  if (error) {
    console.error('Error fetching booked times:', error);
    return [];
  }
  return (data || []).map(b => b.time);
}

export async function getAvailableSlotsForDate(date, limit = 3) {
  
  const today = new Date().toISOString().split('T')[0];
  await supabase.from('bookings').delete().lt('date', today);

  const allSlots = generateTimeSlotsForDate(date);
  if (allSlots.length === 0) return []; 

  const bookedTimes = await getBookedTimesForDate(date);
  const available = allSlots
    .filter(time => !bookedTimes.includes(time))
    .slice(0, limit)
    .map(time => ({ time }));

  return available;
}

export async function isSlotAvailable(date, time) {
  
  const allSlots = generateTimeSlotsForDate(date);
  if (!allSlots.includes(time)) return false;

  
  const { data, error } = await supabase
    .from('bookings')
    .select('id')
    .eq('date', date)
    .eq('time', time)
    .in('status', ['confirmed', 'pending']);

  if (error) {
    console.error('Error checking slot availability:', error);
    return false;
  }

  return !data || data.length === 0;
}

export async function getAllAvailableSlotsForDate(date) {
  return getAvailableSlotsForDate(date, 100);
}

export async function getFullScheduleForDate(date) {
  const allSlots = generateTimeSlotsForDate(date);
  if (allSlots.length === 0) return { closed: true, slots: [] };

  const bookedTimes = await getBookedTimesForDate(date);

  const slots = allSlots.map(time => ({
    time,
    is_booked: bookedTimes.includes(time)
  }));

  return { closed: false, slots };
}

export function getClinicSchedule() {
  return CLINIC_SCHEDULE;
}

export async function getBookingById(id) {
  const { data, error } = await supabase
    .from('bookings')
    .select('*')
    .eq('id', id)
    .single();

  if (error) return null;
  return data;
}

export async function createBooking(bookingData) {
  const { data, error } = await supabase
    .from('bookings')
    .insert([{
      booking_ref: bookingData.booking_id,
      patient_name: bookingData.name,
      phone: bookingData.phone,
      email: bookingData.email,
      reason: bookingData.reason,
      date: bookingData.date,
      time: bookingData.time,
      status: bookingData.status || 'confirmed',
      payment_status: bookingData.payment_status || 'paid',
      created_at: bookingData.created_at || new Date().toISOString()
    }]);

  if (error) {
    console.error("Error creating booking:", error);
    return null;
  }
  return data;
}

export async function updateBookingToPaid(booking_id) {
  const { data, error } = await supabase
    .from('bookings')
    .update({ status: 'confirmed', payment_status: 'paid' })
    .eq('booking_ref', booking_id)
    .select();

  if (error) return null;
  return data && data.length > 0 ? data[0] : null;
}

export async function getDailyBookingCount(date) {
  const { count, error } = await supabase
    .from('bookings')
    .select('*', { count: 'exact', head: true })
    .eq('date', date);

  if (error) return 0;
  return count || 0;
}

export async function getAllBookings() {
  
  const today = new Date().toISOString().split('T')[0];
  await supabase.from('bookings').delete().lt('date', today);

  const { data, error } = await supabase
    .from('bookings')
    .select('*')
    .order('date', { ascending: false })
    .order('time', { ascending: true });

  if (error) {
    console.error("Error fetching bookings:", error);
    return [];
  }
  return data;
}

export async function updateAdminBooking(id, updateData) {
  
  const currentBooking = await getBookingById(id);
  if (!currentBooking) return { error: 'Booking not found' };

  const dateChanged = updateData.date && updateData.date !== currentBooking.date;
  const timeChanged = updateData.time && updateData.time !== currentBooking.time;

  
  if (dateChanged || timeChanged) {
    const newDate = updateData.date || currentBooking.date;
    const newTime = updateData.time || currentBooking.time;

    const available = await isSlotAvailable(newDate, newTime);
    if (!available) {
      return { error: 'The selected time slot is already booked or outside clinic hours.' };
    }
  }

  const { data, error } = await supabase
    .from('bookings')
    .update(updateData)
    .eq('id', id)
    .select();

  if (error) {
    console.error("Error updating booking:", error);
    return { error: error.message };
  }
  return data && data.length > 0 ? data[0] : null;
}

export async function deleteAdminBooking(id) {
  const { error } = await supabase.from('bookings').delete().eq('id', id);
  if (error) {
    console.error("Error deleting booking:", error);
    return false;
  }
  return true;
}
