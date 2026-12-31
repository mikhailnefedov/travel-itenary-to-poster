import test from 'node:test';
import assert from 'node:assert/strict';
import { setPngDpi } from '../src/core/png-dpi.js';

const PNG_SIGNATURE = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);

function makeChunk(type, payload) {
	const chunk = new Uint8Array(12 + payload.length);
	const view = new DataView(chunk.buffer);
	view.setUint32(0, payload.length);
	for (let i = 0; i < 4; i++) chunk[4 + i] = type.charCodeAt(i);
	chunk.set(payload, 8);
	// Input CRCs are not modified or checked by setPngDpi.
	return chunk;
}

function makePng(includeExistingPhys = false) {
	const ihdr = new Uint8Array(13);
	const ihdrView = new DataView(ihdr.buffer);
	ihdrView.setUint32(0, 1);
	ihdrView.setUint32(4, 1);
	ihdr[8] = 8; // bit depth
	ihdr[9] = 6; // RGBA

	const parts = [PNG_SIGNATURE, makeChunk('IHDR', ihdr)];
	if (includeExistingPhys) {
		const phys = new Uint8Array(9);
		new DataView(phys.buffer).setUint32(0, 2835);
		new DataView(phys.buffer).setUint32(4, 2835);
		phys[8] = 1;
		parts.push(makeChunk('pHYs', phys));
	}
	parts.push(makeChunk('IDAT', Uint8Array.from([1, 2, 3, 4])), makeChunk('IEND', new Uint8Array(0)));

	const total = parts.reduce((sum, part) => sum + part.length, 0);
	const png = new Uint8Array(total);
	let offset = 0;
	for (const part of parts) {
		png.set(part, offset);
		offset += part.length;
	}
	return png;
}

function parseChunks(png) {
	const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
	const chunks = [];
	let offset = 8;
	while (offset + 12 <= png.length) {
		const length = view.getUint32(offset);
		const type = String.fromCharCode(png[offset + 4], png[offset + 5], png[offset + 6], png[offset + 7]);
		chunks.push({ type, start: offset, dataStart: offset + 8, length, totalLength: length + 12 });
		offset += length + 12;
		if (type === 'IEND') break;
	}
	return chunks;
}

test('sets 300 DPI as 11811 pixels per meter immediately after IHDR with valid CRC', () => {
	const png = makePng();
	const result = setPngDpi(png, 300);
	const view = new DataView(result.buffer);
	const chunks = parseChunks(result);

	assert.deepEqual(Array.from(result.subarray(0, 8)), Array.from(PNG_SIGNATURE));
	assert.deepEqual(chunks.map(chunk => chunk.type), ['IHDR', 'pHYs', 'IDAT', 'IEND']);

	const phys = chunks[1];
	assert.equal(phys.length, 9);
	assert.equal(view.getUint32(phys.dataStart), 11811);
	assert.equal(view.getUint32(phys.dataStart + 4), 11811);
	assert.equal(result[phys.dataStart + 8], 1); // meters

	// Independently calculated with Python's zlib.crc32(b'pHYs' + struct.pack('>IIB', 11811, 11811, 1)).
	assert.equal(view.getUint32(phys.dataStart + 9), 0x78a53f76);
});

test('replaces an existing pHYs chunk instead of duplicating it', () => {
	const result = setPngDpi(makePng(true), 150);
	const view = new DataView(result.buffer);
	const chunks = parseChunks(result);
	const physChunks = chunks.filter(chunk => chunk.type === 'pHYs');

	assert.equal(physChunks.length, 1);
	assert.equal(chunks.filter(chunk => chunk.type === 'IDAT').length, 1);
	assert.equal(view.getUint32(physChunks[0].dataStart), 5906);
	assert.equal(view.getUint32(physChunks[0].dataStart + 4), 5906);
	assert.equal(view.getUint32(physChunks[0].dataStart + 9), 0x679fd252);
});

test('preserves non-pHYs chunk bytes and leaves the input unchanged', () => {
	const input = makePng(true);
	const inputCopy = input.slice();
	const result = setPngDpi(input, 300);
	const withoutPhys = (png) => {
		const parts = [png.subarray(0, 8)];
		for (const chunk of parseChunks(png)) {
			if (chunk.type !== 'pHYs') {
				parts.push(png.subarray(chunk.start, chunk.start + chunk.totalLength));
			}
		}
		return Buffer.concat(parts.map(part => Buffer.from(part)));
	};

	assert.deepEqual(input, inputCopy);
	assert.deepEqual(withoutPhys(result), withoutPhys(input));
});

test('rejects invalid PNG data and invalid DPI values', () => {
	assert.throws(() => setPngDpi(new Uint8Array(40)), /Invalid PNG/);
	assert.throws(() => setPngDpi(makePng(), 0), /DPI/);
	assert.throws(() => setPngDpi(makePng(), Number.NaN), /DPI/);
});
