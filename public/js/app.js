const state = {
  memories: [],
  filter: 'all',
  selectedFile: null,
  searchQuery: '',
  sortBy: 'newest',
  lightboxIndex: -1,
  lightboxItems: []
};

const API = {
  async upload(file, caption) {
    const formData = new FormData();
    formData.append('file', file);
    if (caption) formData.append('caption', caption);
    const res = await apiFetch('/api/upload', { method: 'POST', body: formData });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Upload failed');
    }
    return res.json();
  },
  async list() {
    const res = await apiFetch('/api/memories');
    return res.json();
  },
  async delete(id) {
    const res = await apiFetch(`/api/memories/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Delete failed');
    return res.json();
  },
  async updateCaption(id, caption) {
    const res = await apiFetch(`/api/memories/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ caption })
    });
    if (!res.ok) throw new Error('Update failed');
    return res.json();
  },
  async uploadBackground(file) {
    const formData = new FormData();
    formData.append('background', file);
    const res = await apiFetch('/api/background', { method: 'POST', body: formData });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Background upload failed');
    }
    return res.json();
  }
};

function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function formatDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function getTypeIcon(type) {
  const icons = { image: '📸', video: '🎬', audio: '🎵', file: '📁' };
  return icons[type] || '📁';
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

let toastTimer;

function showToast(message, type) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = 'toast';
  toast.classList.add(type || 'success', 'show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3000);
}

function lightboxShow(src, type, index, memoryId) {
  const lb = document.getElementById('lightbox');
  const content = lb.querySelector('.lightbox-content');
  content.innerHTML = '';
  state.lightboxIndex = index >= 0 ? index : -1;

  const oldDl = lb.querySelector('.lightbox-dl');
  if (oldDl) oldDl.remove();
  const dlBtn = document.createElement('button');
  dlBtn.className = 'lightbox-dl';
  dlBtn.title = 'Download';
  dlBtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
  dlBtn.addEventListener('click', () => {
    if (memoryId) window.open(`/api/download/${memoryId}`, '_blank');
  });
  lb.appendChild(dlBtn);

  if (type === 'image') {
    const img = document.createElement('img');
    img.src = src;
    img.alt = 'Memory image';
    content.appendChild(img);
    if (state.lightboxIndex >= 0) addLightboxNav(content);
  } else if (type === 'video') {
    const video = document.createElement('video');
    video.src = src;
    video.controls = true;
    video.preload = 'metadata';
    content.appendChild(video);
  } else if (type === 'audio') {
    const audio = document.createElement('audio');
    audio.src = src;
    audio.controls = true;
    content.appendChild(audio);
  } else if (type === 'file') {
    const link = document.createElement('a');
    link.href = src;
    link.textContent = 'Open file';
    link.target = '_blank';
    link.style.cssText = 'color:var(--primary-light);font-size:18px;padding:40px;display:block;text-align:center';
    content.appendChild(link);
  }
  lb.classList.add('active');
  document.body.style.overflow = 'hidden';
}

function addLightboxNav(content) {
  const nav = document.createElement('div');
  nav.className = 'lightbox-nav';
  nav.innerHTML = '<button class="lb-prev" aria-label="Previous">‹</button><button class="lb-next" aria-label="Next">›</button>';
  content.appendChild(nav);
  nav.querySelector('.lb-prev').addEventListener('click', () => navigateLightbox(-1));
  nav.querySelector('.lb-next').addEventListener('click', () => navigateLightbox(1));
}

function navigateLightbox(dir) {
  const items = state.lightboxItems;
  if (!items.length) return;
  let idx = state.lightboxIndex + dir;
  if (idx < 0) idx = items.length - 1;
  if (idx >= items.length) idx = 0;
  const item = items[idx];
  lightboxShow('/uploads/' + item.filename, item.type, idx, item.id);
}

function getFilteredMemories() {
  let items = state.memories;
  if (state.filter !== 'all') items = items.filter(m => m.type === state.filter);
  if (state.searchQuery) {
    const q = state.searchQuery.toLowerCase();
    items = items.filter(m =>
      m.originalName.toLowerCase().includes(q) ||
      (m.caption && m.caption.toLowerCase().includes(q))
    );
  }
  const s = state.sortBy;
  items = [...items].sort((a, b) => {
    if (s === 'newest') return new Date(b.uploadedAt) - new Date(a.uploadedAt);
    if (s === 'oldest') return new Date(a.uploadedAt) - new Date(b.uploadedAt);
    if (s === 'name') return a.originalName.localeCompare(b.originalName);
    if (s === 'nameDesc') return b.originalName.localeCompare(a.originalName);
    if (s === 'size') return b.size - a.size;
    return 0;
  });
  return items;
}

function renderMemories() {
  const grid = document.getElementById('memoriesGrid');
  const empty = document.getElementById('emptyState');
  const totalCount = document.getElementById('totalCount');
  const shownCount = document.getElementById('shownCount');
  const emptyTitle = document.getElementById('emptyTitle');
  const emptyText = document.getElementById('emptyText');

  const filtered = getFilteredMemories();

  totalCount.textContent = state.memories.length;
  shownCount.textContent = filtered.length;

  grid.innerHTML = '';

  if (filtered.length === 0) {
    if (state.memories.length === 0) {
      emptyTitle.textContent = 'No memories yet';
      emptyText.textContent = 'Click "Add Memory" to start your collection';
    } else {
      emptyTitle.textContent = 'No matches found';
      emptyText.textContent = 'Try a different filter or search term';
    }
    grid.appendChild(empty);
    return;
  }

  state.lightboxItems = filtered.filter(m => m.type === 'image');

  filtered.forEach((m, i) => {
    const card = document.createElement('div');
    card.className = 'memory-card';
    card.dataset.id = m.id;

    const fileUrl = '/uploads/' + m.filename;
    let mediaEl;

    if (m.type === 'image') {
      const img = document.createElement('img');
      img.className = 'card-media';
      img.src = fileUrl;
      img.alt = m.caption || m.originalName;
      img.loading = 'lazy';
      mediaEl = img;
    } else if (m.type === 'video') {
      const video = document.createElement('video');
      video.className = 'card-media';
      video.src = fileUrl;
      video.muted = true;
      video.preload = 'metadata';
      mediaEl = video;
    } else if (m.type === 'audio') {
      const div = document.createElement('div');
      div.className = 'card-media audio-cover';
      div.textContent = '🎵';
      mediaEl = div;
    } else {
      const div = document.createElement('div');
      div.className = 'card-media file-cover';
      const ext = m.originalName.split('.').pop().toUpperCase();
      div.innerHTML = '📄 <span style="font-size:14px;margin-left:4px">.' + escapeHtml(ext) + '</span>';
      mediaEl = div;
    }

    card.appendChild(mediaEl);

    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'card-actions';
    const dlBtn = document.createElement('button');
    dlBtn.className = 'download-btn';
    dlBtn.title = 'Download';
    dlBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
    actionsDiv.appendChild(dlBtn);
    const delBtn = document.createElement('button');
    delBtn.className = 'delete-btn';
    delBtn.title = 'Delete memory';
    delBtn.innerHTML = '✕';
    actionsDiv.appendChild(delBtn);
    card.appendChild(actionsDiv);

    const info = document.createElement('div');
    info.className = 'card-info';
    info.innerHTML = `
      <div class="card-name">${escapeHtml(m.originalName)}</div>
      ${m.caption ? `<div class="card-caption">${escapeHtml(m.caption)}</div>` : ''}
      <div class="card-meta">
        <span>${getTypeIcon(m.type)} ${formatDate(m.uploadedAt)}</span>
        <span class="card-size">${formatSize(m.size)}</span>
      </div>
    `;
    card.appendChild(info);

    if (m.type === 'image' || m.type === 'video' || m.type === 'audio') {
      mediaEl.addEventListener('click', () => {
        const idx = state.lightboxItems.findIndex(x => x.id === m.id);
        lightboxShow(fileUrl, m.type, m.type === 'image' ? idx : -1, m.id);
      });
    } else {
      mediaEl.addEventListener('click', () => {
        window.open(fileUrl, '_blank');
      });
    }

    dlBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      window.open(`/api/download/${m.id}`, '_blank');
    });

    delBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      showConfirm(`Delete "${m.originalName}"?`, async () => {
        try {
          await API.delete(m.id);
          state.memories = state.memories.filter(x => x.id !== m.id);
          renderMemories();
          showToast('Memory deleted');
        } catch {
          showToast('Failed to delete', 'error');
        }
      });
    });

    const captionEl = info.querySelector('.card-caption');
    if (captionEl) {
      captionEl.addEventListener('dblclick', () => {
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'caption-edit';
        input.value = m.caption || '';
        input.maxLength = 200;
        captionEl.replaceWith(input);
        input.focus();
        input.select();
        input.addEventListener('blur', async () => {
          const val = input.value.trim();
          try {
            await API.updateCaption(m.id, val);
            m.caption = val;
            renderMemories();
            showToast(val ? 'Caption updated' : 'Caption removed');
          } catch {
            showToast('Failed to update', 'error');
            renderMemories();
          }
        });
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') input.blur();
          if (e.key === 'Escape') { renderMemories(); }
        });
      });
    }

    grid.appendChild(card);
  });
}

async function loadMemories() {
  const spinner = document.getElementById('loadingSpinner');
  spinner.classList.add('active');
  try {
    state.memories = await API.list();
    renderMemories();
  } catch {
    showToast('Failed to load memories', 'error');
  } finally {
    spinner.classList.remove('active');
  }
}

// Confirm dialog
const confirmOverlay = document.createElement('div');
confirmOverlay.className = 'modal-overlay';
confirmOverlay.setAttribute('role', 'dialog');
confirmOverlay.setAttribute('aria-modal', 'true');
confirmOverlay.innerHTML = `
  <div class="modal modal-sm confirm-modal">
    <div class="modal-header">
      <h2 id="confirmTitle">Confirm</h2>
      <button class="modal-close confirm-cancel">&times;</button>
    </div>
    <div class="modal-body">
      <p id="confirmMessage"></p>
    </div>
    <div class="modal-footer">
      <button class="btn btn-secondary confirm-cancel">Cancel</button>
      <button class="btn btn-primary confirm-ok" id="confirmOk">Delete</button>
    </div>
  </div>
`;
document.body.appendChild(confirmOverlay);

let confirmCallback = null;

function showConfirm(message, onOk) {
  confirmOverlay.querySelector('#confirmMessage').textContent = message;
  confirmOverlay.classList.add('active');
  document.body.style.overflow = 'hidden';
  confirmCallback = onOk;
}

confirmOverlay.querySelectorAll('.confirm-cancel').forEach(el => {
  el.addEventListener('click', closeConfirm);
});

confirmOverlay.querySelector('#confirmOk').addEventListener('click', () => {
  closeConfirm();
  if (confirmCallback) confirmCallback();
});

confirmOverlay.addEventListener('click', (e) => {
  if (e.target === confirmOverlay) closeConfirm();
});

function closeConfirm() {
  confirmOverlay.classList.remove('active');
  document.body.style.overflow = '';
  confirmCallback = null;
}

// Upload modal
const uploadBtn = document.getElementById('uploadBtn');
const uploadModal = document.getElementById('uploadModal');
const closeModal = document.getElementById('closeModal');
const cancelUpload = document.getElementById('cancelUpload');
const fileInput = document.getElementById('fileInput');
const uploadZone = document.getElementById('uploadZone');
const filePreview = document.getElementById('filePreview');
const previewName = document.getElementById('previewName');
const previewSize = document.getElementById('previewSize');
const clearFile = document.getElementById('clearFile');
const confirmUpload = document.getElementById('confirmUpload');
const uploadProgress = document.getElementById('uploadProgress');
const captionInput = document.getElementById('captionInput');
const captionField = document.getElementById('captionField');

uploadBtn.addEventListener('click', () => {
  uploadModal.classList.add('active');
  document.body.style.overflow = 'hidden';
  resetUploadModal();
});

function closeUploadModal() {
  uploadModal.classList.remove('active');
  document.body.style.overflow = '';
  resetUploadModal();
}

function resetUploadModal() {
  state.selectedFile = null;
  fileInput.value = '';
  filePreview.style.display = 'none';
  uploadZone.style.display = 'block';
  confirmUpload.disabled = true;
  uploadProgress.style.display = 'none';
  confirmUpload.style.display = 'inline-flex';
  captionField.style.display = 'none';
  captionInput.value = '';
  document.querySelectorAll('.filter-btn').forEach(b => {
    if (b.dataset.filter === state.filter) b.classList.add('active');
  });
}

closeModal.addEventListener('click', closeUploadModal);
cancelUpload.addEventListener('click', closeUploadModal);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    document.getElementById('lightbox').classList.remove('active');
    document.body.style.overflow = '';
    uploadModal.classList.remove('active');
    bgModal.classList.remove('active');
    closeConfirm();
  }
  if (e.key === 'ArrowLeft' && document.getElementById('lightbox').classList.contains('active')) {
    navigateLightbox(-1);
  }
  if (e.key === 'ArrowRight' && document.getElementById('lightbox').classList.contains('active')) {
    navigateLightbox(1);
  }
});

uploadZone.addEventListener('click', () => fileInput.click());

uploadZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  uploadZone.classList.add('drag-over');
});

uploadZone.addEventListener('dragleave', () => {
  uploadZone.classList.remove('drag-over');
});

uploadZone.addEventListener('drop', (e) => {
  e.preventDefault();
  uploadZone.classList.remove('drag-over');
  if (e.dataTransfer.files.length) handleFileSelect(e.dataTransfer.files[0]);
});

document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => e.preventDefault());

fileInput.addEventListener('change', () => {
  if (fileInput.files.length) handleFileSelect(fileInput.files[0]);
});

function handleFileSelect(file) {
  state.selectedFile = file;
  previewName.textContent = file.name;
  previewSize.textContent = formatSize(file.size);
  filePreview.style.display = 'flex';
  uploadZone.style.display = 'none';
  captionField.style.display = 'block';
  confirmUpload.disabled = false;
}

clearFile.addEventListener('click', resetUploadModal);

confirmUpload.addEventListener('click', async () => {
  if (!state.selectedFile) return;
  confirmUpload.style.display = 'none';
  uploadProgress.style.display = 'flex';
  const fill = uploadProgress.querySelector('.progress-fill');
  fill.style.width = '60%';

  try {
    const caption = captionInput.value.trim();
    await API.upload(state.selectedFile, caption);
    fill.style.width = '100%';
    await loadMemories();
    closeUploadModal();
    showToast('Memory saved! ✨');
  } catch (e) {
    showToast(e.message || 'Upload failed', 'error');
    uploadProgress.style.display = 'none';
    confirmUpload.style.display = 'inline-flex';
  }
});

// Background modal
const bgBtn = document.getElementById('bgBtn');
const bgModal = document.getElementById('bgModal');
const closeBgModal = document.getElementById('closeBgModal');
const bgZone = document.getElementById('bgZone');
const bgInput = document.getElementById('bgInput');
const resetBg = document.getElementById('resetBg');

bgBtn.addEventListener('click', () => {
  bgModal.classList.add('active');
  document.body.style.overflow = 'hidden';
});
closeBgModal.addEventListener('click', () => {
  bgModal.classList.remove('active');
  document.body.style.overflow = '';
});

bgZone.addEventListener('click', () => bgInput.click());

bgZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  bgZone.classList.add('drag-over');
});

bgZone.addEventListener('dragleave', () => {
  bgZone.classList.remove('drag-over');
});

bgZone.addEventListener('drop', (e) => {
  e.preventDefault();
  bgZone.classList.remove('drag-over');
  if (e.dataTransfer.files.length) uploadBackground(e.dataTransfer.files[0]);
});

bgInput.addEventListener('change', () => {
  if (bgInput.files.length) uploadBackground(bgInput.files[0]);
});

async function uploadBackground(file) {
  if (!file.type.startsWith('image/')) {
    showToast('Please select an image file', 'error');
    return;
  }
  try {
    const result = await API.uploadBackground(file);
    document.body.style.backgroundImage = `url(${result.background})`;
    try { localStorage.setItem('ah-background', result.background); } catch {}
    bgModal.classList.remove('active');
    document.body.style.overflow = '';
    showToast('Background updated! 🎨');
  } catch (e) {
    showToast(e.message || 'Failed to set background', 'error');
  }
}

resetBg.addEventListener('click', () => {
  document.body.style.backgroundImage = 'none';
  try { localStorage.removeItem('ah-background'); } catch {}
  bgModal.classList.remove('active');
  document.body.style.overflow = '';
  showToast('Background reset');
});

// Search
const searchInput = document.getElementById('searchInput');
searchInput.addEventListener('input', () => {
  state.searchQuery = searchInput.value;
  renderMemories();
});

// Sort
const sortSelect = document.getElementById('sortSelect');
sortSelect.addEventListener('change', () => {
  state.sortBy = sortSelect.value;
  renderMemories();
});

// Filters
document.querySelectorAll('.filter-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.filter = btn.dataset.filter;
    renderMemories();
  });
});

// Lightbox
document.getElementById('lightbox').addEventListener('click', (e) => {
  if (e.target === e.currentTarget || e.target.classList.contains('lightbox-close')) {
    document.getElementById('lightbox').classList.remove('active');
    document.body.style.overflow = '';
  }
});

// Logout
const logoutBtn = document.getElementById('logoutBtn');
if (logoutBtn) {
  logoutBtn.addEventListener('click', async () => {
    try { await apiFetch('/api/logout', { method: 'POST' }); } catch {}
    clearAuth();
    window.location.href = '/login.html';
  });
}

// Admin link visibility
const adminLink = document.getElementById('adminLink');
const user = getUser();
if (adminLink && user && user.isAdmin) {
  adminLink.style.display = 'inline-flex';
}

// Load saved background
try {
  const savedBg = localStorage.getItem('ah-background');
  if (savedBg) {
    document.body.style.backgroundImage = `url(${savedBg})`;
  }
} catch {}

loadMemories();
