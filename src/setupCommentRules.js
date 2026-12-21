import 'dotenv/config';
import { createCommentAutomation, resolveConnectedTargets } from './zernio.js';

const TRIGGER_KEYWORDS = ['BOT', 'POST', 'yes', 'interested', 'need', 'price', 'demo'];

async function main() {
  const { fbAccountId, liAccountId, profileId } =
    await resolveConnectedTargets({ forceRefresh: true });

  if (!fbAccountId && !liAccountId) {
    throw new Error(
      'No connected Facebook or LinkedIn accounts found. Check ZERNIO_API_KEY.'
    );
  }
  if (!profileId) {
    throw new Error(
      'ZERNIO_PROFILE_ID could not be resolved from Zernio accounts.'
    );
  }

  if (fbAccountId) {
    const fbRes = await createCommentAutomation({
      profileId,
      accountId: fbAccountId,
      name: 'Abdul Dev Facebook Public Reply',
      keywords: TRIGGER_KEYWORDS,
      commentReply: 'Here you can check the demos and contact me: https://abduldev.tech',
    });
    console.log('Facebook public comment automation created:', JSON.stringify(fbRes));
  } else {
    console.log('Skipping Facebook rule: not connected.');
  }

  if (liAccountId) {
    const liRes = await createCommentAutomation({
      profileId,
      accountId: liAccountId,
      name: 'Abdul Dev LinkedIn Public Reply',
      keywords: TRIGGER_KEYWORDS,
      commentReply: 'Here you can check the demos and contact me: https://abduldev.tech',
    });
    console.log('LinkedIn public comment automation created:', JSON.stringify(liRes));
  } else {
    console.log('Skipping LinkedIn rule: not connected.');
  }
}

main().catch((err) => {
  console.error('Setup comment rules failed:', err.message);
  process.exit(1);
});
