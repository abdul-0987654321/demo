import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

function checkFfmpeg() {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function getDurationSeconds(filePath) {
  const out = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      filePath,
    ],
    { encoding: 'utf8' }
  );
  const seconds = Number.parseFloat(out.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new Error(`Could not determine duration for ${filePath}`);
  }
  return seconds;
}

async function splitVideoInHalf(inputPath, outFirst, outSecond) {
  const duration = getDurationSeconds(inputPath);
  const midpoint = (duration / 2).toFixed(2);

  console.log(`Splitting ${inputPath} (${duration.toFixed(2)}s) at ${midpoint}s...`);
  execFileSync(
    'ffmpeg',
    ['-y', '-i', inputPath, '-t', midpoint, '-c', 'copy', outFirst],
    { stdio: 'inherit' }
  );
  execFileSync(
    'ffmpeg',
    ['-y', '-ss', midpoint, '-i', inputPath, '-c', 'copy', outSecond],
    { stdio: 'inherit' }
  );
}

async function fileExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  if (!checkFfmpeg()) {
    console.error('Error: ffmpeg / ffprobe is not installed or not in PATH.');
    console.error('Install FFmpeg first, then re-run: npm run split-clips');
    process.exit(1);
  }

  await fs.mkdir(path.resolve('clips'), { recursive: true });

  const jobs = [
    {
      input: path.resolve('assets/video1.mp4'),
      first: path.resolve('clips/clip-1.mp4'),
      second: path.resolve('clips/clip-2.mp4'),
    },
    {
      input: path.resolve('assets/video2.mp4'),
      first: path.resolve('clips/clip-3.mp4'),
      second: path.resolve('clips/clip-4.mp4'),
    },
  ];

  let processed = 0;
  for (const job of jobs) {
    if (await fileExists(job.input)) {
      await splitVideoInHalf(job.input, job.first, job.second);
      processed += 1;
    } else {
      console.warn(`Skipping missing source video: ${job.input}`);
    }
  }

  if (processed === 0) {
    console.log('Place assets/video1.mp4 and/or assets/video2.mp4 first, then run npm run split-clips.');
  } else {
    console.log(`Done! Created clips for ${processed} source video(s) inside clips/.`);
  }
}

main().catch((err) => {
  console.error('split-clips failed:', err.message);
  process.exit(1);
});
