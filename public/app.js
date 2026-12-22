const els = {
  statusPills: document.getElementById('status-pills'),
  toastBox: document.getElementById('toast-box'),
  nextTopicTitle: document.getElementById('next-topic-title'),
  nextTopicMeta: document.getElementById('next-topic-meta'),
  monthThemeBadge: document.getElementById('month-theme-badge'),
  nextRunsList: document.getElementById('next-runs-list'),
  toggleAutoBtn: document.getElementById('toggle-auto-btn'),
  liveTestBtn: document.getElementById('live-test-btn'),
  statsLine: document.getElementById('stats-line'),
  syncLinksBtn: document.getElementById('sync-links-btn'),
  refreshBtn: document.getElementById('refresh-btn'),
  historyTbody: document.getElementById('history-tbody'),
  logsBox: document.getElementById('logs-box'),
  previewModal: document.getElementById('preview-modal'),
  modalCloseBg: document.getElementById('modal-close-bg'),
  modalCloseBtn: document.getElementById('modal-close-btn'),
  modalTitle: document.getElementById('modal-title'),
  modalSlides: document.getElementById('modal-slides'),
  modalCaption: document.getElementById('modal-caption'),
};

let currentHistory = [];
let autoPostingEnabled = true;

function escapeHtml(val) {
  return String(val ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function showToast(msg, isError = false) {
  els.toastBox.textContent = msg;
  els.toastBox.className = `toast ${isError ? 'toast-error' : ''}`;
  els.toastBox.classList.remove('hidden');
  setTimeout(() => els.toastBox.classList.add('hidden'), 6000);
}

function formatUptime(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function renderDashboard(data) {
  const pills = [];
  autoPostingEnabled = data.autoPostingEnabled !== false;
  pills.push(
    `<span class="pill ${autoPostingEnabled ? 'pill-live' : 'pill-dry'}">${
      autoPostingEnabled ? 'AUTO: RUNNING' : 'AUTO: STOPPED'
    }</span>`
  );
  pills.push(
    `<span class="pill ${data.dryRun ? 'pill-dry' : 'pill-live'}">${
      data.dryRun ? 'DRY RUN' : 'LIVE'
    }</span>`
  );
  pills.push(`<span class="pill">Uptime: ${escapeHtml(formatUptime(data.uptime))}</span>`);
  pills.push(
    `<span class="pill ${data.platforms?.facebook ? 'pill-live' : 'pill-pending'}">FB: ${
      data.platforms?.facebook ? 'Connected' : 'Not Set'
    }</span>`
  );
  pills.push(
    `<span class="pill ${data.platforms?.linkedin ? 'pill-live' : 'pill-pending'}">LI: ${
      data.platforms?.linkedin ? 'Connected' : 'Not Set'
    }</span>`
  );
  pills.push(
    `<span class="pill ${data.sheetConnected ? 'pill-live' : 'pill-pending'}">DB: ${
      data.sheetConnected ? 'Google Sheet' : 'Local JSON'
    }</span>`
  );
  els.statusPills.innerHTML = pills.join('');

  const totalSlots = data.monthSummary?.daysInMonth || 28;
  els.nextTopicTitle.textContent = data.nextTopic?.title || '—';
  els.nextTopicMeta.textContent = `Cycle ${data.state?.cycleNumber || 1} · Topic #${
    data.state?.nextTopicIndex || 1
  } / ${totalSlots} (${data.nextTopic?.type || 'carousel'}${
    data.nextTopic?.showPricing ? ' · Pricing' : ''
  })`;

  if (data.monthSummary && els.monthThemeBadge) {
    const ms = data.monthSummary;
    els.monthThemeBadge.textContent = `${ms.activeMonth || ''} · ${ms.carouselsCount} carousels + ${ms.videosCount} videos = ${ms.daysInMonth} · ${ms.cycleTheme}`;
  }

  els.nextRunsList.innerHTML = (data.nextRuns || [])
    .map(
      (r) =>
        `<li><strong>${escapeHtml(r.label)}:</strong> ${escapeHtml(r.utc)}<br/><span class="muted">${escapeHtml(
          r.pkt
        )}</span></li>`
    )
    .join('');

  if (autoPostingEnabled) {
    els.toggleAutoBtn.textContent = 'Stop Auto-Posting';
    els.toggleAutoBtn.className = 'btn btn-danger';
  } else {
    els.toggleAutoBtn.textContent = 'Start Auto-Posting';
    els.toggleAutoBtn.className = 'btn btn-primary';
  }

  els.statsLine.textContent = `Total runs: ${data.state?.totalRuns || 0} · Published: ${
    data.state?.totalPublished || 0
  }`;

  currentHistory = data.history || [];
  renderHistory(currentHistory);
  renderLogs(data.logs || []);
}

function renderHistory(items) {
  if (!items.length) {
    els.historyTbody.innerHTML =
      '<tr><td colspan="5" class="empty-cell">No runs yet. Click "Test Live Post Now" to verify live posting.</td></tr>';
    return;
  }

  els.historyTbody.innerHTML = items
    .map((item, idx) => {
      const thumbs =
        item.previewImages && item.previewImages.length > 0
          ? `<div class="thumb-strip" data-history-idx="${idx}" title="Click to view all 5 slides">
              ${item.previewImages
                .slice(0, 5)
                .map((src) => `<img src="${escapeHtml(src)}" alt="Slide" loading="lazy" />`)
                .join('')}
            </div>`
          : `<span class="muted">${escapeHtml(item.mediaKind || 'clip')}</span>`;

      const links = [];
      if (item.facebookUrl) {
        links.push(
          `<a class="link-btn" href="${escapeHtml(
            item.facebookUrl
          )}" target="_blank" rel="noopener noreferrer">Facebook &#8599;</a>`
        );
      }
      if (item.linkedinUrl) {
        links.push(
          `<a class="link-btn" href="${escapeHtml(
            item.linkedinUrl
          )}" target="_blank" rel="noopener noreferrer">LinkedIn &#8599;</a>`
        );
      }
      if (item.error) {
        links.push(`<div class="muted" style="color:#991b1b;">${escapeHtml(item.error)}</div>`);
      }

      return `<tr>
        <td>
          <div>${escapeHtml(new Date(item.runAtUtc).toUTCString().replace('GMT', 'UTC'))}</div>
          <div class="muted">${escapeHtml(item.slotLabel || '')}</div>
        </td>
        <td>
          <div><strong>Cycle ${escapeHtml(item.cycleNumber)} &middot; #${escapeHtml(
        item.topicIndex
      )}</strong></div>
          <div>${escapeHtml(item.topicTitle)}</div>
        </td>
        <td>${thumbs}</td>
        <td><span class="status-badge status-${escapeHtml(item.status)}">${escapeHtml(
        item.status
      )}</span></td>
        <td>${links.length ? links.join('') : '<span class="muted">—</span>'}</td>
      </tr>`;
    })
    .join('');

  els.historyTbody.querySelectorAll('.thumb-strip').forEach((strip) => {
    strip.addEventListener('click', () => {
      const item = currentHistory[Number(strip.dataset.historyIdx)];
      if (item) openModal(item);
    });
  });
}

function renderLogs(logs) {
  if (!logs.length) {
    els.logsBox.textContent = 'No logs yet.';
    return;
  }
  els.logsBox.innerHTML = logs
    .map((entry) => {
      const cls =
        entry.level === 'error' ? 'log-error' : entry.level === 'warn' ? 'log-warn' : '';
      return `<div class="${cls}">[${escapeHtml(entry.ts)}] [${escapeHtml(
        entry.level.toUpperCase()
      )}] ${escapeHtml(entry.message)}</div>`;
    })
    .join('');
}

function openModal(item) {
  els.modalTitle.textContent = `Topic #${item.topicIndex} (Cycle ${item.cycleNumber}) — ${item.topicTitle}`;
  els.modalSlides.innerHTML = (item.previewImages || [])
    .map((src) => `<img src="${escapeHtml(src)}" alt="Carousel Slide" />`)
    .join('');
  els.modalCaption.textContent = item.captionPreview || '';
  els.previewModal.classList.remove('hidden');
}

function closeModal() {
  els.previewModal.classList.add('hidden');
}

async function loadDashboard() {
  const res = await fetch('/api/dashboard');
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to load dashboard');
  renderDashboard(data);
}

async function toggleAutoPosting() {
  els.toggleAutoBtn.disabled = true;
  try {
    const res = await fetch('/api/automation/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !autoPostingEnabled }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    showToast(
      data.autoPostingEnabled
        ? 'Auto-Posting STARTED. Daily scheduled slots will publish automatically.'
        : 'Auto-Posting STOPPED. Scheduled slots are paused.'
    );
    await loadDashboard();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    els.toggleAutoBtn.disabled = false;
  }
}

async function runLiveTestPost() {
  els.liveTestBtn.disabled = true;
  els.liveTestBtn.textContent = 'Publishing Live Test...';
  try {
    const res = await fetch('/api/run/live-test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    if (data.report?.status === 'error') {
      showToast(`Live Test Error: ${data.report.error}`, true);
    } else {
      showToast(
        `Live Test Published: Topic #${data.report?.topicIndex} — check links & email!`
      );
    }
    await loadDashboard();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    els.liveTestBtn.disabled = false;
    els.liveTestBtn.textContent = 'Test Live Post Now';
  }
}

async function syncHistoryLinks() {
  els.syncLinksBtn.disabled = true;
  els.syncLinksBtn.textContent = 'Syncing...';
  try {
    const res = await fetch('/api/posts/sync', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Sync failed (${res.status})`);
    showToast(`Synced ${data.updatedCount || 0} post(s) from Zernio.`);
    await loadDashboard();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    els.syncLinksBtn.disabled = false;
    els.syncLinksBtn.textContent = 'Sync Links';
  }
}

els.toggleAutoBtn.addEventListener('click', toggleAutoPosting);
els.liveTestBtn.addEventListener('click', runLiveTestPost);
els.syncLinksBtn.addEventListener('click', syncHistoryLinks);

els.refreshBtn.addEventListener('click', () => loadDashboard().catch((e) => showToast(e.message, true)));
els.modalCloseBg.addEventListener('click', closeModal);
els.modalCloseBtn.addEventListener('click', closeModal);

loadDashboard().catch((e) => showToast(e.message, true));
