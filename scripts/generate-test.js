import 'dotenv/config';
import { runAutomationSlot } from '../src/runner.js';

const hasMockFlag = process.argv.includes('--mock');

async function main() {
  if (!hasMockFlag && !process.env.OPENAI_API_KEY?.trim()) {
    console.error(
      'OPENAI_API_KEY is not set. Run with --mock to test offline:\n  npm run generate:test -- --mock'
    );
    process.exit(1);
  }

  console.log(
    `Running 1 dry-run post (${hasMockFlag ? 'MOCK copywriter' : 'OpenAI gpt-4o-mini'})...`
  );

  const report = await runAutomationSlot({
    slotLabel: 'CLI Test',
    dryRunOverride: true,
    mockOpenAI: hasMockFlag,
    advanceState: false,
  });

  console.log('--- DRY RUN RESULT ---');
  console.log(`Topic #${report.topicIndex}: ${report.topicTitle}`);
  console.log(`Media Kind: ${report.mediaKind}`);
  console.log(`Status: ${report.status}`);
  if (report.error) {
    console.error('Error:', report.error);
    process.exit(1);
  }
  console.log('Generated Slides:', report.previewImages);
  console.log('Hashtags (count=' + report.hashtags.length + '):', report.hashtags.join(' '));
  console.log('Caption:\n' + report.captionPreview);
}

main().catch((err) => {
  console.error('generate:test failed:', err.message);
  process.exit(1);
});
