import test from 'node:test';
import assert from 'node:assert/strict';
import {
	normalizeMarkers,
	createMarker,
	normalizeLabelText,
	normalizeMarkerLabelSize,
	findOpenMarkerPosition,
	getMarkerLabelMetrics,
	getLabelCanvasBox,
	getMarkerThemeColors,
	toCssRgba,
	hasMarkerLabel,
	MAX_MARKER_LABEL_LENGTH,
	DEFAULT_MARKER_LABEL_SIZE,
} from '../src/core/marker-labels.js';

test('normalizeMarkers upgrades legacy markers and preserves labelOnly/text', () => {
	const out = normalizeMarkers([
		{ lat: 51.2194, lon: 4.4025 },
		{ id: 'keep-me', lat: 50.8503, lon: 4.3517, label: '21.12 Antwerpen', labelOnly: true },
		{ lat: 'not-a-number', lon: 4 },
		{ lat: 95, lon: 4 },
	]);

	assert.equal(out.length, 2);
	assert.equal(out[0].label, '');
	assert.equal(out[0].labelOnly, false);
	assert.ok(out[0].id);

	assert.deepEqual(out[1], {
		id: 'keep-me',
		lat: 50.8503,
		lon: 4.3517,
		label: '21.12 Antwerpen',
		labelOnly: true,
	});
});

test('normalizeMarkers deduplicates ids and never strips special characters as HTML', () => {
	const out = normalizeMarkers([
		{ id: 'same', lat: 1, lon: 1, label: '<img src=x onerror=alert(1)> & "quote"' },
		{ id: 'same', lat: 2, lon: 2 },
	]);
	assert.equal(out.length, 2);
	assert.notEqual(out[0].id, out[1].id);
	assert.equal(out[0].id, 'same');
	assert.equal(out[0].label, '<img src=x onerror=alert(1)> & "quote"');
});

test('label text normalization flattens line breaks and caps length without trimming typed spaces', () => {
	assert.equal(normalizeLabelText('21.12 '), '21.12 ');
	assert.equal(normalizeLabelText('Line 1\nLine 2'), 'Line 1 Line 2');
	assert.equal(normalizeLabelText(null), '');
	assert.equal(normalizeLabelText('x'.repeat(300)).length, MAX_MARKER_LABEL_LENGTH);
	assert.equal(hasMarkerLabel({ label: '   ' }), false);
	assert.equal(hasMarkerLabel({ label: '21.12' }), true);
	assert.equal(hasMarkerLabel({ label: '' }), false);
});

test('normalizeMarkerLabelSize clamps to supported bounds and falls back on invalid input', () => {
	assert.equal(normalizeMarkerLabelSize(undefined), DEFAULT_MARKER_LABEL_SIZE);
	assert.equal(normalizeMarkerLabelSize('abc'), DEFAULT_MARKER_LABEL_SIZE);
	assert.equal(normalizeMarkerLabelSize(1), 12);
	assert.equal(normalizeMarkerLabelSize(500), 72);
	assert.equal(normalizeMarkerLabelSize(30), 30);
});

test('findOpenMarkerPosition avoids stacking new markers on an occupied center', () => {
	const existing = [{ lat: 51.2, lon: 4.4 }];
	const p = findOpenMarkerPosition(51.2, 4.4, existing);
	assert.ok(Math.abs(p.lat - 51.2) > 0.0005 || Math.abs(p.lon - 4.4) > 0.0005);
	assert.deepEqual(findOpenMarkerPosition(51.2, 4.4, []), { lat: 51.2, lon: 4.4 });
});

test('getLabelCanvasBox centers label-only text on the point and offsets icon labels beside the icon', () => {
	const stateBase = { markerIcon: 'pin', markerSize: 1, markerLabelSize: 28 };

	const labelOnlyMarker = createMarker(51.2, 4.4, { labelOnly: true, label: '21.12 Antwerpen' });
	const mOnly = getMarkerLabelMetrics(labelOnlyMarker, stateBase);
	assert.equal(mOnly.labelOnly, true);
	assert.equal(mOnly.labelCenterY, 0);
	assert.ok(mOnly.domTransform.includes('translateX(-50%)'));

	// Canvas callers measure text at the scaled font size, so textWidth scales with scaleFactor.
	const boxOnly = getLabelCanvasBox(mOnly, 400, 500, 400, 2);
	assert.equal(boxOnly.textX, 500);
	assert.equal(boxOnly.textY, 400);
	assert.ok(Math.abs((boxOnly.boxLeft + boxOnly.boxWidth / 2) - 500) < 1e-6);
	// Scale factor doubles all dimensions and offsets
	const boxOnly1 = getLabelCanvasBox(mOnly, 200, 500, 400, 1);
	assert.ok(Math.abs(boxOnly.boxWidth - boxOnly1.boxWidth * 2) < 1e-6);
	assert.ok(Math.abs(boxOnly.boxHeight - boxOnly1.boxHeight * 2) < 1e-6);

	const pinMarker = createMarker(51.2, 4.4, { label: 'Pin label', labelOnly: false });
	const mPin = getMarkerLabelMetrics(pinMarker, stateBase);
	assert.equal(mPin.labelOnly, false);
	assert.ok(mPin.labelCenterY < 0, 'pin label should align with pin head above tip');
	const boxPin = getLabelCanvasBox(mPin, 100, 500, 400, 1);
	assert.ok(boxPin.boxLeft > 500 + mPin.size / 2, 'label pill starts to the right of icon');

	// Non-pin icon centers label vertically
	const circleMarker = createMarker(51.2, 4.4, { label: 'Dot', labelOnly: false });
	const mCircle = getMarkerLabelMetrics(circleMarker, { ...stateBase, markerIcon: 'circle' });
	assert.equal(mCircle.labelCenterY, 0);
});

test('getMarkerThemeColors returns legible theme-aware text and pill colors', () => {
	const darkStd = { textColor: '#ffffff', background: '#111111', route: '#F97316' };
	const cyber = { text: '#D1FAE5', bg: '#064E3B', route: '#EF4444' };

	const stdColors = getMarkerThemeColors({ renderMode: 'tile' }, darkStd, cyber);
	assert.equal(stdColors.labelTextColor, '#ffffff');
	assert.equal(stdColors.iconColor, '#F97316');
	assert.ok(stdColors.pillBg.startsWith('rgba(17, 17, 17,'));

	const artColors = getMarkerThemeColors({ renderMode: 'artistic' }, darkStd, cyber);
	assert.equal(artColors.labelTextColor, '#D1FAE5');
	assert.equal(artColors.iconColor, '#EF4444');
	assert.ok(artColors.pillBg.startsWith('rgba(6, 78, 59,'));

	assert.equal(toCssRgba('#fff', 0.5), 'rgba(255, 255, 255, 0.5)');
	assert.equal(toCssRgba('rgba(10, 20, 30, 0.8)', 0.9), 'rgba(10, 20, 30, 0.9)');
});
