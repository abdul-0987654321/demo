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
  tabOverviewBtn: document.getElementById('tab-overview-btn'),
  tabInboxBtn: document.getElementById('tab-inbox-btn'),
  tabRadarBtn: document.getElementById('tab-radar-btn'),
  overviewView: document.getElementById('overview-view'),
  inboxView: document.getElementById('inbox-view'),
  radarView: document.getElementById('radar-view'),
  radarDateBadge: document.getElementById('radar-date-badge'),
  radarProgressText: document.getElementById('radar-progress-text'),
  radarChecklist: document.getElementById('radar-checklist'),
  radarStartersBox: document.getElementById('radar-starters-box'),
  setupCommentsBtn: document.getElementById('setup-comments-btn'),
  commentRulesBox: document.getElementById('comment-rules-box'),
  toggleDmAutoBtn: document.getElementById('toggle-dm-auto-btn'),
  sweepDmsBtn: document.getElementById('sweep-dms-btn'),
  refreshInboxBtn: document.getElementById('refresh-inbox-btn'),
  conversationsList: document.getElementById('conversations-list'),
  threadHeader: document.getElementById('thread-header'),
  threadMessages: document.getElementById('thread-messages'),
  threadReplyBar: document.getElementById('thread-reply-bar'),
  manualReplyInput: document.getElementById('manual-reply-input'),
  sendManualReplyBtn: document.getElementById('send-manual-reply-btn'),
  commentedPostsBox: document.getElementById('commented-posts-box'),
};

let currentHistory = [];
let autoPostingEnabled = true;
let dmAutoReplyEnabled = true;
let activeConversation = null;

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
        <td data-label="Time (UTC)">
          <div>${escapeHtml(new Date(item.runAtUtc).toUTCString().replace('GMT', 'UTC'))}</div>
          <div class="muted">${escapeHtml(item.slotLabel || '')}</div>
        </td>
        <td data-label="Cycle / Topic">
          <div><strong>Cycle ${escapeHtml(item.cycleNumber)} &middot; #${escapeHtml(
        item.topicIndex
      )}</strong></div>
          <div>${escapeHtml(item.topicTitle)}</div>
        </td>
        <td data-label="Preview">${thumbs}</td>
        <td data-label="Status"><span class="status-badge status-${escapeHtml(item.status)}">${escapeHtml(
        item.status
      )}</span></td>
        <td data-label="Live Links">${links.length ? links.join('') : '<span class="muted">—</span>'}</td>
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

async function loadInbox() {
  const res = await fetch('/api/inbox');
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to load inbox');

  dmAutoReplyEnabled = data.dmAutoReplyEnabled !== false;
  els.toggleDmAutoBtn.textContent = dmAutoReplyEnabled
    ? 'Auto-Reply: ON'
    : 'Auto-Reply: OFF';
  els.toggleDmAutoBtn.className = dmAutoReplyEnabled
    ? 'btn btn-primary btn-sm'
    : 'btn btn-danger btn-sm';

  if (data.rulesError) {
    els.commentRulesBox.innerHTML = `<div class="muted" style="color:#991b1b;">${escapeHtml(
      data.rulesError
    )}</div>`;
  } else if (!data.rules || data.rules.length === 0) {
    els.commentRulesBox.innerHTML =
      '<div class="muted">No comment rules active yet. Click <strong>Activate / Verify Rules</strong> above.</div>';
  } else {
    els.commentRulesBox.innerHTML = data.rules
      .map(
        (r) => `<div class="rule-item">
          <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">
            <strong>${escapeHtml(r.platform.toUpperCase())} &middot; ${escapeHtml(r.name)}</strong>
            <span class="status-badge status-published">${escapeHtml(r.status)}</span>
          </div>
          <div class="muted" style="margin-top:4px;">Keywords: ${escapeHtml(
            (r.keywords || []).join(', ')
          )}</div>
          <div class="muted" style="margin-top:4px;">Public Reply: "${escapeHtml(
            r.commentReply
          )}" &middot; ${r.hasDm ? 'Public Reply + DM' : 'Public Reply Only (No DM)'}${
          r.publicReplyPolicy ? ` (${escapeHtml(r.publicReplyPolicy)})` : ''
        }${
          r.stats && typeof r.stats.triggered === 'number'
            ? ` &middot; Triggered: ${escapeHtml(r.stats.triggered)}`
            : ''
        }</div>
        </div>`
      )
      .join('');
  }

  if (data.conversationsError) {
    els.conversationsList.innerHTML = `<div class="empty-cell">${escapeHtml(
      data.conversationsError
    )}</div>`;
  } else if (!data.conversations || data.conversations.length === 0) {
    els.conversationsList.innerHTML =
      '<div class="empty-cell">No incoming DM conversations yet.</div>';
  } else {
    els.conversationsList.innerHTML = data.conversations
      .map(
        (c) => `<div class="conv-item ${
          activeConversation?.id === c.id ? 'active' : ''
        }" data-conv-id="${escapeHtml(c.id)}" data-account-id="${escapeHtml(
          c.accountId || ''
        )}" data-name="${escapeHtml(c.participantName)}">
          <div style="display:flex;justify-content:space-between;gap:6px;">
            <strong>${escapeHtml(c.participantName)}${
          c.folder === 'requests' ? ' <span class="status-badge status-dry_run">Request</span>' : ''
        }</strong>
            <span class="muted">${escapeHtml(c.platform.toUpperCase())}</span>
          </div>
          <div class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(
            c.lastMessage || 'No message preview'
          )}</div>
        </div>`
      )
      .join('');

    els.conversationsList.querySelectorAll('.conv-item').forEach((item) => {
      item.addEventListener('click', () =>
        openConversation({
          id: item.dataset.convId,
          accountId: item.dataset.accountId,
          participantName: item.dataset.name,
        })
      );
    });
  }

  renderCommentedPosts(data.commentedPosts || [], data.commentsError);
}

function renderCommentedPosts(posts, errMsg) {
  if (errMsg) {
    els.commentedPostsBox.innerHTML = `<div class="muted" style="color:#991b1b;">${escapeHtml(
      errMsg
    )}</div>`;
    return;
  }
  if (!posts.length) {
    els.commentedPostsBox.innerHTML = '<div class="muted">No posts found yet.</div>';
    return;
  }

  els.commentedPostsBox.innerHTML = posts
    .map(
      (p, idx) => `<div class="rule-item">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap;">
          <strong>${escapeHtml(String(p.platform || '').toUpperCase())} &middot; ${escapeHtml(
        p.accountUsername || 'Account'
      )} (${escapeHtml(p.commentCount || 0)} comments)</strong>
          <div style="display:flex;gap:6px;">
            ${
              p.permalink
                ? `<a class="link-btn" href="${escapeHtml(
                    p.permalink
                  )}" target="_blank" rel="noopener noreferrer">Open Post &#8599;</a>`
                : ''
            }
            <button type="button" class="btn btn-secondary btn-sm view-comments-btn" data-post-idx="${idx}">
              View Comments
            </button>
          </div>
        </div>
        <div class="muted" style="margin-top:4px;">${escapeHtml(
          String(p.content || '').slice(0, 140)
        )}</div>
        <div id="post-comments-${idx}" class="muted" style="margin-top:6px;"></div>
      </div>`
    )
    .join('');

  els.commentedPostsBox.querySelectorAll('.view-comments-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.postIdx);
      const post = posts[idx];
      const targetEl = document.getElementById(`post-comments-${idx}`);
      if (!post || !targetEl) return;
      btn.disabled = true;
      btn.textContent = 'Loading...';
      try {
        const res = await fetch(
          `/api/inbox/comments/${encodeURIComponent(post.id)}?accountId=${encodeURIComponent(
            post.accountId
          )}`
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load comments');
        const list = data.comments || [];
        targetEl.innerHTML = list.length
          ? list
              .map((c) => {
                const repliesHtml =
                  Array.isArray(c.replies) && c.replies.length
                    ? c.replies
                        .map(
                          (rep) =>
                            `<div style="margin-top:4px;margin-left:14px;padding:5px 8px;background:#e1f5ee;border-left:3px solid #04342c;border-radius:4px;"><strong>${escapeHtml(
                              rep.authorName || rep.from?.name || 'Reply'
                            )}:</strong> ${escapeHtml(
                              rep.text || rep.message || rep.content || ''
                            )}</div>`
                        )
                        .join('')
                    : '';
                return `<div style="margin-top:4px;padding:6px 8px;background:#fff;border-radius:6px;"><strong>${escapeHtml(
                  c.authorName || c.from?.name || c.author?.name || 'User'
                )}:</strong> ${escapeHtml(
                  c.text || c.message || c.content || ''
                )}${repliesHtml}</div>`;
              })
              .join('')
          : '<em>No comments returned yet.</em>';
      } catch (err) {
        targetEl.textContent = err.message;
      } finally {
        btn.disabled = false;
        btn.textContent = 'View Comments';
      }
    });
  });
}

async function openConversation(conv) {
  activeConversation = conv;
  els.threadHeader.textContent = `Chat with ${conv.participantName}`;
  els.threadMessages.innerHTML = '<div class="muted">Loading messages...</div>';
  els.threadReplyBar.classList.remove('hidden');

  try {
    const res = await fetch(
      `/api/inbox/conversations/${encodeURIComponent(conv.id)}/messages`
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to load messages');

    if (!data.messages || data.messages.length === 0) {
      els.threadMessages.innerHTML = '<div class="muted">No messages in thread.</div>';
      return;
    }

    els.threadMessages.innerHTML = data.messages
      .map(
        (m) =>
          `<div class="msg-bubble ${
            m.direction === 'outbound' ? 'msg-outbound' : 'msg-inbound'
          }">${escapeHtml(m.text)}</div>`
      )
      .join('');
    els.threadMessages.scrollTop = els.threadMessages.scrollHeight;
  } catch (err) {
    els.threadMessages.innerHTML = `<div class="muted" style="color:#991b1b;">${escapeHtml(
      err.message
    )}</div>`;
  }
}

const RADAR_CHECKLIST_ITEMS = [
  { id: 'li_connect', label: 'Send 10–15 LinkedIn connection requests (UK/UAE/US)' },
  { id: 'li_comments', label: 'Leave 5 helpful human comments (no links)' },
  { id: 'fb_groups', label: 'Check / join 1–2 UK or Dubai Facebook groups' },
];

const RADAR_COMMENT_STARTERS = [
  'Great point — fast replies make a huge difference, especially after hours when most buyers decide within minutes.',
  'This is one of the biggest hidden leaks for small teams. Even automating the first 2–3 FAQ replies saves hours every week.',
  'Love seeing real systems built for this instead of juggling chats in notebooks. How are you handling follow-ups right now?',
  "Totally agree. Most businesses don't need more ads — they just need to stop losing the inquiries already coming in.",
];

function getUtcDayKey() {
  return new Date().toISOString().slice(0, 10);
}

function loadRadarChecklistState(dayKey) {
  try {
    const raw = localStorage.getItem(`abduldev_radar_checklist_${dayKey}`);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveRadarChecklistState(dayKey, state) {
  try {
    localStorage.setItem(`abduldev_radar_checklist_${dayKey}`, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

function renderGrowthRadar() {
  const dayKey = getUtcDayKey();
  if (els.radarDateBadge) {
    els.radarDateBadge.textContent = `UTC: ${dayKey}`;
  }

  const state = loadRadarChecklistState(dayKey);
  const doneCount = RADAR_CHECKLIST_ITEMS.filter((item) => Boolean(state[item.id])).length;
  if (els.radarProgressText) {
    els.radarProgressText.textContent = `${doneCount} / ${RADAR_CHECKLIST_ITEMS.length} done today`;
  }

  if (els.radarChecklist) {
    els.radarChecklist.innerHTML = RADAR_CHECKLIST_ITEMS.map((item) => {
      const checked = Boolean(state[item.id]);
      return `<label class="checklist-row ${checked ? 'is-done' : ''}">
        <input type="checkbox" data-radar-check="${escapeHtml(item.id)}" ${
        checked ? 'checked' : ''
      } />
        <span>${escapeHtml(item.label)}</span>
      </label>`;
    }).join('');

    els.radarChecklist.querySelectorAll('input[data-radar-check]').forEach((input) => {
      input.addEventListener('change', () => {
        const nextState = loadRadarChecklistState(dayKey);
        nextState[input.dataset.radarCheck] = input.checked;
        saveRadarChecklistState(dayKey, nextState);
        renderGrowthRadar();
      });
    });
  }

  if (els.radarStartersBox) {
    els.radarStartersBox.innerHTML = RADAR_COMMENT_STARTERS.map(
      (text, idx) => `<div class="starter-item">
        <div class="starter-text">"${escapeHtml(text)}"</div>
        <div>
          <button type="button" class="btn btn-secondary btn-sm" data-copy-starter="${idx}">
            Copy Comment Starter
          </button>
        </div>
      </div>`
    ).join('');

    els.radarStartersBox.querySelectorAll('button[data-copy-starter]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.copyStarter);
        const text = RADAR_COMMENT_STARTERS[idx];
        if (!text) return;
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
          } else {
            const ta = document.createElement('textarea');
            ta.value = text;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
          }
          const orig = btn.textContent;
          btn.textContent = 'Copied!';
          setTimeout(() => {
            btn.textContent = orig;
          }, 1600);
        } catch {
          showToast('Copy failed — please select and copy the text manually.', true);
        }
      });
    });
  }
}

function switchTab(tab) {
  const isOverview = tab === 'overview';
  const isInbox = tab === 'inbox';
  const isRadar = tab === 'radar';

  els.tabOverviewBtn.classList.toggle('active', isOverview);
  els.tabInboxBtn.classList.toggle('active', isInbox);
  els.tabRadarBtn.classList.toggle('active', isRadar);

  els.overviewView.classList.toggle('hidden', !isOverview);
  els.inboxView.classList.toggle('hidden', !isInbox);
  els.radarView.classList.toggle('hidden', !isRadar);

  if (isInbox) {
    loadInbox().catch((e) => showToast(e.message, true));
  } else if (isRadar) {
    renderGrowthRadar();
  }
}

els.tabOverviewBtn.addEventListener('click', () => switchTab('overview'));
els.tabInboxBtn.addEventListener('click', () => switchTab('inbox'));
els.tabRadarBtn.addEventListener('click', () => switchTab('radar'));

els.setupCommentsBtn.addEventListener('click', async () => {
  els.setupCommentsBtn.disabled = true;
  els.setupCommentsBtn.textContent = 'Activating...';
  try {
    const res = await fetch('/api/comments/setup', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Setup failed');
    showToast('Comment auto-reply rules verified & active!');
    await loadInbox();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    els.setupCommentsBtn.disabled = false;
    els.setupCommentsBtn.textContent = 'Activate / Verify Rules';
  }
});

els.toggleDmAutoBtn.addEventListener('click', async () => {
  els.toggleDmAutoBtn.disabled = true;
  try {
    const res = await fetch('/api/inbox/auto-reply/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !dmAutoReplyEnabled }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Toggle failed');
    showToast(`DM Auto-Reply ${data.dmAutoReplyEnabled ? 'ENABLED' : 'PAUSED'}.`);
    await loadInbox();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    els.toggleDmAutoBtn.disabled = false;
  }
});

els.sweepDmsBtn.addEventListener('click', async () => {
  els.sweepDmsBtn.disabled = true;
  els.sweepDmsBtn.textContent = 'Checking...';
  try {
    const res = await fetch('/api/inbox/auto-reply/sweep', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Sweep failed');
    showToast(
      `Checked ${data.checked || 0} DM(s) (${data.replied || 0} replied) & ${
        data.commentsChecked || 0
      } LinkedIn post(s) (${data.commentsReplied || 0} replied).`
    );
    await loadInbox();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    els.sweepDmsBtn.disabled = false;
    els.sweepDmsBtn.textContent = 'Check DMs & LinkedIn Comments Now';
  }
});

els.refreshInboxBtn.addEventListener('click', () =>
  loadInbox().catch((e) => showToast(e.message, true))
);

els.sendManualReplyBtn.addEventListener('click', async () => {
  if (!activeConversation) return;
  const text = els.manualReplyInput.value.trim();
  if (!text) return;
  els.sendManualReplyBtn.disabled = true;
  try {
    const res = await fetch(
      `/api/inbox/conversations/${encodeURIComponent(activeConversation.id)}/reply`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: activeConversation.accountId,
          message: text,
        }),
      }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Reply failed');
    els.manualReplyInput.value = '';
    await openConversation(activeConversation);
  } catch (err) {
    showToast(err.message, true);
  } finally {
    els.sendManualReplyBtn.disabled = false;
  }
});

els.refreshBtn.addEventListener('click', () => loadDashboard().catch((e) => showToast(e.message, true)));
els.modalCloseBg.addEventListener('click', closeModal);
els.modalCloseBtn.addEventListener('click', closeModal);

loadDashboard().catch((e) => showToast(e.message, true));
