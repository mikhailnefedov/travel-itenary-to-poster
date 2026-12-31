const STRICT_NUMBER_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function parseStrictNumber(value) {
	const s = String(value ?? '').trim();
	if (!s || !STRICT_NUMBER_RE.test(s)) return null;
	const n = Number(s);
	return Number.isFinite(n) ? n : null;
}

export function isValidLatLon(lat, lon) {
	return Number.isFinite(lat) && Number.isFinite(lon)
		&& lat >= -90 && lat <= 90
		&& lon >= -180 && lon <= 180;
}

function isValidLonLatPair(pair) {
	return Array.isArray(pair) && pair.length >= 2
		&& isValidLatLon(Number(pair[1]), Number(pair[0]));
}

/**
 * Normalizes an array of [lon, lat] pairs (GeoJSON order, used by state.routeGeometry).
 */
export function normalizeRouteGeometry(input) {
	if (!Array.isArray(input)) return [];
	const out = [];
	for (const item of input) {
		if (isValidLonLatPair(item)) {
			out.push([Number(item[0]), Number(item[1])]);
		}
	}
	return out;
}

function decodeXmlEntities(text) {
	return String(text)
		.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&amp;/g, '&');
}

function parseKmlCoordinateBlock(content) {
	const clean = decodeXmlEntities(content).trim();
	if (!clean) return [];

	const points = [];
	if (clean.includes(',')) {
		for (const token of clean.split(/\s+/)) {
			if (!token) continue;
			const parts = token.split(',');
			if (parts.length < 2) continue;
			const lon = parseStrictNumber(parts[0]);
			const lat = parseStrictNumber(parts[1]);
			if (lon !== null && lat !== null && isValidLatLon(lat, lon)) {
				points.push([lon, lat]);
			}
		}
	} else {
		// Lenient fallback for space-separated "lon lat" lists.
		const nums = clean.split(/\s+/).map(parseStrictNumber);
		if (nums.every(n => n !== null)) {
			for (let i = 0; i + 1 < nums.length; i += 2) {
				if (isValidLatLon(nums[i + 1], nums[i])) {
					points.push([nums[i], nums[i + 1]]);
				}
			}
		}
	}
	return points;
}

function extractKmlCoordinatesFrom(xmlChunk) {
	const points = [];
	const coordsRe = /<(?:[A-Za-z0-9_.-]+:)?coordinates(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_.-]+:)?coordinates\s*>/gi;
	let match;
	while ((match = coordsRe.exec(xmlChunk)) !== null) {
		points.push(...parseKmlCoordinateBlock(match[1]));
	}
	return points;
}

function extractKmlGxCoordsFrom(xmlChunk) {
	const points = [];
	const gxRe = /<(?:[A-Za-z0-9_.-]+:)?coord(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_.-]+:)?coord\s*>/gi;
	let match;
	while ((match = gxRe.exec(xmlChunk)) !== null) {
		const parts = decodeXmlEntities(match[1]).trim().split(/[\s,]+/);
		if (parts.length < 2) continue;
		const lon = parseStrictNumber(parts[0]);
		const lat = parseStrictNumber(parts[1]);
		if (lon !== null && lat !== null && isValidLatLon(lat, lon)) {
			points.push([lon, lat]);
		}
	}
	return points;
}

export function parseKml(text) {
	const source = String(text || '').replace(/^\uFEFF/, '');

	// 1. Prefer explicit <LineString> geometries (avoids polygon rings or stray Point placemarks).
	const lineStringBlocks = [];
	const lsRe = /<(?:[A-Za-z0-9_.-]+:)?LineString\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_.-]+:)?LineString\s*>/gi;
	let m;
	while ((m = lsRe.exec(source)) !== null) lineStringBlocks.push(m[1]);
	if (lineStringBlocks.length > 0) {
		const fromLines = lineStringBlocks.flatMap(extractKmlCoordinatesFrom);
		if (fromLines.length >= 2) return fromLines;
	}

	// 2. Google Earth <gx:Track> tracks use <gx:coord>lon lat alt</gx:coord>.
	const trackBlocks = [];
	const trackRe = /<(?:[A-Za-z0-9_.-]+:)?Track\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_.-]+:)?Track\s*>/gi;
	while ((m = trackRe.exec(source)) !== null) trackBlocks.push(m[1]);
	if (trackBlocks.length > 0) {
		const fromTracks = trackBlocks.flatMap(extractKmlGxCoordsFrom);
		if (fromTracks.length >= 2) return fromTracks;
	}

	// 3. Fallback: all <coordinates> blocks (Point placemark itineraries or bare fragments).
	const allCoords = extractKmlCoordinatesFrom(source);
	if (allCoords.length >= 2) return allCoords;

	// 4. Fallback: any <gx:coord> elements anywhere in the document.
	const allGx = extractKmlGxCoordsFrom(source);
	if (allGx.length >= 2) return allGx;

	throw new Error('No route found in KML: expected at least 2 coordinates in <LineString>, <coordinates>, or <gx:Track>.');
}

function extractXmlAttributes(attrText) {
	const attrs = {};
	const attrRe = /([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
	let m;
	while ((m = attrRe.exec(attrText)) !== null) {
		attrs[m[1].toLowerCase()] = decodeXmlEntities(m[2] !== undefined ? m[2] : m[3]);
	}
	return attrs;
}

function collectGpxTagPoints(source, tagName) {
	const re = new RegExp(`<(?:[A-Za-z0-9_.-]+:)?${tagName}\\b([^>]*)>`, 'gi');
	const points = [];
	let m;
	while ((m = re.exec(source)) !== null) {
		const attrs = extractXmlAttributes(m[1]);
		const lat = parseStrictNumber(attrs.lat);
		const lon = parseStrictNumber(attrs.lon);
		if (lat !== null && lon !== null && isValidLatLon(lat, lon)) {
			points.push([lon, lat]);
		}
	}
	return points;
}

export function parseGpx(text) {
	const source = String(text || '').replace(/^\uFEFF/, '');
	for (const tag of ['trkpt', 'rtept', 'wpt']) {
		const points = collectGpxTagPoints(source, tag);
		if (points.length >= 2) return points;
	}
	throw new Error('No route found in GPX: expected at least 2 <trkpt> or <rtept> points.');
}

function positionsFromGeoJsonCoords(coords) {
	if (!Array.isArray(coords)) return [];
	const out = [];
	for (const c of coords) {
		if (Array.isArray(c) && c.length >= 2) {
			const lon = parseStrictNumber(c[0]);
			const lat = parseStrictNumber(c[1]);
			if (lon !== null && lat !== null && isValidLatLon(lat, lon)) {
				out.push([lon, lat]);
			}
		}
	}
	return out;
}

function geoJsonGeometryPoints(geometry) {
	if (!geometry || typeof geometry !== 'object') return [];
	switch (geometry.type) {
		case 'LineString':
			return positionsFromGeoJsonCoords(geometry.coordinates);
		case 'MultiLineString':
			return Array.isArray(geometry.coordinates)
				? geometry.coordinates.flatMap(line => positionsFromGeoJsonCoords(line))
				: [];
		case 'Point':
			return positionsFromGeoJsonCoords([geometry.coordinates]);
		case 'MultiPoint':
			return positionsFromGeoJsonCoords(geometry.coordinates);
		case 'GeometryCollection':
			return Array.isArray(geometry.geometries)
				? geometry.geometries.flatMap(g => geoJsonGeometryPoints(g))
				: [];
		default:
			return [];
	}
}

function pointsFromPlainArray(arr) {
	const out = [];
	const visit = (entry) => {
		if (Array.isArray(entry)) {
			if (entry.length >= 2 && !Array.isArray(entry[0]) && typeof entry[0] !== 'object') {
				const lat = parseStrictNumber(entry[0]);
				const lon = parseStrictNumber(entry[1]);
				if (lat !== null && lon !== null && isValidLatLon(lat, lon)) {
					out.push([lon, lat]);
				}
			} else {
				entry.forEach(visit);
			}
			return;
		}
		if (entry && typeof entry === 'object') {
			const lat = parseStrictNumber(entry.lat ?? entry.latitude);
			const lon = parseStrictNumber(entry.lon ?? entry.lng ?? entry.longitude);
			if (lat !== null && lon !== null && isValidLatLon(lat, lon)) {
				out.push([lon, lat]);
			}
		}
	};
	arr.forEach(visit);
	return out;
}

export function parseGeoJsonData(data) {
	if (Array.isArray(data)) {
		const points = pointsFromPlainArray(data);
		if (points.length < 2) {
			throw new Error('JSON array needs at least 2 valid [lat, lon] coordinate pairs.');
		}
		return points;
	}

	if (!data || typeof data !== 'object') {
		throw new Error('Invalid GeoJSON: expected an object or a list of [lat, lon] pairs.');
	}

	let points = [];
	if (data.type === 'FeatureCollection' && Array.isArray(data.features)) {
		points = data.features.flatMap(f => geoJsonGeometryPoints(f && f.geometry));
	} else if (data.type === 'Feature') {
		points = geoJsonGeometryPoints(data.geometry);
	} else {
		points = geoJsonGeometryPoints(data);
	}

	if (points.length < 2) {
		throw new Error('No route found in GeoJSON: expected a LineString or MultiLineString with at least 2 positions ([lon, lat]).');
	}
	return points;
}

function parseCoordinateToken(token) {
	const clean = String(token || '').trim().replace(/^["']+|["']+$/g, '');
	const m = clean.match(/^([NSEW])?([+-]?(?:\d+(?:\.\d*)?|\.\d+))([NSEW])?$/i);
	if (!m) return null;
	let value = parseFloat(m[2]);
	const hem = (m[1] || m[3] || '').toUpperCase();
	if (hem === 'S' || hem === 'W') value = -Math.abs(value);
	else if (hem === 'N' || hem === 'E') value = Math.abs(value);
	return { value, hem };
}

export function parsePlainTextCoordinates(text) {
	const points = [];
	const lines = String(text || '').split(/\r?\n|;/);

	for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
		let line = lines[lineIndex].trim();
		if (!line || line.startsWith('#') || line.startsWith('//') || line.startsWith('!')) continue;
		line = line.replace(/^\d+[.)]\s+/, '').replace(/°/g, '');

		const rawTokens = line.replace(/[\[\](){}]/g, ' ').split(/[\s,|]+/).filter(Boolean);
		const tokens = [];
		for (const t of rawTokens) {
			if (/^[NSEW]$/i.test(t) && tokens.length > 0) tokens[tokens.length - 1] += t;
			else tokens.push(t);
		}
		const parsed = tokens.map(parseCoordinateToken).filter(Boolean);
		if (parsed.length === 0) continue; // e.g. "lat, lon" header line

		const latHem = parsed.find(p => p.hem === 'N' || p.hem === 'S');
		const lonHem = parsed.find(p => p.hem === 'E' || p.hem === 'W');
		const pairs = [];
		if (latHem && lonHem) {
			pairs.push([latHem.value, lonHem.value]);
		} else {
			if (parsed.length % 2 !== 0) {
				throw new Error(`Line ${lineIndex + 1} has an odd number of values: "${lines[lineIndex].trim()}". Use "lat, lon" per line.`);
			}
			const values = parsed.map(p => p.value);
			for (let i = 0; i + 1 < values.length; i += 2) {
				pairs.push([values[i], values[i + 1]]);
			}
		}

		for (const [lat, lon] of pairs) {
			if (!isValidLatLon(lat, lon)) {
				throw new Error(`Invalid coordinate on line ${lineIndex + 1}: "${lat}, ${lon}" is outside valid lat (−90..90) / lon (−180..180) range. Pasted pairs should be lat, lon.`);
			}
			points.push([lon, lat]);
		}
	}

	if (points.length < 2) {
		throw new Error('Need at least 2 coordinate pairs in "lat, lon" format (one pair per line).');
	}
	return points;
}

/**
 * Parses KML, GPX, GeoJSON (or JSON [lat, lon] lists), or pasted "lat, lon" text.
 * Returns { points: [[lon, lat], ...], format } with points in exact input order.
 */
export function parseRouteInput(text, filename = '') {
	const raw = String(text ?? '').replace(/^\uFEFF/, '').trim();
	if (!raw) throw new Error('No coordinate data provided.');

	const extMatch = String(filename).match(/\.([A-Za-z0-9]+)$/);
	const ext = extMatch ? extMatch[1].toLowerCase() : '';

	if (ext === 'kml') return { points: parseKml(raw), format: 'kml' };
	if (ext === 'gpx') return { points: parseGpx(raw), format: 'gpx' };
	if (ext === 'geojson' || ext === 'json') {
		let data;
		try {
			data = JSON.parse(raw);
		} catch {
			throw new Error('Could not parse GeoJSON: invalid JSON syntax.');
		}
		return { points: parseGeoJsonData(data), format: 'geojson' };
	}

	if (raw.startsWith('<')) {
		const isGpx = /<\s*(?:[A-Za-z0-9_.-]+:)?gpx[\s>]/i.test(raw) || /<\s*(?:[A-Za-z0-9_.-]+:)?(?:trkpt|rtept)\b/i.test(raw);
		if (isGpx) {
			try {
				return { points: parseGpx(raw), format: 'gpx' };
			} catch {
				return { points: parseKml(raw), format: 'kml' };
			}
		}
		try {
			return { points: parseKml(raw), format: 'kml' };
		} catch {
			return { points: parseGpx(raw), format: 'gpx' };
		}
	}

	if (raw.startsWith('{') || raw.startsWith('[')) {
		try {
			const data = JSON.parse(raw);
			return { points: parseGeoJsonData(data), format: 'geojson' };
		} catch (err) {
			// Lines like "[51.2, 4.4]\n[50.8, 4.3]" are not valid JSON, but valid text pairs.
			try {
				return { points: parsePlainTextCoordinates(raw), format: 'text' };
			} catch {
				throw err;
			}
		}
	}

	return { points: parsePlainTextCoordinates(raw), format: 'text' };
}

export function getRouteBounds(points) {
	const coords = normalizeRouteGeometry(points);
	if (coords.length === 0) return null;

	let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
	for (const [lon, lat] of coords) {
		if (lat < minLat) minLat = lat;
		if (lat > maxLat) maxLat = lat;
		if (lon < minLon) minLon = lon;
		if (lon > maxLon) maxLon = lon;
	}
	return {
		minLat, maxLat, minLon, maxLon,
		centerLat: (minLat + maxLat) / 2,
		centerLon: (minLon + maxLon) / 2,
		lonSpan: maxLon - minLon,
		latSpan: maxLat - minLat,
	};
}

export function formatRouteCoordinatesForInput(points, maxPoints = 2000) {
	const coords = normalizeRouteGeometry(points);
	if (coords.length === 0 || coords.length > maxPoints) return '';
	return coords
		.map(([lon, lat]) => `${Number(lat.toFixed(6))}, ${Number(lon.toFixed(6))}`)
		.join('\n');
}
