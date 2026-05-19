// ============================================
// ClearSmile Admin Dashboard
// Auth + Bookings + Slot Management
// ============================================

document.addEventListener('DOMContentLoaded', () => {
  // ---- DOM References ----
  const loginOverlay = document.getElementById('login-overlay');
  const dashboard = document.getElementById('admin-dashboard');
  const loginForm = document.getElementById('login-form');
  const loginError = document.getElementById('login-error');
  const logoutBtn = document.getElementById('logout-btn');

  const tbody = document.getElementById('bookings-tbody');
  const searchInput = document.getElementById('search-input');
  const refreshBtn = document.getElementById('refresh-btn');
  const totalCountEl = document.getElementById('total-bookings-count');
  const confirmedCountEl = document.getElementById('confirmed-bookings-count');

  const editModal = document.getElementById('edit-modal');
  const editForm = document.getElementById('edit-form');
  const editError = document.getElementById('edit-error');

  const slotsTbody = document.getElementById('slots-tbody');
  const slotFilterDate = document.getElementById('slot-filter-date');
  const clearFilterBtn = document.getElementById('clear-filter-btn');
  const addSlotBtn = document.getElementById('add-slot-btn');
  const addSlotModal = document.getElementById('add-slot-modal');
  const addSlotForm = document.getElementById('add-slot-form');
  const slotError = document.getElementById('slot-error');
  const totalSlotsEl = document.getElementById('total-slots-count');
  const availableSlotsEl = document.getElementById('available-slots-count');

  let allBookings = [];
  let allSlots = [];

  // =============================================
  // AUTH
  // =============================================
  function getToken() {
    return localStorage.getItem('admin_token');
  }

  function setToken(token) {
    localStorage.setItem('admin_token', token);
  }

  function clearToken() {
    localStorage.removeItem('admin_token');
  }

  function authHeaders() {
    return {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${getToken()}`
    };
  }

  async function authFetch(url, options = {}) {
    options.headers = { ...options.headers, ...authHeaders() };
    const res = await fetch(url, options);
    if (res.status === 401) {
      clearToken();
      showLogin();
      throw new Error('Session expired');
    }
    return res;
  }

  function showLogin() {
    loginOverlay.style.display = 'flex';
    dashboard.style.display = 'none';
  }

  function showDashboard() {
    loginOverlay.style.display = 'none';
    dashboard.style.display = 'block';
    dashboard.style.animation = 'fadeSlideIn 0.5s ease forwards';
    fetchBookings();
  }

  async function checkAuth() {
    const token = getToken();
    if (!token) { showLogin(); return; }

    try {
      const res = await fetch('/api/admin/verify', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        showDashboard();
      } else {
        clearToken();
        showLogin();
      }
    } catch {
      clearToken();
      showLogin();
    }
  }

  // Login form
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.textContent = '';
    const btn = document.getElementById('login-btn');
    btn.innerHTML = '<i class="ri-loader-4-line ri-spin"></i> Signing in...';
    btn.disabled = true;

    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: document.getElementById('login-username').value,
          password: document.getElementById('login-password').value
        })
      });
      const data = await res.json();

      if (data.success) {
        setToken(data.token);
        showDashboard();
      } else {
        loginError.textContent = data.error || 'Invalid credentials';
      }
    } catch {
      loginError.textContent = 'Unable to connect to server';
    } finally {
      btn.innerHTML = '<i class="ri-login-box-line"></i> Sign In';
      btn.disabled = false;
    }
  });

  // Logout
  logoutBtn.addEventListener('click', () => {
    clearToken();
    showLogin();
    loginForm.reset();
  });

  // =============================================
  // TABS
  // =============================================
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');

      document.querySelectorAll('.tab-panel').forEach(p => p.style.display = 'none');
      const target = document.getElementById(`tab-${btn.dataset.tab}`);
      if (target) target.style.display = 'block';

      if (btn.dataset.tab === 'slots') fetchSlots();
    });
  });

  // =============================================
  // BOOKINGS
  // =============================================
  const fetchBookings = async () => {
    try {
      tbody.innerHTML = loadingRow(7);
      const res = await authFetch('/api/admin/bookings');
      const data = await res.json();

      if (data.success) {
        allBookings = data.bookings;
        applyFiltersAndSort();
        updateBookingStats(allBookings);
      } else {
        showTableError(tbody, 7, "Failed to fetch bookings.");
      }
    } catch (err) {
      if (err.message !== 'Session expired') {
        showTableError(tbody, 7, "Error connecting to server.");
      }
    }
  };

  const renderBookings = (bookings) => {
    if (bookings.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">No appointments found.</td></tr>`;
      return;
    }

    tbody.innerHTML = bookings.map(b => `
      <tr>
        <td class="ref-cell">${b.booking_ref || '-'}</td>
        <td style="font-weight: 500;">${b.patient_name || '-'}</td>
        <td>
          <div>${b.phone || '-'}</div>
          <div class="sub-text">${b.email || ''}</div>
        </td>
        <td>
          <div style="font-weight: 500;">${b.date || '-'}</div>
          <div class="sub-text"><i class="ri-time-line"></i> ${b.time || '-'}</div>
        </td>
        <td class="reason-cell" title="${b.reason || '-'}">${b.reason || '-'}</td>
        <td><span class="status-badge status-${(b.status || 'pending').toLowerCase()}">${b.status || 'Pending'}</span></td>
        <td>
          <div class="action-btns">
            <button class="btn btn-icon btn-edit" onclick="openEditModal('${b.id}')" title="Edit"><i class="ri-edit-line"></i></button>
            <button class="btn btn-icon btn-danger" onclick="deleteBooking('${b.id}')" title="Delete"><i class="ri-delete-bin-line"></i></button>
          </div>
        </td>
      </tr>
    `).join('');
  };

  const updateBookingStats = (bookings) => {
    totalCountEl.textContent = bookings.length;
    confirmedCountEl.textContent = bookings.filter(b => (b.status || '').toLowerCase() === 'confirmed').length;
  };

  const sortSelect = document.getElementById('sort-bookings');

  const applyFiltersAndSort = () => {
    const term = searchInput.value.toLowerCase();
    let filtered = allBookings.filter(b =>
      (b.patient_name || '').toLowerCase().includes(term) ||
      (b.phone || '').includes(term) ||
      (b.booking_ref || '').toLowerCase().includes(term)
    );

    const sortValue = sortSelect ? sortSelect.value : 'created_desc';
    filtered.sort((a, b) => {
      if (sortValue === 'created_desc') {
        return new Date(b.created_at || 0) - new Date(a.created_at || 0);
      } else if (sortValue === 'created_asc') {
        return new Date(a.created_at || 0) - new Date(b.created_at || 0);
      } else if (sortValue === 'appointment_desc') {
        return new Date(`${b.date}T${b.time || '00:00'}`) - new Date(`${a.date}T${a.time || '00:00'}`);
      } else if (sortValue === 'appointment_asc') {
        return new Date(`${a.date}T${a.time || '00:00'}`) - new Date(`${b.date}T${b.time || '00:00'}`);
      }
      return 0;
    });

    renderBookings(filtered);
  };

  // Search & Sort Listeners
  searchInput.addEventListener('input', applyFiltersAndSort);
  if (sortSelect) sortSelect.addEventListener('change', applyFiltersAndSort);

  // Refresh
  refreshBtn.addEventListener('click', () => {
    const activeTab = document.querySelector('.tab-btn.active');
    if (activeTab && activeTab.dataset.tab === 'slots') {
      fetchSlots();
    } else {
      fetchBookings();
    }
  });

  // =============================================
  // EDIT BOOKING MODAL
  // =============================================
  window.openEditModal = (id) => {
    const booking = allBookings.find(b => b.id == id);
    if (!booking) return;

    document.getElementById('edit-id').value = booking.id;
    document.getElementById('edit-name').value = booking.patient_name || '';
    document.getElementById('edit-phone').value = booking.phone || '';
    document.getElementById('edit-email').value = booking.email || '';
    document.getElementById('edit-date').value = booking.date || '';
    document.getElementById('edit-time').value = booking.time || '10:00';
    document.getElementById('edit-status').value = booking.status || 'pending';
    editError.textContent = '';

    editModal.classList.add('active');
  };

  const closeEditModal = () => editModal.classList.remove('active');

  document.getElementById('close-edit-modal').addEventListener('click', closeEditModal);
  document.getElementById('cancel-edit-btn').addEventListener('click', closeEditModal);

  editForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    editError.textContent = '';
    const id = document.getElementById('edit-id').value;
    const btn = document.getElementById('save-edit-btn');
    const originalText = btn.innerHTML;
    btn.innerHTML = '<i class="ri-loader-4-line ri-spin"></i> Saving...';
    btn.disabled = true;

    const updateData = {
      patient_name: document.getElementById('edit-name').value,
      phone: document.getElementById('edit-phone').value,
      email: document.getElementById('edit-email').value,
      date: document.getElementById('edit-date').value,
      time: document.getElementById('edit-time').value,
      status: document.getElementById('edit-status').value
    };

    try {
      const res = await authFetch(`/api/admin/bookings/${id}`, {
        method: 'PUT',
        body: JSON.stringify(updateData)
      });
      const data = await res.json();

      if (res.ok && data.success) {
        closeEditModal();
        fetchBookings();
      } else {
        editError.textContent = data.error || 'Failed to update booking.';
      }
    } catch (err) {
      if (err.message !== 'Session expired') {
        editError.textContent = 'Error updating booking.';
      }
    } finally {
      btn.innerHTML = originalText;
      btn.disabled = false;
    }
  });

  // Delete booking
  window.deleteBooking = async (id) => {
    if (!confirm("Are you sure you want to delete this appointment? This cannot be undone.")) return;

    try {
      const res = await authFetch(`/api/admin/bookings/${id}`, { method: 'DELETE' });
      if (res.ok) {
        fetchBookings();
      } else {
        alert("Failed to delete booking.");
      }
    } catch (err) {
      if (err.message !== 'Session expired') alert("Error deleting booking.");
    }
  };

  // =============================================
  // SLOTS MANAGEMENT
  // =============================================
  const fetchSlots = async () => {
    try {
      slotsTbody.innerHTML = loadingRow(5);
      const dateParam = slotFilterDate.value ? `?date=${slotFilterDate.value}` : '';
      const res = await authFetch(`/api/admin/schedule${dateParam}`);
      const data = await res.json();

      if (data.success) {
        allSlots = data.schedule.slots;
        renderSlots(allSlots);
        updateSlotStats(allSlots);
      } else {
        showTableError(slotsTbody, 5, "Failed to fetch slots.");
      }
    } catch (err) {
      if (err.message !== 'Session expired') {
        showTableError(slotsTbody, 5, "Error connecting to server.");
      }
    }
  };

  const renderSlots = (slots) => {
    if (slots.length === 0) {
      slotsTbody.innerHTML = `<tr><td colspan="5" class="empty-cell">No slots found. Add one to get started.</td></tr>`;
      return;
    }

    slotsTbody.innerHTML = slots.map(s => `
      <tr>
        <td class="ref-cell">-</td>
        <td style="font-weight: 500;">${slotFilterDate.value || new Date().toISOString().split('T')[0]}</td>
        <td>${s.time}</td>
        <td>
          <span class="status-badge ${s.is_booked ? 'status-booked' : 'status-available'}">
            ${s.is_booked ? 'Booked' : 'Available'}
          </span>
        </td>
        <td>
          <span class="sub-text">Dynamic Schedule</span>
        </td>
      </tr>
    `).join('');
  };

  const updateSlotStats = (slots) => {
    totalSlotsEl.textContent = slots.length;
    availableSlotsEl.textContent = slots.filter(s => !s.is_booked).length;
  };

  // Slot filter
  slotFilterDate.addEventListener('change', fetchSlots);
  clearFilterBtn.addEventListener('click', () => {
    slotFilterDate.value = '';
    fetchSlots();
  });

  // Add Slot Modal (Disabled for dynamic schedule)
  addSlotBtn.style.display = 'none';

  // Delete slot (Disabled for dynamic schedule)
  window.deleteSlot = async (id) => {
    alert("Slots are managed dynamically based on clinic hours. You cannot delete individual slots.");
  };

  // =============================================
  // UTILITIES
  // =============================================
  function loadingRow(cols) {
    return `<tr><td colspan="${cols}" class="loading-cell"><div class="spinner"></div><p>Loading...</p></td></tr>`;
  }

  function showTableError(tbodyEl, cols, msg) {
    tbodyEl.innerHTML = `<tr><td colspan="${cols}" class="error-cell"><i class="ri-error-warning-line"></i> ${msg}</td></tr>`;
  }

  // ---- Boot ----
  checkAuth();
});
