import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESENTER_MESSAGES, presenterText } from '../experiments/scripts/presenter-locales.js';
import { ANNOTATION_LABELS } from '../experiments/scripts/presenter-annotations.js';
import { PRESENTER_HOST_MESSAGES } from '../experiments/scripts/presenter-host.js';
import { PRESENTER_MESSAGES as SHARED_MESSAGES, presenterText as sharedText } from '../assets/js/presenter/messages.js';

test('presenter controls, connection errors and annotation tools have the same messages in all three languages', () => {
  for (const messages of [PRESENTER_MESSAGES, SHARED_MESSAGES, ANNOTATION_LABELS, PRESENTER_HOST_MESSAGES]) {
    const keys = Object.keys(messages['pt-BR']).sort();
    for (const lang of ['pt-BR', 'en', 'es']) {
      assert.deepEqual(Object.keys(messages[lang]).sort(), keys);
      for (const [key, value] of Object.entries(messages[lang])) {
        const texts = Array.isArray(value) ? value : [value];
        for (const item of texts) assert.ok(typeof item === 'string' && item.trim(), `${lang}.${key}`);
      }
    }
  }
  assert.equal(presenterText('unknown', 'waiting'), PRESENTER_MESSAGES.en.waiting);
  assert.equal(sharedText('unknown', 'waiting'), SHARED_MESSAGES.en.waiting);
  for (const lang of ['pt-BR', 'en', 'es']) assert.equal(ANNOTATION_LABELS[lang].colors.length, 7);
});
