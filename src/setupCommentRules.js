import 'dotenv/config';
import { ensurePublicCommentRules } from './zernio.js';

async function main() {
  const { profileId, results, activeRules } = await ensurePublicCommentRules();
  console.log('Profile ID:', profileId);
  console.log('Setup Results:', JSON.stringify(results, null, 2));
  console.log('Active Rules:', JSON.stringify(activeRules, null, 2));
}

main().catch((err) => {
  console.error('Setup comment rules failed:', err.message);
  process.exit(1);
});
