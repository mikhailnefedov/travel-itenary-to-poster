const PNG_SIGNATURE = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
const PHYS_TYPE_BYTES = Uint8Array.from([112, 72, 89, 115]); // "pHYs"
const METERS_PER_INCH = 0.0254;

function crc32(bytes) {
	let crc = 0xffffffff;
	for (let i = 0; i < bytes.length; i++) {
		crc ^= bytes[i];
		for (let bit = 0; bit < 8; bit++) {
			crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
		}
	}
	return (crc ^ 0xffffffff) >>> 0;
}

function readChunkType(bytes, offset) {
	return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
}

function createPhysChunk(pixelsPerMeter) {
	const chunk = new Uint8Array(21);
	const view = new DataView(chunk.buffer);
	view.setUint32(0, 9); // 9-byte payload
	chunk.set(PHYS_TYPE_BYTES, 4);
	view.setUint32(8, pixelsPerMeter);
	view.setUint32(12, pixelsPerMeter);
	chunk[16] = 1; // unit: meter
	view.setUint32(17, crc32(chunk.subarray(4, 17)));
	return chunk;
}

/**
 * Returns a new PNG byte array with its physical resolution (pHYs) set to `dpi`.
 * Any existing pHYs chunks are replaced and all other chunks are left untouched.
 */
export function setPngDpi(pngData, dpi = 300) {
	const bytes = pngData instanceof Uint8Array ? pngData : new Uint8Array(pngData);
	if (bytes.byteLength < 33 || !PNG_SIGNATURE.every((value, index) => bytes[index] === value)) {
		throw new Error('Invalid PNG data');
	}

	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const pixelsPerMeter = Math.round(dpi / METERS_PER_INCH);
	if (!Number.isFinite(dpi) || dpi <= 0 || pixelsPerMeter < 1 || pixelsPerMeter > 0xffffffff) {
		throw new RangeError('DPI must resolve to a positive 32-bit pixels-per-meter value');
	}

	const physChunk = createPhysChunk(pixelsPerMeter);
	const chunks = [];
	let offset = 8;
	let inserted = false;

	while (offset + 12 <= bytes.byteLength) {
		const length = view.getUint32(offset);
		const end = offset + 12 + length;
		if (end > bytes.byteLength) throw new Error('Invalid PNG chunk length');

		const type = readChunkType(bytes, offset + 4);
		if (type === 'IHDR') {
			if (inserted || offset !== 8 || length !== 13) throw new Error('Invalid PNG header');
			chunks.push(bytes.subarray(offset, end), physChunk);
			inserted = true;
		} else if (type !== 'pHYs') {
			chunks.push(bytes.subarray(offset, end));
		}

		offset = end;
		if (type === 'IEND') break;
	}

	if (!inserted) throw new Error('PNG is missing its IHDR header');

	const totalLength = PNG_SIGNATURE.length + chunks.reduce((sum, chunk) => sum + chunk.length, 0);
	const result = new Uint8Array(totalLength);
	result.set(PNG_SIGNATURE, 0);

	let writeOffset = PNG_SIGNATURE.length;
	for (const chunk of chunks) {
		result.set(chunk, writeOffset);
		writeOffset += chunk.length;
	}

	return result;
}

export function canvasToPngBlobWithDpi(canvas, dpi = 300) {
	return new Promise((resolve, reject) => {
		canvas.toBlob((blob) => {
			if (!blob) {
				reject(new Error('Failed to encode PNG'));
				return;
			}
			blob.arrayBuffer().then((buffer) => {
				const bytes = setPngDpi(new Uint8Array(buffer), dpi);
				resolve(new Blob([bytes], { type: 'image/png' }));
			}, reject);
		}, 'image/png');
	});
}
