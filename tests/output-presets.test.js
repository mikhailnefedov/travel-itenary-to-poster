import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { outputPresets } from '../src/core/output-presets.js';

const allPresets = Object.values(outputPresets).flat();

test('offers exact 10x15 cm print dimensions at 300 DPI in both orientations', () => {
	// 10 cm / 2.54 * 300 = 1181.10 px -> 1181; 15 cm / 2.54 * 300 = 1771.65 px -> 1772.
	const portrait = allPresets.find(p => p.width === 1181 && p.height === 1772);
	const landscape = allPresets.find(p => p.width === 1772 && p.height === 1181);

	assert.ok(portrait, 'portrait 10x15 cm preset exists');
	assert.equal(portrait.dpi, 300);
	assert.match(portrait.name, /10 × 15 cm/);

	assert.ok(landscape, 'landscape 15x10 cm preset exists');
	assert.equal(landscape.dpi, 300);
	assert.match(landscape.name, /15 × 10 cm/);
});

test('exposes both 10x15 cm orientations as one-click main presets', () => {
	const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
	const presetButtons = Array.from(html.matchAll(/<button[^>]*class="[^"]*preset-btn[^"]*"[^>]*>/g), match => match[0]);

	assert.ok(presetButtons.some(tag => tag.includes('data-width="1181"') && tag.includes('data-height="1772"')));
	assert.ok(presetButtons.some(tag => tag.includes('data-width="1772"') && tag.includes('data-height="1181"')));
});
