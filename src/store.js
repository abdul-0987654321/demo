const fs = require('node:fs/promises');
const path = require('node:path');

const DATA_FILE = path.join(__dirname, '..', 'posts.json');

let writeQueue = Promise.resolve();

/**
 * Ensures the JSON data file exists and returns parsed posts array.
 * @returns {Promise<Array<object>>}
 */
async function readPosts() {
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    if (!raw.trim()) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if (err.code === 'ENOENT') {
      await fs.writeFile(DATA_FILE, '[]\n', 'utf8');
      return [];
    }
    throw err;
  }
}

/**
 * Persists the posts array atomically via a serialized write queue.
 * @param {Array<object>} posts
 * @returns {Promise<void>}
 */
function writePosts(posts) {
  const nextWrite = writeQueue.then(async () => {
    const tempPath = `${DATA_FILE}.tmp`;
    await fs.writeFile(tempPath, `${JSON.stringify(posts, null, 2)}\n`, 'utf8');
    await fs.rename(tempPath, DATA_FILE);
  });
  writeQueue = nextWrite.catch(() => {});
  return nextWrite;
}

/**
 * Lists all posts sorted newest-first.
 * @returns {Promise<Array<object>>}
 */
async function listPosts() {
  const posts = await readPosts();
  return posts.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

/**
 * Adds a new post record to posts.json.
 * @param {object} postRecord
 * @returns {Promise<object>}
 */
async function addPost(postRecord) {
  const posts = await readPosts();
  posts.unshift(postRecord);
  await writePosts(posts);
  return postRecord;
}

/**
 * Finds a single post by its local ID or Zernio post ID.
 * @param {string} id
 * @returns {Promise<object|null>}
 */
async function findPost(id) {
  const posts = await readPosts();
  return posts.find((p) => p.id === id || p.zernioPostId === id) || null;
}

/**
 * Updates an existing post record by local ID or Zernio post ID.
 * @param {string} id
 * @param {function(object): object} updater
 * @returns {Promise<object|null>}
 */
async function updatePost(id, updater) {
  const posts = await readPosts();
  const index = posts.findIndex((p) => p.id === id || p.zernioPostId === id);
  if (index === -1) return null;

  posts[index] = updater(posts[index]);
  await writePosts(posts);
  return posts[index];
}

module.exports = {
  listPosts,
  addPost,
  findPost,
  updatePost,
};
