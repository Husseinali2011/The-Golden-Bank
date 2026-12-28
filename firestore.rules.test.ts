import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const rules = fs.readFileSync(new URL('./firestore.rules', import.meta.url), 'utf8');

test('firestore.rules enforces default deny and rules_version 2', () => {
  assert.match(rules, /rules_version\s*=\s*'2';/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
});

test('firestore.rules covers every collection in firebase-blueprint.json', () => {
  const blueprint = JSON.parse(fs.readFileSync(new URL('./firebase-blueprint.json', import.meta.url), 'utf8'));
  const expectedSegments = [
    'match /alliances/{allianceId}',
    'match /members/{memberId}',
    'match /transactions/{transactionId}',
    'match /transferRequests/{requestId}',
    'match /supportTickets/{ticketId}',
    'match /syncLogs/{logId}',
    'match /users/{userId}',
    'match /private/{docId}',
    'match /admins/{userId}',
  ];
  assert.ok(Object.keys(blueprint.firestore).length >= 9);
  for (const seg of expectedSegments) {
    assert.ok(rules.includes(seg), `Missing rules block: ${seg}`);
  }
});

test('firestore.rules enforces verified email, Master Gate, terminal locking, and forbids apiKey shadow fields', () => {
  assert.ok(rules.includes('request.auth.token.email_verified == true'));
  assert.ok(rules.includes('isParentAllianceOwnerOrAdmin(allianceId)'));
  assert.ok(rules.includes("!(existing().status in ['completed', 'rejected', 'cancelled'])"));
  assert.ok(rules.includes("existing().status != 'resolved'"));
  assert.ok(rules.includes('data.tags.size() <= 10'));
  assert.ok(rules.includes('incoming().createdAt == request.time'));
  assert.ok(rules.includes('incoming().updatedAt == request.time'));
  assert.ok(!rules.includes("'apiKey'"));
  assert.ok(!rules.includes("'botKey'"));
});
