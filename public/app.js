const state = {
  accounts: [],
  posts: [],
  audioPresets: [],
  media: {
    file: null,
    objectUrl: null,
    publicUrl: null,
    mediaType: null,
    uploading: false,
    isGeneratedVideo: false,
  },
  generating: false,
  submitting: false,
  syncing: false,
};

const ALLOWED_MIME_BY_EXT = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
};

const els = {
  configBanner: document.getElementById('config-banner'),
  toastArea: document.getElementById('toast-area'),
  accountPills: document.getElementById('account-pills'),
  refreshAccountsBtn: document.getElementById('refresh-accounts-btn'),

  dropzone: document.getElementById('dropzone'),
  dropzoneEmpty: document.getElementById('dropzone-empty'),
  mediaInput: document.getElementById('media-input'),
  mediaPreviewWrap: document.getElementById('media-preview-wrap'),
  previewImage: document.getElementById('preview-image'),
  previewVideo: document.getElementById('preview-video'),
  mediaFilename: document.getElementById('media-filename'),
  mediaDetails: document.getElementById('media-details'),
  clearMediaBtn: document.getElementById('clear-media-btn'),
  uploadProgressWrap: document.getElementById('upload-progress-wrap'),
  uploadStatusText: document.getElementById('upload-status-text'),
  uploadPercentText: document.getElementById('upload-percent-text'),
  uploadProgressBar: document.getElementById('upload-progress-bar'),
  convertVideoToggle: document.getElementById('convert-video-toggle'),
  voiceoverPanel: document.getElementById('voiceover-panel'),
  audioPresetSelect: document.getElementById('audio-preset-select'),
  customAudioWrap: document.getElementById('custom-audio-wrap'),
  customAudioInput: document.getElementById('custom-audio-input'),
  buildVideoBtn: document.getElementById('build-video-btn'),

  topicInput: document.getElementById('topic-input'),
  toneSelect: document.getElementById('tone-select'),
  languageSelect: document.getElementById('language-select'),
  generateCaptionBtn: document.getElementById('generate-caption-btn'),
  captionTextarea: document.getElementById('caption-textarea'),
  charCount: document.getElementById('char-count'),

  platformList: document.getElementById('platform-list'),
  tiktokSettingsPanel: document.getElementById('tiktok-settings-panel'),
  tiktokPrivacy: document.getElementById('tiktok-privacy'),
  tiktokAllowComment: document.getElementById('tiktok-allow-comment'),
  tiktokAllowDuet: document.getElementById('tiktok-allow-duet'),
  tiktokAllowStitch: document.getElementById('tiktok-allow-stitch'),
  publishModeRadios: document.querySelectorAll('input[name="publish-mode"]'),
  scheduleFields: document.getElementById('schedule-fields'),
  scheduleDatetime: document.getElementById('schedule-datetime'),
  scheduleTimezone: document.getElementById('schedule-timezone'),
  summaryMedia: document.getElementById('summary-media'),
  summaryPlatforms: document.getElementById('summary-platforms'),
  summaryDelivery: document.getElementById('summary-delivery'),
  submitPostBtn: document.getElementById('submit-post-btn'),
  liveLinksBox: document.getElementById('live-links-box'),

  syncAllBtn: document.getElementById('sync-all-btn'),
  postsTbody: document.getElementById('posts-tbody'),
};

function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `<span></span><button type="button" class="btn btn-ghost btn-sm" aria-label="Dismiss">&times;</button>`;
  toast.querySelector('span').textContent = message;
  toast.querySelector('button').addEventListener('click', () => toast.remove());
  els.toastArea.prepend(toast);

  setTimeout(() => {
    if (toast.isConnected) toast.remove();
  }, 6000);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** idx).toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function resolveMimeType(file) {
  if (file.type && Object.values(ALLOWED_MIME_BY_EXT).includes(file.type)) {
    return file.type;
  }
  const ext = file.name.split('.').pop()?.toLowerCase();
  return ext ? ALLOWED_MIME_BY_EXT[ext] || null : null;
}

function getPublishMode() {
  const checked = document.querySelector('input[name="publish-mode"]:checked');
  return checked ? checked.value : 'now';
}

function getSelectedPlatforms() {
  const checkedBoxes = els.platformList.querySelectorAll('input[type="checkbox"]:checked');
  return Array.from(checkedBoxes).map((box) => ({
    platform: box.dataset.platform,
    accountId: box.dataset.accountId,
    accountName: box.dataset.accountName,
  }));
}

function setDefaultScheduleTime() {
  const target = new Date(Date.now() + 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  const localIso = `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(
    target.getDate()
  )}T${pad(target.getHours())}:${pad(target.getMinutes())}`;
  els.scheduleDatetime.value = localIso;
}

function getPlatformTagClass(platform) {
  if (platform === 'instagram') return 'tag-instagram';
  if (platform === 'tiktok') return 'tag-tiktok';
  return 'tag-facebook';
}

function getPlatformShortCode(platform) {
  if (platform === 'instagram') return 'IG';
  if (platform === 'tiktok') return 'TT';
  return 'FB';
}

function updateSummary() {
  if (state.media.uploading) {
    els.summaryMedia.textContent = 'Uploading...';
  } else if (state.media.publicUrl) {
    els.summaryMedia.textContent =
      state.media.mediaType === 'video' ? 'Video ready' : 'Image ready';
  } else {
    els.summaryMedia.textContent = 'None';
  }

  const selected = getSelectedPlatforms();
  const hasTikTok = selected.some((s) => s.platform === 'tiktok');
  els.tiktokSettingsPanel.classList.toggle('hidden', !hasTikTok);

  els.summaryPlatforms.textContent =
    selected.length === 0
      ? '0 selected'
      : selected.map((s) => `${getPlatformShortCode(s.platform)} (${s.accountName})`).join(', ');

  const mode = getPublishMode();
  if (mode === 'now') {
    els.summaryDelivery.textContent = 'Publish immediately';
    els.submitPostBtn.textContent = state.submitting ? 'Publishing...' : 'Publish Now';
  } else {
    const dt = els.scheduleDatetime.value;
    const tz = els.scheduleTimezone.value;
    els.summaryDelivery.textContent = dt ? `${dt.replace('T', ' ')} (${tz})` : 'Pick date & time';
    els.submitPostBtn.textContent = state.submitting ? 'Scheduling...' : 'Schedule Post';
  }

  els.submitPostBtn.disabled = state.submitting || state.media.uploading;
}

function updateCharCount() {
  const len = els.captionTextarea.value.length;
  els.charCount.textContent = `${len.toLocaleString()} / 2,200 chars`;
  els.charCount.style.color = len > 2200 ? 'var(--error-text)' : '';
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

async function checkHealth() {
  try {
    const data = await apiJson('/api/health');
    const missing = [];
    if (!data.configured?.openai) missing.push('OPENAI_API_KEY');
    if (!data.configured?.zernio) missing.push('ZERNIO_API_KEY');

    if (missing.length > 0) {
      els.configBanner.innerHTML = `<strong>Setup needed:</strong> Missing ${missing
        .map((k) => `<code>${escapeHtml(k)}</code>`)
        .join(' and ')} in your <code>.env</code> file. Copy <code>.env.example</code> to <code>.env</code> and restart the server.`;
      els.configBanner.classList.remove('hidden');
    } else {
      els.configBanner.classList.add('hidden');
    }
  } catch {
    // Ignore health check errors on transient startup
  }
}

function renderAccounts(accounts) {
  if (!accounts || accounts.length === 0) {
    els.accountPills.innerHTML =
      '<span class="pill pill-disconnected"><span class="dot"></span>No IG / FB / TikTok accounts connected</span>';
    els.platformList.innerHTML =
      '<div class="empty-inline">No connected Instagram, Facebook, or TikTok accounts returned by Zernio. Connect your accounts in Zernio and click Refresh Accounts.</div>';
    updateSummary();
    return;
  }

  els.accountPills.innerHTML = accounts
    .map((acc) => {
      const isConnected = acc.status !== 'disconnected' && acc.status !== 'error';
      const label = acc.username ? `@${acc.username}` : acc.name;
      const platformLabel = getPlatformShortCode(acc.platform);
      return `<span class="pill ${isConnected ? 'pill-connected' : 'pill-disconnected'}">
        <span class="dot"></span>
        ${escapeHtml(platformLabel)}: ${escapeHtml(label)}
      </span>`;
    })
    .join('');

  els.platformList.innerHTML = accounts
    .map((acc) => {
      const label = acc.username ? `${acc.name} (@${acc.username})` : acc.name;
      const tagClass = getPlatformTagClass(acc.platform);
      return `<label class="platform-item">
        <input
          type="checkbox"
          data-platform="${escapeHtml(acc.platform)}"
          data-account-id="${escapeHtml(acc.accountId)}"
          data-account-name="${escapeHtml(label)}"
          checked
        />
        <div class="platform-info">
          <div class="platform-title">
            <span class="platform-tag ${tagClass}">${escapeHtml(acc.platform)}</span>
            <span>${escapeHtml(label)}</span>
          </div>
          <span class="hint">ID: ${escapeHtml(acc.accountId)} &middot; ${escapeHtml(acc.status)}</span>
        </div>
      </label>`;
    })
    .join('');

  els.platformList.querySelectorAll('input[type="checkbox"]').forEach((box) => {
    box.addEventListener('change', updateSummary);
  });
  updateSummary();
}

async function loadAccounts() {
  els.refreshAccountsBtn.disabled = true;
  try {
    const data = await apiJson('/api/accounts');
    state.accounts = data.accounts || [];
    renderAccounts(state.accounts);
  } catch (err) {
    els.accountPills.innerHTML = `<span class="pill pill-disconnected"><span class="dot"></span>Zernio error</span>`;
    els.platformList.innerHTML = `<div class="empty-inline">${escapeHtml(err.message)}</div>`;
  } finally {
    els.refreshAccountsBtn.disabled = false;
  }
}

function clearMedia() {
  if (state.media.objectUrl) {
    URL.revokeObjectURL(state.media.objectUrl);
  }
  state.media = {
    file: null,
    objectUrl: null,
    publicUrl: null,
    mediaType: null,
    uploading: false,
    isGeneratedVideo: false,
  };
  els.mediaInput.value = '';
  els.previewImage.src = '';
  els.previewVideo.src = '';
  els.previewImage.classList.add('hidden');
  els.previewVideo.classList.add('hidden');
  els.mediaPreviewWrap.classList.add('hidden');
  els.dropzoneEmpty.classList.remove('hidden');
  els.uploadProgressWrap.classList.add('hidden');
  els.uploadProgressBar.style.width = '0%';
  updateVoiceoverControls();
  updateSummary();
}

function updateVoiceoverControls() {
  const isEnabled = els.convertVideoToggle.checked;
  els.voiceoverPanel.classList.toggle('hidden', !isEnabled);

  const isCustomAudio = els.audioPresetSelect.value === '__custom__';
  els.customAudioWrap.classList.toggle('hidden', !isCustomAudio);

  const hasImage = Boolean(state.media.file && !state.media.file.type?.startsWith('video/') && resolveMimeType(state.media.file)?.startsWith('image/'));
  els.buildVideoBtn.disabled = !isEnabled || !hasImage || state.media.uploading;
}

async function loadAudioPresets() {
  try {
    const data = await apiJson('/api/audio-presets');
    state.audioPresets = data.presets || [];
    const options = state.audioPresets.map(
      (preset) =>
        `<option value="${escapeHtml(preset.filename)}">${escapeHtml(
          preset.label
        )} (${escapeHtml(formatBytes(preset.sizeBytes))})</option>`
    );
    options.push('<option value="__custom__">Upload custom audio file...</option>');
    els.audioPresetSelect.innerHTML = options.join('');
    if (state.audioPresets.length > 0) {
      els.convertVideoToggle.checked = true;
    }
    updateVoiceoverControls();
  } catch {
    // Keep custom audio option if presets fail to load
    updateVoiceoverControls();
  }
}

async function buildVideoFromImageAndAudio() {
  const imageFile = state.media.file;
  const imageMime = imageFile ? resolveMimeType(imageFile) : null;
  if (!imageFile || !imageMime || !imageMime.startsWith('image/')) {
    showToast('Please select a JPG or PNG image first.', 'error');
    return;
  }

  const presetValue = els.audioPresetSelect.value;
  const customAudioFile = els.customAudioInput.files?.[0];

  if (presetValue === '__custom__' && !customAudioFile) {
    showToast('Choose an audio file (MP3, M4A, WAV, or OGG) or add a preset in assets/audio.', 'error');
    els.customAudioInput.focus();
    return;
  }

  const formData = new FormData();
  formData.append('image', imageFile);
  if (presetValue === '__custom__') {
    formData.append('audio', customAudioFile);
  } else {
    formData.append('presetFilename', presetValue);
  }

  state.media.uploading = true;
  state.media.publicUrl = null;
  updateVoiceoverControls();
  updateSummary();

  els.uploadProgressWrap.classList.remove('hidden');
  els.uploadStatusText.textContent = 'Rendering 9:16 MP4 video with FFmpeg & uploading to Zernio...';
  els.uploadPercentText.textContent = 'Working...';
  els.uploadProgressBar.style.width = '65%';

  try {
    const res = await fetch('/api/media/image-to-video', {
      method: 'POST',
      body: formData,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Video conversion failed (${res.status})`);
    }

    state.media.publicUrl = data.publicUrl;
    state.media.mediaType = 'video';
    state.media.uploading = false;
    state.media.isGeneratedVideo = true;

    els.previewImage.classList.add('hidden');
    els.previewVideo.src = data.publicUrl;
    els.previewVideo.classList.remove('hidden');
    els.mediaFilename.textContent = data.filename || 'generated-video.mp4';
    els.mediaDetails.textContent = `${formatBytes(data.sizeBytes)} · video/mp4 · Audio: ${data.audioUsed}`;

    els.uploadStatusText.textContent = 'Video rendered & uploaded to Zernio CDN (ready to post)';
    els.uploadPercentText.textContent = '100%';
    els.uploadProgressBar.style.width = '100%';
    showToast('9:16 MP4 video generated and uploaded to Zernio!', 'success');
  } catch (err) {
    state.media.uploading = false;
    els.uploadStatusText.textContent = `Video failed: ${err.message}`;
    els.uploadPercentText.textContent = 'Error';
    els.uploadProgressBar.style.width = '0%';
    showToast(err.message, 'error');
  } finally {
    updateVoiceoverControls();
    updateSummary();
  }
}

function uploadFileDirectToPresignedUrl(uploadUrl, file, contentType, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', contentType);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const percent = Math.round((event.loaded / event.total) * 100);
        onProgress(percent);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error(`Direct upload failed with HTTP ${xhr.status}`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during direct media upload.'));
    xhr.send(file);
  });
}

async function handleMediaFile(file) {
  const contentType = resolveMimeType(file);
  if (!contentType) {
    showToast('Unsupported file type. Please select JPG, PNG, MP4, or MOV.', 'error');
    return;
  }

  clearMedia();

  const mediaType = contentType.startsWith('video/') ? 'video' : 'image';
  const objectUrl = URL.createObjectURL(file);

  state.media.file = file;
  state.media.objectUrl = objectUrl;
  state.media.mediaType = mediaType;
  state.media.uploading = true;

  els.dropzoneEmpty.classList.add('hidden');
  els.mediaPreviewWrap.classList.remove('hidden');
  els.mediaFilename.textContent = file.name;
  els.mediaDetails.textContent = `${formatBytes(file.size)} · ${contentType}`;

  if (mediaType === 'video') {
    els.previewVideo.src = objectUrl;
    els.previewVideo.classList.remove('hidden');
  } else {
    els.previewImage.src = objectUrl;
    els.previewImage.classList.remove('hidden');
  }

  // In Image+Voiceover mode, auto-build & upload MP4 if an audio source is already selected.
  if (mediaType === 'image' && els.convertVideoToggle.checked) {
    const hasAudioReady =
      els.audioPresetSelect.value !== '__custom__' ||
      Boolean(els.customAudioInput.files?.[0]);

    if (hasAudioReady) {
      updateVoiceoverControls();
      await buildVideoFromImageAndAudio();
      return;
    }

    state.media.uploading = false;
    els.uploadProgressWrap.classList.remove('hidden');
    els.uploadStatusText.textContent = 'Image selected — pick audio below and click "Create Video & Upload"';
    els.uploadPercentText.textContent = 'Ready';
    els.uploadProgressBar.style.width = '0%';
    updateVoiceoverControls();
    updateSummary();
    return;
  }

  els.uploadProgressWrap.classList.remove('hidden');
  els.uploadStatusText.textContent = 'Requesting Zernio presigned URL...';
  els.uploadPercentText.textContent = '0%';
  els.uploadProgressBar.style.width = '0%';
  updateVoiceoverControls();
  updateSummary();

  try {
    const presign = await apiJson('/api/media/presign', {
      method: 'POST',
      body: JSON.stringify({
        filename: file.name,
        contentType,
        size: file.size,
      }),
    });

    els.uploadStatusText.textContent = 'Uploading directly to Zernio storage...';
    await uploadFileDirectToPresignedUrl(
      presign.uploadUrl,
      file,
      contentType,
      (percent) => {
        els.uploadPercentText.textContent = `${percent}%`;
        els.uploadProgressBar.style.width = `${percent}%`;
      }
    );

    state.media.publicUrl = presign.publicUrl;
    state.media.uploading = false;
    els.uploadStatusText.textContent = 'Uploaded to Zernio CDN (ready to post)';
    els.uploadPercentText.textContent = '100%';
    els.uploadProgressBar.style.width = '100%';
    showToast('Media uploaded directly to Zernio.', 'success');
  } catch (err) {
    state.media.uploading = false;
    state.media.publicUrl = null;
    els.uploadStatusText.textContent = `Upload failed: ${err.message}`;
    showToast(err.message, 'error');
  } finally {
    updateSummary();
  }
}

async function generateCaption() {
  const topic = els.topicInput.value.trim();
  if (!topic) {
    showToast('Enter a topic or notes before generating a caption.', 'error');
    els.topicInput.focus();
    return;
  }

  const selectedPlatforms = getSelectedPlatforms().map((p) => p.platform);
  state.generating = true;
  els.generateCaptionBtn.disabled = true;
  els.generateCaptionBtn.textContent = 'Generating with ChatGPT...';

  try {
    const data = await apiJson('/api/captions/generate', {
      method: 'POST',
      body: JSON.stringify({
        topic,
        tone: els.toneSelect.value,
        language: els.languageSelect.value,
        platforms:
          selectedPlatforms.length > 0
            ? selectedPlatforms
            : ['instagram', 'facebook', 'tiktok'],
      }),
    });

    els.captionTextarea.value = data.fullText || data.caption || '';
    updateCharCount();
    showToast('Caption and hashtags generated with ChatGPT.', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    state.generating = false;
    els.generateCaptionBtn.disabled = false;
    els.generateCaptionBtn.textContent = 'Generate Caption with ChatGPT';
  }
}

async function submitPost() {
  const content = els.captionTextarea.value.trim();
  const platforms = getSelectedPlatforms();
  const mode = getPublishMode();

  if (!content) {
    showToast('Please generate or write a caption before submitting.', 'error');
    els.captionTextarea.focus();
    return;
  }

  if (platforms.length === 0) {
    showToast('Select at least one connected social account.', 'error');
    return;
  }

  if (state.media.uploading) {
    showToast('Please wait for the media upload to finish.', 'info');
    return;
  }

  if (els.convertVideoToggle.checked && state.media.file && !state.media.publicUrl) {
    showToast('Click "Create Video & Upload" first to generate your MP4 video.', 'error');
    return;
  }

  const includesTikTok = platforms.some((p) => p.platform === 'tiktok');
  if (includesTikTok && !state.media.publicUrl) {
    showToast('TikTok requires an uploaded video or image before posting.', 'error');
    return;
  }

  let scheduledFor = null;
  let timezone = null;

  if (mode === 'schedule') {
    const dtVal = els.scheduleDatetime.value;
    if (!dtVal) {
      showToast('Pick a schedule date and time.', 'error');
      els.scheduleDatetime.focus();
      return;
    }
    scheduledFor = dtVal.length === 16 ? `${dtVal}:00` : dtVal;
    timezone = els.scheduleTimezone.value || 'Europe/Zurich';
  }

  state.submitting = true;
  updateSummary();

  try {
    const payload = {
      content,
      mediaUrl: state.media.publicUrl,
      mediaType: state.media.mediaType,
      platforms,
      publishNow: mode === 'now',
      ...(mode === 'schedule' ? { scheduledFor, timezone } : {}),
      ...(includesTikTok
        ? {
            tiktokSettings: {
              privacyLevel: els.tiktokPrivacy.value,
              allowComment: els.tiktokAllowComment.checked,
              allowDuet: els.tiktokAllowDuet.checked,
              allowStitch: els.tiktokAllowStitch.checked,
            },
          }
        : {}),
    };

    const data = await apiJson('/api/posts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    state.posts.unshift(data.post);
    renderPosts(state.posts);
    renderLiveLinksBox(data.post);

    if (mode === 'now') {
      scheduleAutoSync(data.post.id);
    }

    showToast(
      mode === 'now'
        ? 'Post submitted to Zernio for immediate publishing!'
        : `Post scheduled for ${scheduledFor.replace('T', ' ')} (${timezone}).`,
      'success'
    );

    clearMedia();
    els.topicInput.value = '';
    els.captionTextarea.value = '';
    updateCharCount();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    state.submitting = false;
    updateSummary();
  }
}

function getPlatformDisplayName(platform) {
  if (platform === 'instagram') return 'Instagram';
  if (platform === 'tiktok') return 'TikTok';
  if (platform === 'facebook') return 'Facebook';
  return platform || 'Platform';
}

function renderLiveLinksBox(post) {
  if (!post || !els.liveLinksBox) return;

  const platforms = post.platforms || [];
  const urls = platforms.filter((p) => p.platformPostUrl);
  const status = (post.status || 'unknown').toLowerCase();
  const isWaiting = status === 'publishing' || (post.publishMode === 'now' && urls.length === 0 && status !== 'failed');

  els.liveLinksBox.classList.remove('hidden', 'is-pending');
  if (isWaiting) {
    els.liveLinksBox.classList.add('is-pending');
  }

  let bodyHtml = '';
  if (urls.length > 0) {
    bodyHtml = `<div class="url-list">${urls
      .map(
        (p) => `<div class="url-item">
          <a class="url-pill" href="${escapeHtml(
            p.platformPostUrl
          )}" target="_blank" rel="noopener noreferrer">Open ${escapeHtml(
          getPlatformDisplayName(p.platform)
        )} Post &#8599;</a>
          <button type="button" class="copy-link-btn" data-copy-url="${escapeHtml(
            p.platformPostUrl
          )}">Copy Link</button>
        </div>`
      )
      .join('')}</div>`;
  } else if (post.publishMode === 'schedule') {
    bodyHtml = `<div class="hint">Scheduled! Once published, click <strong>Sync / Refresh Status</strong> below to view the live link.</div>`;
  } else if (status === 'failed') {
    const errors = platforms.filter((p) => p.error).map((p) => `${p.platform}: ${p.error}`);
    bodyHtml = `<div class="error-note">${escapeHtml(
      errors.join(' | ') || 'Publishing failed on target platform.'
    )}</div>`;
  } else {
    bodyHtml = `<div class="hint">Publishing in progress... Checking automatically for the live post link.</div>`;
  }

  els.liveLinksBox.innerHTML = `<div class="live-links-title">
      <span>${
        urls.length > 0
          ? 'Live Publishing Link Ready'
          : post.publishMode === 'schedule'
          ? 'Post Scheduled'
          : 'Publishing Status'
      }</span>
      <span class="status-badge status-${escapeHtml(status)}">${escapeHtml(status)}</span>
    </div>
    ${bodyHtml}`;

  bindCopyButtons(els.liveLinksBox);
}

function scheduleAutoSync(postId) {
  const delays = [3000, 7000, 13000, 22000];
  delays.forEach((delay) => {
    setTimeout(async () => {
      const current = state.posts.find((p) => p.id === postId);
      if (!current) return;
      const hasAllUrls =
        (current.platforms || []).length > 0 &&
        current.platforms.every((p) => Boolean(p.platformPostUrl) || p.status === 'failed');
      if (hasAllUrls && current.status !== 'publishing') return;

      try {
        const data = await apiJson(`/api/posts/${encodeURIComponent(postId)}/sync`, {
          method: 'POST',
        });
        const idx = state.posts.findIndex((p) => p.id === postId);
        if (idx !== -1) {
          state.posts[idx] = data.post;
          renderPosts(state.posts);
          renderLiveLinksBox(data.post);
        }
      } catch {
        // Ignore transient background sync errors
      }
    }, delay);
  });
}

function bindCopyButtons(rootEl) {
  rootEl.querySelectorAll('.copy-link-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const url = btn.dataset.copyUrl;
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        btn.textContent = 'Copied!';
        setTimeout(() => {
          btn.textContent = 'Copy Link';
        }, 1800);
      } catch {
        showToast('Could not copy automatically. Use the Open link directly.', 'info');
      }
    });
  });
}

function formatDateDisplay(isoString) {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function renderPosts(posts) {
  if (!posts || posts.length === 0) {
    els.postsTbody.innerHTML =
      '<tr><td colspan="6" class="empty-table">No posts yet. Create your first post above!</td></tr>';
    return;
  }

  els.postsTbody.innerHTML = posts
    .map((post) => {
      const thumb = post.mediaUrl
        ? post.mediaType === 'video'
          ? '<div class="post-thumb">VIDEO</div>'
          : `<img class="post-thumb" src="${escapeHtml(post.mediaUrl)}" alt="Post media" />`
        : '<div class="post-thumb">TEXT</div>';

      const platformBadges = (post.platforms || [])
        .map((p) => {
          const tagClass = getPlatformTagClass(p.platform);
          const label = p.accountName ? `${p.platform}: ${p.accountName}` : p.platform;
          return `<div><span class="platform-tag ${tagClass}">${escapeHtml(label)}</span></div>`;
        })
        .join('');

      const timingHtml =
        post.publishMode === 'schedule' && post.scheduledFor
          ? `<div><strong>Scheduled</strong></div><div class="hint">${escapeHtml(
              formatDateDisplay(post.scheduledFor)
            )}<br/>${escapeHtml(post.timezone || 'Europe/Zurich')}</div>`
          : `<div><strong>Publish Now</strong></div><div class="hint">${escapeHtml(
              formatDateDisplay(post.createdAt)
            )}</div>`;

      const status = (post.status || 'unknown').toLowerCase();
      const statusBadge = `<span class="status-badge status-${escapeHtml(status)}">${escapeHtml(
        status
      )}</span>`;

      const urlsHtml = (post.platforms || [])
        .map((p) => {
          if (p.platformPostUrl) {
            return `<div class="url-item">
              <a class="url-pill" href="${escapeHtml(
                p.platformPostUrl
              )}" target="_blank" rel="noopener noreferrer">Open ${escapeHtml(
              getPlatformDisplayName(p.platform)
            )} &#8599;</a>
              <button type="button" class="copy-link-btn" data-copy-url="${escapeHtml(
                p.platformPostUrl
              )}">Copy</button>
            </div>`;
          }
          if (p.error) {
            return `<span class="error-note">${escapeHtml(p.platform)}: ${escapeHtml(p.error)}</span>`;
          }
          return `<span class="hint">${escapeHtml(p.platform)}: ${escapeHtml(
            p.status || 'pending'
          )}</span>`;
        })
        .join('');

      return `<tr>
        <td>
          <div class="post-cell">
            ${thumb}
            <div>
              <div class="post-snippet">${escapeHtml(post.content)}</div>
              ${
                post.mediaUrl
                  ? `<div style="margin-top:4px;"><a class="url-link" href="${escapeHtml(
                      post.mediaUrl
                    )}" target="_blank" rel="noopener noreferrer">Uploaded Media &#8599;</a></div>`
                  : ''
              }
            </div>
          </div>
        </td>
        <td><div class="url-list">${platformBadges || '—'}</div></td>
        <td>${timingHtml}</td>
        <td>
          ${statusBadge}
          ${
            post.lastSyncedAt
              ? `<div class="hint" style="margin-top:4px;">Synced ${escapeHtml(
                  formatDateDisplay(post.lastSyncedAt)
                )}</div>`
              : ''
          }
        </td>
        <td><div class="url-list">${urlsHtml || '—'}</div></td>
        <td class="col-actions">
          <button
            type="button"
            class="btn btn-secondary btn-sm sync-row-btn"
            data-post-id="${escapeHtml(post.id)}"
            ${post.zernioPostId ? '' : 'disabled'}
          >
            Sync
          </button>
        </td>
      </tr>`;
    })
    .join('');

  els.postsTbody.querySelectorAll('.sync-row-btn').forEach((btn) => {
    btn.addEventListener('click', () => syncSinglePost(btn.dataset.postId, btn));
  });
  bindCopyButtons(els.postsTbody);
}

async function loadPosts() {
  try {
    const data = await apiJson('/api/posts');
    state.posts = data.posts || [];
    renderPosts(state.posts);
  } catch (err) {
    els.postsTbody.innerHTML = `<tr><td colspan="6" class="empty-table">${escapeHtml(
      err.message
    )}</td></tr>`;
  }
}

async function syncSinglePost(postId, buttonEl) {
  if (buttonEl) {
    buttonEl.disabled = true;
    buttonEl.textContent = 'Syncing...';
  }
  try {
    const data = await apiJson(`/api/posts/${encodeURIComponent(postId)}/sync`, {
      method: 'POST',
    });
    const idx = state.posts.findIndex((p) => p.id === postId);
    if (idx !== -1) {
      state.posts[idx] = data.post;
      renderPosts(state.posts);
    }
    showToast(`Post status updated: ${data.post.status}`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
    if (buttonEl) {
      buttonEl.disabled = false;
      buttonEl.textContent = 'Sync';
    }
  }
}

async function syncAllPosts() {
  state.syncing = true;
  els.syncAllBtn.disabled = true;
  els.syncAllBtn.textContent = 'Syncing...';

  try {
    const data = await apiJson('/api/posts/sync-all', { method: 'POST' });
    state.posts = data.posts || [];
    renderPosts(state.posts);
    if (data.errors && data.errors.length > 0) {
      showToast(
        `Synced ${data.syncedCount} post(s), with ${data.errors.length} error(s).`,
        'info'
      );
    } else {
      showToast(`Synced ${data.syncedCount} post(s) from Zernio.`, 'success');
    }
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    state.syncing = false;
    els.syncAllBtn.disabled = false;
    els.syncAllBtn.textContent = 'Sync / Refresh Status';
  }
}

function bindEvents() {
  els.refreshAccountsBtn.addEventListener('click', loadAccounts);

  els.dropzone.addEventListener('click', (e) => {
    if (e.target.closest('#clear-media-btn') || e.target.closest('video')) return;
    els.mediaInput.click();
  });

  els.dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      els.mediaInput.click();
    }
  });

  els.dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    els.dropzone.classList.add('dragover');
  });

  els.dropzone.addEventListener('dragleave', () => {
    els.dropzone.classList.remove('dragover');
  });

  els.dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    els.dropzone.classList.remove('dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) handleMediaFile(file);
  });

  els.mediaInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleMediaFile(file);
  });

  els.clearMediaBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    clearMedia();
  });

  els.convertVideoToggle.addEventListener('change', updateVoiceoverControls);
  els.audioPresetSelect.addEventListener('change', updateVoiceoverControls);
  els.buildVideoBtn.addEventListener('click', buildVideoFromImageAndAudio);

  els.generateCaptionBtn.addEventListener('click', generateCaption);
  els.captionTextarea.addEventListener('input', updateCharCount);

  els.publishModeRadios.forEach((radio) => {
    radio.addEventListener('change', () => {
      const isSchedule = getPublishMode() === 'schedule';
      els.scheduleFields.classList.toggle('hidden', !isSchedule);
      updateSummary();
    });
  });

  els.scheduleDatetime.addEventListener('change', updateSummary);
  els.scheduleTimezone.addEventListener('change', updateSummary);
  els.submitPostBtn.addEventListener('click', submitPost);
  els.syncAllBtn.addEventListener('click', syncAllPosts);
}

async function init() {
  setDefaultScheduleTime();
  bindEvents();
  updateCharCount();
  updateVoiceoverControls();
  updateSummary();
  await Promise.all([checkHealth(), loadAccounts(), loadAudioPresets(), loadPosts()]);
}

init();
