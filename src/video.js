const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const ffmpegPath = require('ffmpeg-static');

const AUDIO_DIR = path.join(__dirname, '..', 'assets', 'audio');
const ALLOWED_AUDIO_EXTS = new Set(['.mp3', '.m4a', '.wav', '.ogg', '.aac']);
const MAX_VIDEO_SECONDS = 60;
const FFMPEG_TIMEOUT_MS = 90_000;

let encodeQueue = Promise.resolve();

class VideoError extends Error {
  constructor(message, statusCode = 500) {
    super(message);
    this.name = 'VideoError';
    this.statusCode = statusCode;
  }
}

function formatPresetLabel(filename) {
  const base = path.basename(filename, path.extname(filename));
  return base
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

/**
 * Lists pre-configured audio voiceover files in assets/audio/.
 * @returns {Promise<Array<{ filename: string, label: string, sizeBytes: number }>>}
 */
async function listAudioPresets() {
  try {
    const entries = await fs.readdir(AUDIO_DIR, { withFileTypes: true });
    const presets = [];

    for (const entry of entries) {
      if (!entry.isFile() || entry.name.startsWith('.')) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_AUDIO_EXTS.has(ext)) continue;

      const stat = await fs.stat(path.join(AUDIO_DIR, entry.name));
      presets.push({
        filename: entry.name,
        label: formatPresetLabel(entry.name),
        sizeBytes: stat.size,
      });
    }

    return presets.sort((a, b) => a.label.localeCompare(b.label));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

/**
 * Safely resolves an audio preset filename inside assets/audio/.
 * @param {string} filename
 * @returns {Promise<string>}
 */
async function resolveAudioPresetPath(filename) {
  if (!filename || typeof filename !== 'string') {
    throw new VideoError('Select an audio preset or upload an audio file.', 400);
  }
  const cleanName = path.basename(filename);
  if (cleanName !== filename) {
    throw new VideoError('Invalid audio preset filename.', 400);
  }
  const ext = path.extname(cleanName).toLowerCase();
  if (!ALLOWED_AUDIO_EXTS.has(ext)) {
    throw new VideoError('Unsupported preset audio file extension.', 400);
  }

  const fullPath = path.join(AUDIO_DIR, cleanName);
  try {
    const stat = await fs.stat(fullPath);
    if (!stat.isFile()) {
      throw new VideoError(`Audio preset "${cleanName}" not found.`, 404);
    }
    return fullPath;
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new VideoError(`Audio preset "${cleanName}" not found.`, 404);
    }
    throw err;
  }
}

/**
 * Runs FFmpeg once in a serialized queue so memory stays bounded on small servers.
 * Outputs a vertical 720x1280 H.264 + AAC MP4 matching the audio length (capped at 60s).
 * @param {{ imagePath: string, audioPath: string, outputPath: string }} params
 * @returns {Promise<void>}
 */
function renderImageWithAudioToMp4({ imagePath, audioPath, outputPath }) {
  const runTask = () =>
    new Promise((resolve, reject) => {
      if (!ffmpegPath) {
        return reject(new VideoError('FFmpeg binary is not available.', 500));
      }

      const args = [
        '-y',
        '-loop',
        '1',
        '-framerate',
        '2',
        '-i',
        imagePath,
        '-i',
        audioPath,
        '-vf',
        'scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2:black,setsar=1,format=yuv420p',
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-c:v',
        'libx264',
        '-tune',
        'stillimage',
        '-preset',
        'ultrafast',
        '-crf',
        '26',
        '-r',
        '24',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-ar',
        '44100',
        '-t',
        String(MAX_VIDEO_SECONDS),
        '-shortest',
        '-movflags',
        '+faststart',
        outputPath,
      ];

      const proc = spawn(ffmpegPath, args, {
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe'],
      });

      let stderrTail = '';
      proc.stderr.on('data', (chunk) => {
        stderrTail = (stderrTail + chunk.toString()).slice(-2000);
      });

      const timer = setTimeout(() => {
        proc.kill('SIGKILL');
        reject(new VideoError('Video rendering timed out.', 504));
      }, FFMPEG_TIMEOUT_MS);

      proc.on('error', (err) => {
        clearTimeout(timer);
        reject(new VideoError(`Failed to start FFmpeg: ${err.message}`, 500));
      });

      proc.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) {
          resolve();
        } else {
          reject(
            new VideoError(
              `FFmpeg failed (exit ${code}): ${stderrTail.trim().split('\n').slice(-2).join(' ')}`,
              500
            )
          );
        }
      });
    });

  const queued = encodeQueue.then(runTask);
  encodeQueue = queued.catch(() => {});
  return queued;
}

module.exports = {
  AUDIO_DIR,
  ALLOWED_AUDIO_EXTS,
  VideoError,
  listAudioPresets,
  resolveAudioPresetPath,
  renderImageWithAudioToMp4,
};
