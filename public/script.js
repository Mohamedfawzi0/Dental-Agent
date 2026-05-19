// ============================================
// ClearSmile Dental Clinic - AI Receptionist
// Next-Gen UI Application Logic
// ============================================

const DOM = {
  chatMessages: document.getElementById('chat-messages'),
  chatArea: document.getElementById('chat-area'),
  messageInput: document.getElementById('message-input'),
  sendBtn: document.getElementById('send-btn'),
  sidebar: document.getElementById('sidebar'),
  menuToggle: document.getElementById('menu-toggle'),
  bookingModal: document.getElementById('booking-modal'),
  bookingDetails: document.getElementById('booking-details'),
  modalCloseBtn: document.getElementById('modal-close-btn'),
  downloadTicketBtn: document.getElementById('btn-download-ticket'),
  clearChatBtn: document.getElementById('btn-clear-chat'),
  themeToggle: document.getElementById('theme-toggle'),
  topBarAvatar: document.getElementById('top-bar-avatar')
};

// State
let conversationHistory = [];
let isLoading = false;
let isDarkMode = localStorage.getItem('theme') === 'dark';

// Audio Sounds
const sendSound = new Audio('data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQQAAAB/f39/f39/fw==');
const receiveSound = new Audio('data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQQAAAB/f39/f39/fw=='); // placeholders to avoid errors, browser will just play silent pop if real audio not provided, we will use a small generic beep.
// For a better effect without external files, we can use Web Audio API.

const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
function playBeep(type) {
  if (audioCtx.state === 'suspended') audioCtx.resume();
  const osc = audioCtx.createOscillator();
  const gainNode = audioCtx.createGain();
  
  osc.connect(gainNode);
  gainNode.connect(audioCtx.destination);
  
  if (type === 'send') {
    osc.type = 'sine';
    osc.frequency.setValueAtTime(600, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(800, audioCtx.currentTime + 0.1);
    gainNode.gain.setValueAtTime(0.1, audioCtx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.1);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.1);
  } else {
    osc.type = 'sine';
    osc.frequency.setValueAtTime(800, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(600, audioCtx.currentTime + 0.15);
    gainNode.gain.setValueAtTime(0.15, audioCtx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.15);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.15);
  }
}

// ---- Initialization ----
function init() {
  setupTheme();
  setupEventListeners();
  initLottie();
  clearChat(); // Initialize welcome screen
  DOM.messageInput.focus();
}

function setupTheme() {
  if (isDarkMode) {
    document.documentElement.setAttribute('data-theme', 'dark');
    DOM.themeToggle.querySelector('i').className = 'bx bx-sun';
    DOM.themeToggle.querySelector('span').textContent = 'Light Mode';
  }
  
  DOM.themeToggle.addEventListener('click', () => {
    isDarkMode = !isDarkMode;
    if (isDarkMode) {
      document.documentElement.setAttribute('data-theme', 'dark');
      localStorage.setItem('theme', 'dark');
      DOM.themeToggle.querySelector('i').className = 'bx bx-sun';
      DOM.themeToggle.querySelector('span').textContent = 'Light Mode';
    } else {
      document.documentElement.setAttribute('data-theme', 'light');
      localStorage.setItem('theme', 'light');
      DOM.themeToggle.querySelector('i').className = 'bx bx-moon';
      DOM.themeToggle.querySelector('span').textContent = 'Dark Mode';
    }
  });
}

function initLottie() {
  // Animations removed in favor of static bot-avatar image
}

function setupEventListeners() {
  DOM.sendBtn.addEventListener('click', handleSend);
  DOM.messageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  });

  DOM.messageInput.addEventListener('input', () => {
    DOM.messageInput.style.height = 'auto';
    DOM.messageInput.style.height = Math.min(DOM.messageInput.scrollHeight, 120) + 'px';
    DOM.sendBtn.disabled = !DOM.messageInput.value.trim();
  });

  document.querySelectorAll('.nav-btn[data-action]').forEach(btn => {
    btn.addEventListener('click', () => handleNavAction(btn));
  });

  DOM.menuToggle.addEventListener('click', () => {
    DOM.sidebar.classList.toggle('open');
  });

  DOM.chatArea.addEventListener('click', () => {
    DOM.sidebar.classList.remove('open');
  });

  DOM.clearChatBtn.addEventListener('click', clearChat);

  DOM.modalCloseBtn.addEventListener('click', () => {
    DOM.bookingModal.classList.remove('active');
  });

  DOM.downloadTicketBtn.addEventListener('click', downloadTicket);
}

// ---- Navigation Actions ----
function handleNavAction(btn) {
  const action = btn.dataset.action;
  
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  DOM.sidebar.classList.remove('open');

  if (action === 'new-chat') {
    clearChat();
  } else if (action === 'book') {
    sendMessage('I would like to book an appointment.');
  }
}

// ---- Chat Functions ----
function handleSend() {
  const text = DOM.messageInput.value.trim();
  if (!text || isLoading) return;
  sendMessage(text);
}

function sendMessage(text) {
  const welcomeScreen = document.getElementById('welcome-screen');
  if (welcomeScreen) {
    welcomeScreen.style.display = 'none';
  }

  appendMessage('user', text);
  conversationHistory.push({ role: 'user', content: text });
  
  playBeep('send');

  DOM.messageInput.value = '';
  DOM.messageInput.style.height = 'auto';
  DOM.sendBtn.disabled = true;

  showTyping();
  fetchReply();
}

function appendMessage(role, content) {
  const row = document.createElement('div');
  row.className = `message-row ${role}`;

  const avatar = document.createElement('div');
  avatar.className = 'message-avatar';
  avatar.innerHTML = role === 'assistant'
    ? "<img src='bot-avatar.png' alt='Bot' style='width:100%;height:100%;border-radius:50%;object-fit:cover;'>"
    : "<i class='bx bx-user'></i>";

  const bubble = document.createElement('div');
  bubble.className = 'message-bubble';
  bubble.innerHTML = formatContent(content);

  const time = document.createElement('span');
  time.className = 'message-time';
  time.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  bubble.appendChild(time);

  row.appendChild(avatar);
  row.appendChild(bubble);
  DOM.chatMessages.appendChild(row);
  scrollToBottom();
}

function formatContent(text) {
  text = text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/\*(.*?)\*/g, '<em>$1</em>');
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  text = text.replace(urlRegex, '<a href="$1" target="_blank" style="color: var(--primary); text-decoration: underline;">$1</a>');
  text = text.replace(/\n/g, '<br>');
  return text;
}

function showTyping() {
  isLoading = true;
  const indicator = document.createElement('div');
  indicator.className = 'typing-indicator message-row assistant';
  indicator.id = 'typing-indicator';
  indicator.innerHTML = `
    <div class="message-avatar">
      <img src="bot-avatar.png" alt="Bot" style="width:100%;height:100%;border-radius:50%;object-fit:cover;">
    </div>
    <div class="typing-dots">
      <div class="typing-dot"></div>
      <div class="typing-dot"></div>
      <div class="typing-dot"></div>
    </div>
  `;
  DOM.chatMessages.appendChild(indicator);
  scrollToBottom();
}

function removeTyping() {
  const indicator = document.getElementById('typing-indicator');
  if (indicator) indicator.remove();
  isLoading = false;
}

async function fetchReply() {
  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: conversationHistory })
    });
    const data = await res.json();
    removeTyping();
    playBeep('receive');

    const reply = data.reply || 'Sorry, I couldn\'t process your request.';
    appendMessage('assistant', reply);
    conversationHistory.push({ role: 'assistant', content: reply });

    // Check if AI is asking for a reason/service, inject interactive cards
    if (reply.toLowerCase().includes('reason') || reply.toLowerCase().includes('service')) {
      injectServiceCards();
    }

    // Inject time slot picker if available slots were returned
    if (data.availableSlots && data.availableSlots.length > 0) {
      injectTimeSlotCards(data.availableSlots);
    }

    if (data.bookingData && data.bookingData.date && data.reply.includes("successfully confirmed")) {
      showBoardingPass(data.bookingData, data.reply);
    }
  } catch (err) {
    removeTyping();
    appendMessage('assistant', 'I am having trouble connecting right now. Please try again later.');
  }
}

// --- Interactive Widgets ---
function injectServiceCards() {
  const container = document.createElement('div');
  container.className = 'service-cards-container';
  container.style.animation = 'slideUpFade 0.5s forwards';
  
  const services = [
    { icon: 'bx-droplet', name: 'Teeth Cleaning' },
    { icon: 'bx-sun', name: 'Whitening' },
    { icon: 'bx-shield-plus', name: 'Implants' },
    { icon: 'bx-pulse', name: 'Root Canal' }
  ];

  services.forEach(s => {
    const card = document.createElement('div');
    card.className = 'service-card';
    card.innerHTML = `<i class='bx ${s.icon} service-icon'></i><div class="service-name">${s.name}</div>`;
    card.onclick = () => sendMessage(`I would like to book for ${s.name}`);
    container.appendChild(card);
  });

  DOM.chatMessages.appendChild(container);
  scrollToBottom();
}

// --- Time Slot Picker Widget ---
function injectTimeSlotCards(slots) {
  const container = document.createElement('div');
  container.className = 'time-slots-container';
  container.style.animation = 'slideUpFade 0.5s forwards';

  const label = document.createElement('div');
  label.className = 'time-slots-label';
  label.innerHTML = `<i class='bx bx-time-five'></i> Pick a time slot`;
  container.appendChild(label);

  const grid = document.createElement('div');
  grid.className = 'time-slots-grid';

  slots.forEach((slot, index) => {
    const card = document.createElement('button');
    card.className = 'time-slot-card';
    card.style.animationDelay = `${index * 0.1}s`;
    
    // Format time for display (e.g., "14:00" -> "2:00 PM")
    const displayTime = formatTime24to12(slot.time);
    
    card.innerHTML = `
      <i class='bx bx-calendar-check time-slot-icon'></i>
      <span class="time-slot-time">${displayTime}</span>
      <span class="time-slot-raw">${slot.time}</span>
    `;
    
    card.onclick = () => {
      // Disable all slot cards after selection
      container.querySelectorAll('.time-slot-card').forEach(c => {
        c.disabled = true;
        c.classList.add('disabled');
      });
      card.classList.add('selected');
      sendMessage(`I'd like the ${displayTime} slot`);
    };
    
    grid.appendChild(card);
  });

  container.appendChild(grid);
  DOM.chatMessages.appendChild(container);
  scrollToBottom();
}

function formatTime24to12(time24) {
  const [hours, minutes] = time24.split(':').map(Number);
  const period = hours >= 12 ? 'PM' : 'AM';
  const hours12 = hours % 12 || 12;
  return `${hours12}:${minutes.toString().padStart(2, '0')} ${period}`;
}

// --- Boarding Pass & Confetti ---
function showBoardingPass(bookingData, replyText) {
  // Fire confetti
  confetti({
    particleCount: 150,
    spread: 70,
    origin: { y: 0.6 },
    colors: ['#0284c7', '#38bdf8', '#10b981', '#f59e0b']
  });

  // Extract ID from reply text if possible
  const idMatch = replyText.match(/CLN-\d+-\d+/);
  const bookingId = idMatch ? idMatch[0] : 'CLN-PENDING';

  DOM.bookingDetails.innerHTML = `
    <div class="ticket-row">
      <span class="ticket-label">Patient</span>
      <span class="ticket-value">${bookingData.name || 'Patient'}</span>
    </div>
    <div style="display:flex; justify-content:space-between; margin-top:16px;">
      <div class="ticket-row">
        <span class="ticket-label">Date</span>
        <span class="ticket-value">${bookingData.date}</span>
      </div>
      <div class="ticket-row" style="text-align:right;">
        <span class="ticket-label">Time</span>
        <span class="ticket-value">${bookingData.time}</span>
      </div>
    </div>
    <div class="ticket-row" style="margin-top:16px;">
      <span class="ticket-label">Service</span>
      <span class="ticket-value">${bookingData.reason || 'Dental Care'}</span>
    </div>
    <div class="ticket-row" style="margin-top:16px;">
      <span class="ticket-label">Booking ID</span>
      <span class="ticket-value" style="color: var(--primary); font-family: monospace;">${bookingId}</span>
    </div>
  `;

  DOM.bookingModal.classList.add('active');
}

function downloadTicket() {
  const ticketElement = document.querySelector('.ticket-content');
  const actions = document.querySelector('.ticket-actions');
  const originalDisplay = actions.style.display;
  
  // Hide buttons so they don't show up in the image
  actions.style.display = 'none';

  // Use html2canvas to take a snapshot of the ticket
  html2canvas(ticketElement, {
    backgroundColor: null, // Transparent to keep the ticket's rounded corners and styling
    scale: 2 // Higher resolution
  }).then(canvas => {
    actions.style.display = originalDisplay; // Restore buttons

    const link = document.createElement('a');
    link.download = `ClearSmile-Ticket-${new Date().getTime()}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  }).catch(err => {
    console.error('Failed to download ticket:', err);
    actions.style.display = originalDisplay;
  });
}

// ---- Utilities ----
function scrollToBottom() {
  DOM.chatArea.scrollTo({ top: DOM.chatArea.scrollHeight, behavior: 'smooth' });
}

function clearChat() {
  conversationHistory = [];
  DOM.chatMessages.innerHTML = '';

  const welcome = document.createElement('div');
  welcome.className = 'welcome-screen';
  welcome.id = 'welcome-screen';
  welcome.innerHTML = `
    <div class="welcome-avatar-container">
      <img src="bot-avatar.png" alt="ClearSmile AI" style="width:120px;height:120px;border-radius:50%;object-fit:cover;box-shadow: 0 10px 25px rgba(0,0,0,0.1);">
    </div>
    <h1 class="welcome-title">Welcome to <span>ClearSmile</span></h1>
    <p class="welcome-subtitle">I'm your AI assistant. I can help you book appointments, answer your questions, or guide you to the right treatment.</p>
    
    <div class="service-cards-container" style="max-width: 600px; margin: 0 auto;">
      <div class="service-card" onclick="document.getElementById('message-input').value='I want to book an appointment'; document.getElementById('send-btn').disabled=false; document.getElementById('send-btn').click();">
        <i class='bx bx-calendar-check service-icon'></i>
        <div class="service-name">Book Appointment</div>
      </div>
      <div class="service-card" onclick="document.getElementById('message-input').value='What are your prices?'; document.getElementById('send-btn').disabled=false; document.getElementById('send-btn').click();">
        <i class='bx bx-purchase-tag service-icon'></i>
        <div class="service-name">View Pricing</div>
      </div>
    </div>
  `;
  DOM.chatMessages.appendChild(welcome);

  // Lottie init removed

  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  document.getElementById('btn-new-chat').classList.add('active');
}

// Boot
document.addEventListener('DOMContentLoaded', init);
