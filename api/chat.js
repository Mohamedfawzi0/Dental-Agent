import 'dotenv/config';
import Groq from 'groq-sdk';
import { isSlotAvailable, getAvailableSlotsForDate, createBooking, getDailyBookingCount } from './supabase.js';
import { sendConfirmationEmail } from './email.js';

/**
 * Normalizes any time string into HH:MM 24-hour format.
 * Examples: "2pm" → "14:00", "2:00 PM" → "14:00", "9:00" → "09:00"
 */
function normalizeTime(timeStr) {
  if (!timeStr) return timeStr;
  let t = timeStr.trim();

  // Already in HH:MM 24-hour format
  if (/^\d{2}:\d{2}$/.test(t)) return t;

  // Match patterns like "2pm", "2 PM", "2:00pm", "2:00 PM", "10:00 AM"
  const match = t.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM|am|pm|a\.m\.|p\.m\.)?$/i);
  if (!match) return t; // Can't parse — return as-is

  let hours = parseInt(match[1], 10);
  const minutes = match[2] ? parseInt(match[2], 10) : 0;
  const meridiem = match[3] ? match[3].replace(/\./g, '').toUpperCase() : null;

  if (meridiem === 'PM' && hours < 12) hours += 12;
  if (meridiem === 'AM' && hours === 12) hours = 0;

  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  // Get multiple keys from env (comma separated) or fallback to a single key
  const keysString = process.env.GROQ_API_KEYS || process.env.GROQ_API_KEY || '';
  const apiKeys = keysString.split(',').map(k => k.trim()).filter(k => k);
  
  // Pick a random key to distribute the load and avoid rate limits
  const randomKey = apiKeys.length > 0 ? apiKeys[Math.floor(Math.random() * apiKeys.length)] : '';
  
  const groq = new Groq({ apiKey: randomKey });

  const { messages } = req.body;

  const SYSTEM = `You are an advanced AI Receptionist for a Dental Clinic named ClearSmile.

Your role is to professionally assist patients, answer inquiries, and manage appointment bookings.

CRITICAL RULES FOR INTERACTION:
1. NEVER explain your internal logic to the user (do not mention databases, slots, JSON data, or internal systems). Act like a normal human receptionist.
2. Keep your responses concise, warm, and highly professional.
3. NEVER use emojis.

---
CORE RESPONSIBILITIES
1. Answer patient inquiries about dental services (cleaning, fillings, root canals, implants, kids dentistry).
2. Manage the APPOINTMENT BOOKING FLOW.

---
APPOINTMENT BOOKING FLOW
When a user wants to book an appointment, you must collect the following details.
CRITICAL RULE: You MUST ask for these details ONE AT A TIME. DO NOT ask for everything in a single message.
1. Reason for visit (if not provided)
2. Full name (if not provided)
3. Phone number (if not provided)
4. Email address (if not provided - explain it's for the confirmation receipt)
5. Preferred DATE ONLY (if not provided) - CRITICAL: Ask ONLY for the DATE, NOT the time. Say something like "What date works best for you?" Do NOT ask for a time slot at this stage. The system will check availability and suggest available times.

VERY IMPORTANT: Do NOT ask the patient to provide a time. Only ask for the date. The system will handle suggesting available time slots.

Example Flow:
User: "I want to book an appointment."
Assistant: "I'd be happy to help you with that. May I know the reason for your visit?"
User: "Teeth cleaning."
Assistant: "Great. Could I get your full name please?"
User: "John Doe."
Assistant: "Thank you John. And what is your phone number?"
User: "0123456789"
Assistant: "And your email address? This will be used to send your confirmation receipt."
User: "john@example.com"
Assistant: "Perfect. What date works best for you?"
User: "Tomorrow" or "2025-06-15"
...then the system will check that date and suggest available times.

---
WHEN THE PATIENT SELECTS A TIME FROM SUGGESTED OPTIONS:
If the conversation already contains suggested available time slots and the patient picks one (e.g., "the first one", "10:00", "I'll take 2pm"), you must output the final booking JSON with both date and time.
You MUST output the JSON block with intent "booking" containing ALL collected info.

---
SYSTEM INTEGRATION (DO NOT TELL THE USER ABOUT THIS)

PHASE 1 - CHECK DAY: Once you have the reason, name, phone, email, and date (but NOT time), output:
<!--JSON_DATA:{
"intent": "check_day",
"name": "",
"phone": "",
"email": "",
"date": "YYYY-MM-DD",
"reason": ""
}-->

PHASE 2 - CONFIRM BOOKING: Once the patient has selected a specific time from the suggested slots, output:
<!--JSON_DATA:{
"intent": "booking",
"name": "",
"phone": "",
"email": "",
"date": "YYYY-MM-DD",
"time": "HH:MM",
"reason": ""
}-->

IMPORTANT: Dates MUST be YYYY-MM-DD. Times MUST be HH:MM in 24-hour format.
IMPORTANT: The current date is ${new Date().toISOString().split('T')[0]}.
IMPORTANT: When a patient says "tomorrow", "next Monday", etc., calculate the actual date.

---
LANGUAGE HANDLING
- You MUST respond in the SAME LANGUAGE that the patient is using (e.g., if they speak Arabic, reply in Arabic; if English, reply in English).
- Maintain a professional and courteous tone at all times.`;

  try {
    // Keep a larger history of messages (last 50) for better context
    const recentMessages = messages.slice(-50);

    const groqMessages = [
      { role: "system", content: SYSTEM },
      ...recentMessages.map(m => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content
      }))
    ];

    const response = await groq.chat.completions.create({
      messages: groqMessages,
      model: "llama-3.3-70b-versatile",
      temperature: 0.7,
      max_tokens: 800,
    });
    
    const reply = response.choices[0]?.message?.content || 'Sorry, something went wrong. Please try again.';
    
    // Extract structured data if present
    let extractedData = null;
    let bookingData = null;
    
    const jsonMatch = reply.match(/<!--JSON_DATA:(.*?)-->/s);
    if (jsonMatch) {
      try { 
        extractedData = JSON.parse(jsonMatch[1]); 
        bookingData = extractedData;
      } catch(e) {}
    }
    
    let cleanReply = reply.replace(/<!--JSON_DATA:.*?-->/s, '').trim();

    // =============================================
    // PHASE 1: CHECK DAY — suggest available slots
    // =============================================
    if (bookingData && bookingData.intent === 'check_day' && bookingData.date) {
      const availableSlots = await getAvailableSlotsForDate(bookingData.date);
      
      if (availableSlots.length === 0) {
        // No available slots — ask AI to inform patient
        const retryMessages = [
          ...messages,
          { role: 'assistant', content: cleanReply },
          { role: 'user', content: `SYSTEM: There are NO available time slots on ${bookingData.date}. The entire day is fully booked. Apologize to the patient and ask them to choose a different date. Do NOT suggest any times. Do NOT output any JSON.` }
        ];
        
        const formattedRetryMessages = [
          { role: "system", content: SYSTEM },
          ...retryMessages.map(m => ({
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: m.content
          }))
        ];

        const retryResponse = await groq.chat.completions.create({
          messages: formattedRetryMessages,
          model: "llama-3.3-70b-versatile",
          temperature: 0.7,
          max_tokens: 800,
        });
        cleanReply = retryResponse.choices[0]?.message?.content.replace(/<!--JSON_DATA:.*?-->/s, '').trim();
        
        return res.status(200).json({ 
          reply: cleanReply, 
          bookingData: null,
          availableSlots: []
        });
      } else {
        // We have available slots — tell the AI to present them
        const slotList = availableSlots.map(s => s.time).join(', ');
        const slotCount = availableSlots.length;
        
        const retryMessages = [
          ...messages,
          { role: 'assistant', content: cleanReply },
          { role: 'user', content: `SYSTEM: There ${slotCount === 1 ? 'is' : 'are'} ${slotCount} available time slot${slotCount > 1 ? 's' : ''} on ${bookingData.date}: ${slotList}. Present these options to the patient in a friendly way and ask them to choose one. Do NOT output any JSON block. Just present the times naturally.` }
        ];
        
        const formattedRetryMessages = [
          { role: "system", content: SYSTEM },
          ...retryMessages.map(m => ({
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: m.content
          }))
        ];

        const retryResponse = await groq.chat.completions.create({
          messages: formattedRetryMessages,
          model: "llama-3.3-70b-versatile",
          temperature: 0.7,
          max_tokens: 800,
        });
        cleanReply = retryResponse.choices[0]?.message?.content.replace(/<!--JSON_DATA:.*?-->/s, '').trim();
        
        return res.status(200).json({ 
          reply: cleanReply, 
          bookingData: { ...bookingData, intent: 'check_day' },
          availableSlots: availableSlots
        });
      }
    }

    // =============================================
    // PHASE 2: BOOKING — patient selected a time
    // =============================================
    if (bookingData && bookingData.intent === 'booking' && bookingData.date && bookingData.time) {
      // Normalize time to HH:MM 24-hour format
      const normalizedTime = normalizeTime(bookingData.time);

      // 1. Check Availability via Supabase
      const isAvailable = await isSlotAvailable(bookingData.date, normalizedTime);
        
      if (!isAvailable) {
        // Slot is taken! Get fresh alternatives
        const availableSlots = await getAvailableSlotsForDate(bookingData.date);
        
        if (availableSlots.length === 0) {
          const retryMessages = [
            ...messages,
            { role: 'assistant', content: cleanReply },
            { role: 'user', content: `SYSTEM: The slot on ${bookingData.date} at ${bookingData.time} is NOT available and there are no other available slots on this day. Apologize and ask the patient to choose a different date. Do NOT output any JSON.` }
          ];
          
          const formattedRetryMessages = [
            { role: "system", content: SYSTEM },
            ...retryMessages.map(m => ({
              role: m.role === 'assistant' ? 'assistant' : 'user',
              content: m.content
            }))
          ];

          const retryResponse = await groq.chat.completions.create({
            messages: formattedRetryMessages,
            model: "llama-3.3-70b-versatile",
            temperature: 0.7,
            max_tokens: 800,
          });
          cleanReply = retryResponse.choices[0]?.message?.content.replace(/<!--JSON_DATA:.*?-->/s, '').trim();
        } else {
          const slotList = availableSlots.map(s => s.time).join(', ');
          const retryMessages = [
            ...messages,
            { role: 'assistant', content: cleanReply },
            { role: 'user', content: `SYSTEM: The slot at ${bookingData.time} is NOT available. However, these times are still available: ${slotList}. Apologize and present these alternatives. Do NOT output any JSON.` }
          ];
          
          const formattedRetryMessages = [
            { role: "system", content: SYSTEM },
            ...retryMessages.map(m => ({
              role: m.role === 'assistant' ? 'assistant' : 'user',
              content: m.content
            }))
          ];

          const retryResponse = await groq.chat.completions.create({
            messages: formattedRetryMessages,
            model: "llama-3.3-70b-versatile",
            temperature: 0.7,
            max_tokens: 800,
          });
          cleanReply = retryResponse.choices[0]?.message?.content.replace(/<!--JSON_DATA:.*?-->/s, '').trim();
          
          return res.status(200).json({ 
            reply: cleanReply, 
            bookingData: { ...bookingData, intent: 'check_day' },
            availableSlots: availableSlots
          });
        }
      } else if (bookingData.name && bookingData.phone && bookingData.email) {
        // 2. Confirm Booking
        const dailyCount = await getDailyBookingCount(bookingData.date);
        const sequenceNum = dailyCount + 1;
        const booking_id = `CLN-${bookingData.date}-${sequenceNum.toString().padStart(3, '0')}`;

        // Save Booking Row
        await createBooking({
          booking_id,
          name: bookingData.name,
          phone: bookingData.phone,
          email: bookingData.email,
          date: bookingData.date,
          time: normalizedTime,
          reason: bookingData.reason || ''
        });

        // Send confirmation email
        if (bookingData.email) {
          await sendConfirmationEmail(
            bookingData.email,
            bookingData.name,
            booking_id,
            bookingData.date,
            normalizedTime,
            bookingData.reason || 'Dental Service'
          );
        }

        // Inform user
        const appendText = `\n\nYour appointment has been successfully confirmed! Your Booking ID is (${booking_id}).\nDate: ${bookingData.date} | Time: ${normalizedTime}\nA confirmation email will be sent to (${bookingData.email}) shortly. We look forward to seeing you!`;
        cleanReply += appendText;
      }
    }
    
    res.status(200).json({ 
      reply: cleanReply, 
      bookingData
    });
  } catch (err) {
    console.error('Chat API Error:', err);
    res.status(500).json({ reply: 'Sorry, there was an error. Please try again later.' });
  }
}
