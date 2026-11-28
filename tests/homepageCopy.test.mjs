import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const files = [
  'website/app/(marketing)/page.tsx',
  'website/components/SiteHeader.tsx',
  'website/components/SiteFooter.tsx',
  'website/components/marketing/ProductDemo.tsx',
  'website/components/marketing/EarlyAccessForm.tsx',
];

const source = files.map(file => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')).join('\n');

test('the public homepage states the workforce headline and navigation', () => {
  assert.match(source, /Your AI workforce\./);
  assert.match(source, /One headquarters\./);
  assert.match(source, /Connect your agents\. Coordinate their work\. Monitor their performance\./);
  assert.match(source, /Mission control for the AI workforce/);
  assert.match(source, /Request early access/);
  assert.match(source, /Explore the product/);
  for (const label of ['Product', 'Platform', 'Capabilities', 'Solutions', 'Integrations', 'Sign in']) {
    assert.match(source, new RegExp(label));
  }
  assert.doesNotMatch(source, /How it works/);
});

test('the public homepage does not keep the retired mobile offer', () => {
  assert.doesNotMatch(source, /TestFlight/);
  assert.doesNotMatch(source, /\$12/);
  assert.doesNotMatch(source, /chat messages/);
  assert.doesNotMatch(source, /Import from Telegram/);
  assert.doesNotMatch(source, /private beta/i);
  assert.doesNotMatch(source, /persistent memory/i);
});

test('the product demonstration is labeled as sample data', () => {
  assert.match(source, /Demonstration · sample data · not live activity/);
  assert.match(source, /not live agent activity|not a live agent/i);
});
