const assert = require('node:assert/strict');
const { test } = require('node:test');

const { reviewTaskDescription } = require('./taskDescriptionFeedback');

test('flags the fix-my-computer example and asks for useful technical details', () => {
  const result = reviewTaskDescription({
    title: 'Fix my computer',
    category: 'IT_SUPPORT',
    description: 'My computer is not working. Can someone fix it?',
  });

  assert.equal(result.isVague, true);
  assert.match(result.feedback, /too general/i);
  assert.match(result.suggestedDescription, /operating system/i);
  assert.match(result.suggestedDescription, /error message/i);
  assert.match(result.suggestedDescription, /already tried/i);
});

test('accepts a technical description that already includes concrete details', () => {
  const description =
    'My Windows 11 laptop loses Wi-Fi every 10 minutes. It started after a system update, and other devices stay connected.';

  const result = reviewTaskDescription({
    title: 'Diagnose intermittent Wi-Fi',
    category: 'IT_SUPPORT',
    description,
  });

  assert.deepEqual(result, {
    isVague: false,
    feedback: '',
    suggestedDescription: description,
  });
});

test('uses category-specific suggestions for vague repair requests', () => {
  const result = reviewTaskDescription({
    title: 'Fix my sink',
    category: 'HOME_REPAIR',
    description: 'The sink is broken. Please fix it.',
  });

  assert.equal(result.isVague, true);
  assert.match(result.suggestedDescription, /item or area/i);
  assert.match(result.suggestedDescription, /measurements or materials/i);
});

test('does not call Gemini and preserves the description when it is specific', () => {
  const description = 'Install two shelves on the living-room wall using the supplied brackets.';
  const originalFetch = global.fetch;
  global.fetch = () => {
    throw new Error('Description review must not call an external model.');
  };

  try {
    const result = reviewTaskDescription({
      title: 'Install shelves',
      category: 'HOME_REPAIR',
      description,
    });
    assert.equal(result.isVague, false);
    assert.equal(result.suggestedDescription, description);
  } finally {
    global.fetch = originalFetch;
  }
});
