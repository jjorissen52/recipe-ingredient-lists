import test from 'node:test';
import assert from 'node:assert/strict';
import { checkNote, differences } from './note-check.mjs';

// The beef stew: six steps in the Instant Pot, eight in the Dutch oven.
const pot = ['Heat oil on Saute.', 'Stir in flour.', 'Whisk in broth.', 'Add beef, potatoes and carrots.', 'Pressure cook.', 'Stir in peas.'];
const oven = ['Heat the oven.', 'Heat oil on the stove.', 'Stir in flour.', 'Whisk in broth.', 'Add beef.', 'Braise.', 'Add potatoes and carrots. Braise.', 'Stir in peas.'];
const note = { 1: 'Heat the oven first. Use the stove.', 4: 'Leave out the potatoes and carrots.', 5: 'Braise, add the vegetables, braise again.' };

test('methods with different numbers of steps are lined up by what they share', () => {
	assert.deepEqual(differences(pot, oven).map(({ main, other }) => [main, other]), [[[1], [1, 2]], [[4, 5], [5, 6, 7]]]);
	assert.deepEqual(differences(pot, pot), []);
});

test('a note has to cover every step that changes', () => {
	assert.deepEqual(checkNote(pot, oven, note).missing, []);
	const { 4: _, ...forgot } = note;
	const [found] = checkNote(pot, oven, forgot).missing;
	assert.deepEqual([found.steps, found.page_says], [[4], ['Add beef, potatoes and carrots.']]);
	assert.deepEqual(checkNote(pot, oven, forgot, { 4: 'The vegetables can go in at the start.' }).missing, []);
	assert.equal(checkNote(pot, oven, forgot, { 4: ' ' }).missing.length, 1); // a reason has to say something
});

test('where several steps become one, the wording comes back to compare', () => {
	assert.deepEqual(checkNote(pot, oven, note).compare.map((c) => [Object.keys(c.note), c.method_says.length]), [[['1'], 2], [['4', '5'], 3]]);
});

test('an extra step has to be mentioned beside where it happens', () => {
	const extra = [...pot.slice(0, 3), 'Skim the fat.', ...pot.slice(3)];
	assert.deepEqual(checkNote(pot, extra, { 1: 'x' }).missing, [{ mention_at_step: [3, 4], extra_step: ['Skim the fat.'] }]);
	assert.deepEqual(checkNote(pot, extra, { 4: 'Skim first.' }).missing, []);
	assert.deepEqual(checkNote(pot, [...pot, 'Rest.'], { 1: 'x' }).missing[0].mention_at_step, [6]);
	assert.deepEqual(checkNote(pot, pot.slice(0, 5), { 1: 'x' }).missing[0].steps, [6]); // a dropped step counts
});
