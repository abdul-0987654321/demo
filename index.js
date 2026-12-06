require('dotenv').config();

const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');

const store = require('./src/store');
const zernio = require('./src/zernio');
const openai = require('./src/openai');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/**
 * Merges updated platform status entries from Zernio while keeping stored account labels.
 */
function mergePlatformEntries(existingPlatforms = [], remotePlatforms = []) {
  const nameByKey = new Map();
  for (const item of existingPlatforms) {
    const key = `${item.platform}:${item.accountId}`;
    if (item.accountName) {
      nameByKey.set(key, item.accountName);
    }
  }

  return remotePlatforms.map((remote) => {
    const key = `${remote.platform}:${remote.accountId}`;
    return {
      ...remote,
      accountName: nameByKey.get(key) || remote.accountName || null,
    };
  });
}

function healthHandler(_req, res) {
  res.json({
    ok: true,
    configured: {
      openai: Boolean(process.env.OPENAI_API_KEY?.trim()),
      zernio: Boolean(process.env.ZERNIO_API_KEY?.trim()),
    },
  });
}

app.get('/favicon.ico', (_req, res) => res.status(204).end());
app.get('/health', healthHandler);
app.get('/api/health', healthHandler);

app.get(
  '/api/accounts',
  asyncHandler(async (_req, res) => {
    const accounts = await zernio.getAccounts();
    const relevant = accounts.filter(
      (acc) => acc.platform === 'instagram' || acc.platform === 'facebook'
    );
    res.json({ accounts: relevant, allAccountsCount: accounts.length });
  })
);

app.post(
  '/api/media/presign',
  asyncHandler(async (req, res) => {
    const { filename, contentType, size } = req.body || {};
    const presign = await zernio.createMediaPresign({
      filename,
      contentType,
      size: typeof size === 'number' ? size : undefined,
    });
    res.json(presign);
  })
);

app.post(
  '/api/captions/generate',
  asyncHandler(async (req, res) => {
    const { topic, tone, language, platforms } = req.body || {};
    const result = await openai.generateSocialCaption({
      topic,
      tone,
      language,
      platforms,
    });
    res.json(result);
  })
);

app.get(
  '/api/posts',
  asyncHandler(async (_req, res) => {
    const posts = await store.listPosts();
    res.json({ posts });
  })
);

app.post(
  '/api/posts',
  asyncHandler(async (req, res) => {
    const {
      content,
      mediaUrl,
      mediaType,
      platforms,
      publishNow,
      scheduledFor,
      timezone,
    } = req.body || {};

    if (!content || typeof content !== 'string' || !content.trim()) {
      return res.status(400).json({ error: 'Post caption cannot be empty.' });
    }

    if (!Array.isArray(platforms) || platforms.length === 0) {
      return res
        .status(400)
        .json({ error: 'Select at least one Instagram or Facebook account.' });
    }

    const sanitizedPlatforms = platforms
      .filter((p) => p && p.platform && p.accountId)
      .map((p) => ({
        platform: String(p.platform).toLowerCase(),
        accountId: String(p.accountId),
        accountName: p.accountName ? String(p.accountName) : null,
      }));

    if (sanitizedPlatforms.length === 0) {
      return res.status(400).json({ error: 'Invalid platform selection.' });
    }

    const isPublishNow = Boolean(publishNow);
    if (!isPublishNow && !scheduledFor) {
      return res
        .status(400)
        .json({ error: 'Select a schedule date & time or choose Publish Now.' });
    }

    const resolvedTimezone = (timezone && String(timezone).trim()) || 'Europe/Zurich';

    const zernioPayload = {
      content: content.trim(),
      platforms: sanitizedPlatforms.map(({ platform, accountId }) => ({
        platform,
        accountId,
      })),
      ...(mediaUrl
        ? {
            mediaItems: [
              {
                url: String(mediaUrl),
                ...(mediaType ? { type: String(mediaType) } : {}),
              },
            ],
          }
        : {}),
      ...(isPublishNow
        ? { publishNow: true }
        : { scheduledFor: String(scheduledFor), timezone: resolvedTimezone }),
    };

    const idempotencyKey = crypto.randomUUID();
    const remotePost = await zernio.createPost(zernioPayload, idempotencyKey);
    const nowIso = new Date().toISOString();

    const record = {
      id: crypto.randomUUID(),
      zernioPostId: remotePost.zernioPostId,
      content: content.trim(),
      mediaUrl: mediaUrl || null,
      mediaType: mediaType || null,
      publishMode: isPublishNow ? 'now' : 'schedule',
      scheduledFor: isPublishNow ? null : remotePost.scheduledFor || scheduledFor,
      timezone: isPublishNow ? null : resolvedTimezone,
      status: remotePost.status || (isPublishNow ? 'publishing' : 'scheduled'),
      platforms: mergePlatformEntries(sanitizedPlatforms, remotePost.platforms),
      createdAt: remotePost.createdAt || nowIso,
      updatedAt: remotePost.updatedAt || nowIso,
      lastSyncedAt: nowIso,
    };

    await store.addPost(record);
    return res.status(201).json({ post: record });
  })
);

app.post(
  '/api/posts/sync-all',
  asyncHandler(async (_req, res) => {
    const posts = await store.listPosts();
    const errors = [];
    let syncedCount = 0;

    for (const post of posts) {
      if (!post.zernioPostId) continue;
      try {
        const remote = await zernio.getPostById(post.zernioPostId);
        const nowIso = new Date().toISOString();
        await store.updatePost(post.id, (current) => ({
          ...current,
          status: remote.status || current.status,
          scheduledFor: remote.scheduledFor || current.scheduledFor,
          publishedAt: remote.publishedAt || current.publishedAt || null,
          updatedAt: remote.updatedAt || nowIso,
          lastSyncedAt: nowIso,
          platforms:
            remote.platforms.length > 0
              ? mergePlatformEntries(current.platforms, remote.platforms)
              : current.platforms,
        }));
        syncedCount += 1;
      } catch (err) {
        errors.push({
          id: post.id,
          zernioPostId: post.zernioPostId,
          message: err.message,
        });
      }
    }

    const updatedPosts = await store.listPosts();
    res.json({ posts: updatedPosts, syncedCount, errors });
  })
);

app.post(
  '/api/posts/:id/sync',
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const existing = await store.findPost(id);
    if (!existing) {
      return res.status(404).json({ error: 'Post not found in local history.' });
    }
    if (!existing.zernioPostId) {
      return res
        .status(400)
        .json({ error: 'Post does not have a Zernio post ID to sync.' });
    }

    const remote = await zernio.getPostById(existing.zernioPostId);
    const nowIso = new Date().toISOString();

    const updated = await store.updatePost(existing.id, (current) => ({
      ...current,
      status: remote.status || current.status,
      scheduledFor: remote.scheduledFor || current.scheduledFor,
      publishedAt: remote.publishedAt || current.publishedAt || null,
      updatedAt: remote.updatedAt || nowIso,
      lastSyncedAt: nowIso,
      platforms:
        remote.platforms.length > 0
          ? mergePlatformEntries(current.platforms, remote.platforms)
          : current.platforms,
    }));

    return res.json({ post: updated });
  })
);

app.use((err, _req, res, _next) => {
  const status = err.statusCode && Number.isInteger(err.statusCode) ? err.statusCode : 500;
  console.error(`[API Error ${status}]`, err.message);
  res.status(status).json({
    error: err.message || 'Internal server error',
    ...(err.details ? { details: err.details } : {}),
  });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Social Posting Studio running at http://localhost:${PORT}`);
  });
}

module.exports = app;
