const els = {
  statusPills: document.getElementById('status-pills'),
  toastBox: document.getElementById('toast-box'),
  nextTopicTitle: document.getElementById('next-topic-title'),
  nextTopicMeta: document.getElementById('next-topic-meta'),
  nextRunsList: document.getElementById('next-runs-list'),
  adminTokenWrap: document.getElementById('admin-token-wrap'),
  adminTokenInput: document.getElementById('admin-token-input'),
  previewBtn: document.getElementById('preview-btn'),
  runNowBtn: document.getElementById('run-now-btn'),
  statsLine: document.getElementById('stats-line'),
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
    `<span class="pill ${data.platforms?.instagram ? 'pill-live' : 'pill-pending'}">IG: ${
      data.platforms?.instagram ? 'Connected' : 'Pending'
    }</span>`
  );
  els.statusPills.innerHTML = pills.join('');

  els.nextTopicTitle.textContent = data.nextTopic?.title || '—';
  els.nextTopicMeta.textContent = `Cycle ${data.state?.cycleNumber || 1} · Topic #${
    data.state?.nextTopicIndex || 1
  } / 28 (${data.nextTopic?.type || 'carousel'})`;

  els.nextRunsList.innerHTML = (data.nextRuns || [])
    .map(
      (r) =>
        `<li><strong>${escapeHtml(r.label)}:</strong> ${escapeHtml(r.utc)}<br/><span class="muted">${escapeHtml(
          r.pkt
        )}</span></li>`
    )
    .join('');

  els.adminTokenWrap.classList.toggle('hidden', !data.adminTokenRequired);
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
      '<tr><td colspan="5" class="empty-cell">No runs yet. Click "Preview Next Post (Dry Run)" to test.</td></tr>';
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
      if (item.instagramUrl) {
        links.push(
          `<a class="link-btn" href="${escapeHtml(
            item.instagramUrl
          )}" target="_blank" rel="noopener noreferrer">Instagram &#8599;</a>`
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

async function triggerEndpoint(endpoint, btn, busyText, idleText) {
  btn.disabled = true;
  btn.textContent = busyText;
  try {
    const token = els.adminTokenInput.value.trim();
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { 'x-admin-token': token } : {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    showToast(
      `Done: Topic #${data.report?.topicIndex} (${data.report?.status})${
        data.usedMock ? ' [Mock]' : ''
      }`
    );
    await loadDashboard();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = idleText;
  }
}

els.previewBtn.addEventListener('click', () =>
  triggerEndpoint(
    '/api/run/preview',
    els.previewBtn,
    'Generating Preview...',
    'Preview Next Post (Dry Run)'
  )
);

els.runNowBtn.addEventListener('click', () =>
  triggerEndpoint('/api/run/now', els.runNowBtn, 'Running Post...', 'Run Next Post Now')
);

els.refreshBtn.addEventListener('click', () => loadDashboard().catch((e) => showToast(e.message, true)));
els.modalCloseBg.addEventListener('click', closeModal);
els.modalCloseBtn.addEventListener('click', closeModal);

loadDashboard().catch((e) => showToast(e.message, true));
