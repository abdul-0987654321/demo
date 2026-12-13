require('dotenv').config();

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const multer = require('multer');

const store = require('./src/store');
const zernio = require('./src/zernio');
const openai = require('./src/openai');
const video = require('./src/video');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

const upload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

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

const SUPPORTED_PLATFORMS = new Set(['instagram', 'facebook', 'tiktok']);
const VALID_TIKTOK_PRIVACY = new Set([
  'PUBLIC_TO_EVERYONE',
  'MUTUAL_FOLLOW_FRIENDS',
  'FOLLOWER_OF_CREATOR',
  'SELF_ONLY',
]);

/**
 * Builds a Zernio target platform object, including required TikTok metadata.
 */
function buildZernioPlatformEntry({ platform, accountId }, { mediaType, tiktokSettings = {} }) {
  if (platform !== 'tiktok') {
    return { platform, accountId };
  }

  const rawPrivacy = String(tiktokSettings.privacyLevel || 'PUBLIC_TO_EVERYONE');
  const privacyLevel = VALID_TIKTOK_PRIVACY.has(rawPrivacy)
    ? rawPrivacy
    : 'PUBLIC_TO_EVERYONE';
  const allowComment = tiktokSettings.allowComment !== false;
  const allowDuet = tiktokSettings.allowDuet !== false;
  const allowStitch = tiktokSettings.allowStitch !== false;
  const isPhoto = mediaType === 'image';

  return {
    platform: 'tiktok',
    accountId,
    platformSpecificData: isPhoto
      ? {
          media_type: 'photo',
          photo_cover_index: 0,
          privacy_level: privacyLevel,
          allow_comment: allowComment,
          content_preview_confirmed: true,
          express_consent_given: true,
        }
      : {
          media_type: 'video',
          privacy_level: privacyLevel,
          allow_comment: allowComment,
          allow_duet: allowDuet,
          allow_stitch: allowStitch,
          content_preview_confirmed: true,
          express_consent_given: true,
        },
  };
}

app.get(
  '/api/accounts',
  asyncHandler(async (_req, res) => {
    const accounts = await zernio.getAccounts();
    const relevant = accounts.filter((acc) => SUPPORTED_PLATFORMS.has(acc.platform));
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

app.get(
  '/api/audio-presets',
  asyncHandler(async (_req, res) => {
    const presets = await video.listAudioPresets();
    res.json({ presets });
  })
);

app.post(
  '/api/media/image-to-video',
  upload.fields([
    { name: 'image', maxCount: 1 },
    { name: 'audio', maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const imageFile = req.files?.image?.[0];
    const audioFile = req.files?.audio?.[0];
    const presetFilename = req.body?.presetFilename?.trim();

    const tempFilesToDelete = [];
    if (imageFile) tempFilesToDelete.push(imageFile.path);
    if (audioFile) tempFilesToDelete.push(audioFile.path);

    try {
      if (!imageFile) {
        return res.status(400).json({ error: 'Please upload a JPG or PNG image.' });
      }

      const imageExt = path.extname(imageFile.originalname || '').toLowerCase();
      const allowedImage =
        imageFile.mimetype === 'image/jpeg' ||
        imageFile.mimetype === 'image/png' ||
        imageExt === '.jpg' ||
        imageExt === '.jpeg' ||
        imageExt === '.png';
      if (!allowedImage) {
        return res
          .status(400)
          .json({ error: 'Only JPG and PNG images can be converted to video.' });
      }

      let resolvedAudioPath = null;
      let audioLabel = null;

      if (audioFile) {
        const audioExt = path.extname(audioFile.originalname || '').toLowerCase();
        if (!video.ALLOWED_AUDIO_EXTS.has(audioExt) && !audioFile.mimetype?.startsWith('audio/')) {
          return res
            .status(400)
            .json({ error: 'Unsupported audio file. Use MP3, M4A, WAV, or OGG.' });
        }
        resolvedAudioPath = audioFile.path;
        audioLabel = audioFile.originalname || 'Custom Audio';
      } else {
        resolvedAudioPath = await video.resolveAudioPresetPath(presetFilename);
        audioLabel = presetFilename;
      }

      const outFilename = `video_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.mp4`;
      const outputPath = path.join(os.tmpdir(), outFilename);
      tempFilesToDelete.push(outputPath);

      await video.renderImageWithAudioToMp4({
        imagePath: imageFile.path,
        audioPath: resolvedAudioPath,
        outputPath,
      });

      const uploaded = await zernio.uploadFileToZernio({
        filePath: outputPath,
        filename: outFilename,
        contentType: 'video/mp4',
      });

      return res.json({
        publicUrl: uploaded.publicUrl,
        mediaType: 'video',
        filename: outFilename,
        sizeBytes: uploaded.sizeBytes,
        audioUsed: audioLabel,
      });
    } finally {
      await Promise.all(
        tempFilesToDelete.map((filePath) => fs.rm(filePath, { force: true }).catch(() => {}))
      );
    }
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
      tiktokSettings,
    } = req.body || {};

    if (!content || typeof content !== 'string' || !content.trim()) {
      return res.status(400).json({ error: 'Post caption cannot be empty.' });
    }

    if (!Array.isArray(platforms) || platforms.length === 0) {
      return res
        .status(400)
        .json({ error: 'Select at least one connected social account.' });
    }

    const sanitizedPlatforms = platforms
      .filter((p) => p && p.platform && p.accountId)
      .map((p) => ({
        platform: String(p.platform).toLowerCase(),
        accountId: String(p.accountId),
        accountName: p.accountName ? String(p.accountName) : null,
      }))
      .filter((p) => SUPPORTED_PLATFORMS.has(p.platform));

    if (sanitizedPlatforms.length === 0) {
      return res.status(400).json({ error: 'Invalid platform selection.' });
    }

    const includesTikTok = sanitizedPlatforms.some((p) => p.platform === 'tiktok');
    if (includesTikTok && !mediaUrl) {
      return res
        .status(400)
        .json({ error: 'TikTok requires an uploaded video or image.' });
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
      platforms: sanitizedPlatforms.map((entry) =>
        buildZernioPlatformEntry(entry, { mediaType, tiktokSettings })
      ),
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
  const isMulter = err instanceof multer.MulterError;
  const status = isMulter
    ? 400
    : err.statusCode && Number.isInteger(err.statusCode)
    ? err.statusCode
    : 500;
  console.error(`[API Error ${status}]`, err.message);
  res.status(status).json({
    error: isMulter && err.code === 'LIMIT_FILE_SIZE'
      ? 'File too large for server conversion (max 15 MB).'
      : err.message || 'Internal server error',
    ...(err.details ? { details: err.details } : {}),
  });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Social Posting Studio running at http://localhost:${PORT}`);
  });
}

module.exports = app;
