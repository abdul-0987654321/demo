const fs = require('node:fs/promises');

const ZERNIO_BASE_URL = 'https://zernio.com/api/v1';

const ALLOWED_MEDIA_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'video/mp4',
  'video/quicktime',
]);

class ZernioError extends Error {
  constructor(message, statusCode = 500, details = null) {
    super(message);
    this.name = 'ZernioError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

function getApiKey() {
  const apiKey = process.env.ZERNIO_API_KEY?.trim();
  if (!apiKey) {
    throw new ZernioError(
      'ZERNIO_API_KEY is not configured. Add it to your .env file.',
      400
    );
  }
  return apiKey;
}

/**
 * Performs an authenticated JSON request to the Zernio v1 API.
 * @param {string} endpoint
 * @param {RequestInit} [options]
 * @returns {Promise<any>}
 */
async function zernioFetch(endpoint, options = {}) {
  const apiKey = getApiKey();
  const url = `${ZERNIO_BASE_URL}${endpoint}`;

  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!response.ok) {
    let message =
      data?.message ||
      data?.error ||
      `Zernio API request failed (${response.status})`;
    if (response.status === 409) {
      message = `${message} (Zernio blocks identical caption + media on the same account within 24 hours — change the caption or media slightly.)`;
    }
    throw new ZernioError(message, response.status, data);
  }

  return data;
}

/**
 * Normalizes a Zernio account object into a consistent frontend shape.
 * @param {object} raw
 * @returns {object}
 */
function normalizeAccount(raw) {
  return {
    accountId: raw._id || raw.id || raw.accountId,
    platform: String(raw.platform || '').toLowerCase(),
    name: raw.displayName || raw.name || raw.pageName || raw.username || 'Connected Account',
    username: raw.username || raw.handle || null,
    status: raw.status || (raw.isActive === false ? 'disconnected' : 'connected'),
    avatarUrl: raw.profilePicture || raw.avatarUrl || raw.picture || null,
  };
}

/**
 * Normalizes a Zernio post payload into a consistent structure.
 * @param {object} rawResponse
 * @returns {object}
 */
function normalizePost(rawResponse) {
  const post = rawResponse?.post || rawResponse?.data || rawResponse || {};
  const rawPlatforms = Array.isArray(post.platforms) ? post.platforms : [];

  return {
    zernioPostId: post._id || post.id || null,
    status: post.status || 'unknown',
    content: post.content || '',
    scheduledFor: post.scheduledFor || null,
    timezone: post.timezone || null,
    publishedAt: post.publishedAt || null,
    createdAt: post.createdAt || null,
    updatedAt: post.updatedAt || null,
    platforms: rawPlatforms.map((entry) => ({
      platform: String(entry.platform || '').toLowerCase(),
      accountId: entry.accountId?._id || entry.accountId || null,
      status: entry.status || post.status || 'unknown',
      platformPostId: entry.platformPostId || null,
      platformPostUrl:
        entry.platformPostUrl ||
        entry.url ||
        entry.shareUrl ||
        entry.postUrl ||
        entry.permalink ||
        null,
      error: entry.error || entry.errorMessage || null,
    })),
  };
}

/**
 * Fetches connected accounts from Zernio GET /accounts.
 * @returns {Promise<Array<object>>}
 */
async function getAccounts() {
  const payload = await zernioFetch('/accounts', { method: 'GET' });
  const rawList =
    payload?.accounts ||
    payload?.data ||
    (Array.isArray(payload) ? payload : []);

  return rawList.map(normalizeAccount).filter((acc) => acc.accountId);
}

/**
 * Requests a presigned direct-upload URL from Zernio POST /media/presign.
 * @param {{ filename: string, contentType: string, size?: number }} params
 * @returns {Promise<{ uploadUrl: string, publicUrl: string, key?: string, expiresIn?: number }>}
 */
async function createMediaPresign({ filename, contentType, size }) {
  if (!filename || !contentType) {
    throw new ZernioError('filename and contentType are required.', 400);
  }

  if (!ALLOWED_MEDIA_TYPES.has(contentType)) {
    throw new ZernioError(
      `Unsupported contentType "${contentType}". Allowed: JPG, PNG, MP4, MOV.`,
      400
    );
  }

  const body = { filename, contentType };
  if (typeof size === 'number' && Number.isFinite(size) && size > 0) {
    body.size = size;
  }

  const data = await zernioFetch('/media/presign', {
    method: 'POST',
    body: JSON.stringify(body),
  });

  if (!data?.uploadUrl || !data?.publicUrl) {
    throw new ZernioError(
      'Zernio presign response missing uploadUrl or publicUrl.',
      502,
      data
    );
  }

  return {
    uploadUrl: data.uploadUrl,
    publicUrl: data.publicUrl,
    key: data.key || null,
    expiresIn: data.expiresIn || null,
  };
}

/**
 * Creates/publishes/schedules a post via Zernio POST /posts.
 * @param {object} payload
 * @param {string} [idempotencyKey]
 * @returns {Promise<object>}
 */
async function createPost(payload, idempotencyKey) {
  const data = await zernioFetch('/posts', {
    method: 'POST',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    body: JSON.stringify(payload),
  });
  return normalizePost(data);
}

/**
 * Fetches latest post status via Zernio GET /posts/{id}.
 * @param {string} postId
 * @returns {Promise<object>}
 */
async function getPostById(postId) {
  if (!postId) {
    throw new ZernioError('Post ID is required to sync status.', 400);
  }
  const data = await zernioFetch(`/posts/${encodeURIComponent(postId)}`, {
    method: 'GET',
  });
  return normalizePost(data);
}

/**
 * Uploads a local file directly to Zernio storage via presign + HTTP PUT.
 * @param {{ filePath: string, filename: string, contentType: string }} params
 * @returns {Promise<{ publicUrl: string, sizeBytes: number }>}
 */
async function uploadFileToZernio({ filePath, filename, contentType }) {
  const buffer = await fs.readFile(filePath);
  const presign = await createMediaPresign({
    filename,
    contentType,
    size: buffer.length,
  });

  const putRes = await fetch(presign.uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(buffer.length),
    },
    body: buffer,
  });

  if (!putRes.ok) {
    throw new ZernioError(
      `Direct upload to Zernio storage failed (${putRes.status}).`,
      502
    );
  }

  return {
    publicUrl: presign.publicUrl,
    sizeBytes: buffer.length,
  };
}

module.exports = {
  ALLOWED_MEDIA_TYPES,
  ZernioError,
  getAccounts,
  createMediaPresign,
  uploadFileToZernio,
  createPost,
  getPostById,
};
