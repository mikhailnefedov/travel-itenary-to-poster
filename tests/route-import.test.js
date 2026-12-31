import test from 'node:test';
import assert from 'node:assert/strict';
import {
	parseKml,
	parseGpx,
	parseGeoJsonData,
	parsePlainTextCoordinates,
	parseRouteInput,
	getRouteBounds,
	formatRouteCoordinatesForInput,
	normalizeRouteGeometry,
} from '../src/core/route-import.js';

test('KML parses lon,lat,alt coordinates in order and ignores altitude', () => {
	const kml = `<?xml version="1.0" encoding="UTF-8"?>
		<kml xmlns="http://www.opengis.net/kml/2.2">
			<Document>
				<Placemark>
					<name>Antwerp to Bruges</name>
					<LineString>
						<coordinates>
							4.4025,51.2194,0 4.3500,51.2100,12.5
							4.3517,50.8503,0
						</coordinates>
					</LineString>
				</Placemark>
			</Document>
		</kml>`;
	const points = parseKml(kml);
	assert.deepEqual(points, [
		[4.4025, 51.2194],
		[4.35, 51.21],
		[4.3517, 50.8503],
	]);
});

test('KML prefers LineString tracks over Point placemarks and supports namespace prefixes', () => {
	const kml = `
		<kml:kml xmlns:kml="http://www.opengis.net/kml/2.2">
			<kml:Document>
				<kml:Placemark><kml:Point><kml:coordinates>9,9,0</kml:coordinates></kml:Point></kml:Placemark>
				<kml:Placemark><kml:LineString><kml:coordinates>4.4,51.2 4.5,51.3</kml:coordinates></kml:LineString></kml:Placemark>
				<kml:Placemark><kml:LineString><kml:coordinates>4.5,51.3,0 4.6,51.4,0</kml:coordinates></kml:LineString></kml:Placemark>
			</kml:Document>
		</kml:kml>`;
	assert.deepEqual(parseKml(kml), [
		[4.4, 51.2],
		[4.5, 51.3],
		[4.5, 51.3],
		[4.6, 51.4],
	]);
});

test('KML Point-only itinerary falls back to connecting placemarks in document order', () => {
	const kml = `<kml><Document>
		<Placemark><name>Stop 1</name><Point><coordinates>4.4025,51.2194</coordinates></Point></Placemark>
		<Placemark><name>Stop 2</name><Point><coordinates>4.3517,50.8503</coordinates></Point></Placemark>
		<Placemark><name>Stop 3</name><Point><coordinates>4.4015,51.0</coordinates></Point></Placemark>
	</Document></kml>`;
	assert.deepEqual(parseKml(kml), [
		[4.4025, 51.2194],
		[4.3517, 50.8503],
		[4.4015, 51.0],
	]);
});

test('KML gx:Track with gx:coord (lon lat alt) and CDATA coordinates are supported', () => {
	const gx = `<kml xmlns:gx="http://www.google.com/kml/ext/2.2"><Document><Placemark><gx:Track>
		<gx:coord>4.4025 51.2194 10</gx:coord>
		<gx:coord>4.4100 51.2200 12</gx:coord>
	</gx:Track></Placemark></Document></kml>`;
	assert.deepEqual(parseKml(gx), [[4.4025, 51.2194], [4.41, 51.22]]);

	const cdata = `<kml><LineString><coordinates><![CDATA[4.1,51.1,0 4.2,51.2,0]]></coordinates></LineString></kml>`;
	assert.deepEqual(parseKml(cdata), [[4.1, 51.1], [4.2, 51.2]]);
});

test('KML throws helpful error when fewer than 2 points exist', () => {
	assert.throws(() => parseKml('<kml><LineString><coordinates>4.4,51.2</coordinates></LineString></kml>'), /at least 2/i);
	assert.throws(() => parseKml('<kml><Document></Document></kml>'), /No route found in KML/i);
});

test('GeoJSON LineString keeps [lon, lat] order without swapping', () => {
	const gj = { type: 'LineString', coordinates: [[4.4025, 51.2194], [4.3517, 50.8503]] };
	assert.deepEqual(parseGeoJsonData(gj), [[4.4025, 51.2194], [4.3517, 50.8503]]);
});

test('GeoJSON Feature, FeatureCollection and MultiLineString are parsed in order', () => {
	const feature = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[1, 50], [2, 51]] } };
	assert.deepEqual(parseGeoJsonData(feature), [[1, 50], [2, 51]]);

	const fc = {
		type: 'FeatureCollection',
		features: [
			{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[4.4, 51.2], [4.5, 51.3]] } },
			{ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: [[[4.5, 51.3], [4.6, 51.4]], [[4.6, 51.4], [4.7, 51.5]]] } },
		],
	};
	assert.deepEqual(parseGeoJsonData(fc), [[4.4, 51.2], [4.5, 51.3], [4.5, 51.3], [4.6, 51.4], [4.6, 51.4], [4.7, 51.5]]);
});

test('Plain JSON coordinate lists are interpreted as [lat, lon] pairs', () => {
	assert.deepEqual(parseGeoJsonData([[51.2194, 4.4025], [50.8503, 4.3517]]), [[4.4025, 51.2194], [4.3517, 50.8503]]);
	assert.throws(() => parseGeoJsonData([[51.2, 4.4]]), /at least 2/i);
	assert.throws(() => parseGeoJsonData({ type: 'Point', coordinates: [4.4, 51.2] }), /No route found/i);
});

test('GPX parses trkpt independent of attribute order, namespaces and self-closing tags', () => {
	const gpx = `<?xml version="1.0"?>
		<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
			<trk><trkseg>
				<trkpt lat="51.2194" lon="4.4025"><ele>10</ele></trkpt>
				<trkpt lon="4.3500" lat="51.2100" />
			</trkseg></trk>
		</gpx>`;
	assert.deepEqual(parseGpx(gpx), [[4.4025, 51.2194], [4.35, 51.21]]);

	const prefixed = `<gpx:gpx xmlns:gpx="http://www.topografix.com/GPX/1/1"><gpx:rte><gpx:rtept lon='4.1' lat='51.1'/><gpx:rtept lon='4.2' lat='51.2'/></gpx:rte></gpx:gpx>`;
	assert.deepEqual(parseRouteInput(prefixed).points, [[4.1, 51.1], [4.2, 51.2]]);
	assert.equal(parseRouteInput(prefixed).format, 'gpx');
});

test('parseRouteInput auto-detects format by content and filename', () => {
	const kml = `<kml xmlns="http://www.opengis.net/kml/2.2"><LineString><coordinates>4.4,51.2 4.5,51.3</coordinates></LineString></kml>`;
	assert.equal(parseRouteInput(kml).format, 'kml');
	assert.deepEqual(parseRouteInput(kml, 'holiday.kml').points, [[4.4, 51.2], [4.5, 51.3]]);

	const geojsonText = JSON.stringify({ type: 'LineString', coordinates: [[4.4, 51.2], [4.5, 51.3]] });
	assert.deepEqual(parseRouteInput(geojsonText, 'track.geojson').points, [[4.4, 51.2], [4.5, 51.3]]);
	assert.deepEqual(parseRouteInput(geojsonText).points, [[4.4, 51.2], [4.5, 51.3]]);

	const utf8BomJson = '﻿' + geojsonText;
	assert.deepEqual(parseRouteInput(utf8BomJson, 'track.json').points, [[4.4, 51.2], [4.5, 51.3]]);
});

test('Pasted lat, lon text supports commas, spaces, brackets, headers, and comments', () => {
	const text = `lat, lon
# my itinerary stops
51.2194, 4.4025
[50.8503, 4.3517]
51.0543 3.7174

51.2093, 4.4015`;
	assert.deepEqual(parsePlainTextCoordinates(text), [
		[4.4025, 51.2194],
		[4.3517, 50.8503],
		[3.7174, 51.0543],
		[4.4015, 51.2093],
	]);

	// Semicolons separate coordinate pairs on a single line
	assert.deepEqual(parsePlainTextCoordinates('51.2194, 4.4025; 50.8503, 4.3517'), [
		[4.4025, 51.2194],
		[4.3517, 50.8503],
	]);
});

test('Pasted multi-line bracket pairs and hemisphere suffixes work', () => {
	assert.deepEqual(parsePlainTextCoordinates('[51.2194, 4.4025]\n[50.8503, 4.3517]'), [
		[4.4025, 51.2194],
		[4.3517, 50.8503],
	]);
	assert.deepEqual(parsePlainTextCoordinates('33.8688S, 151.2093E\n40.4168N, 3.7038W'), [
		[151.2093, -33.8688],
		[-3.7038, 40.4168],
	]);
	assert.deepEqual(parsePlainTextCoordinates('33.8688 S, 151.2093 E\n40.4168 N, 3.7038 W'), [
		[151.2093, -33.8688],
		[-3.7038, 40.4168],
	]);
});

test('Invalid pasted text and out-of-range values throw clear errors', () => {
	assert.throws(() => parsePlainTextCoordinates('95.0, 4.4\n51.2, 4.4'), /outside valid lat/i);
	assert.throws(() => parsePlainTextCoordinates('51.2, 4.4'), /at least 2/i);
	assert.throws(() => parsePlainTextCoordinates('51.2 4.4 3.7\n50.8 4.3'), /odd number/i);
	assert.throws(() => parseRouteInput(''), /No coordinate data/i);
	assert.throws(() => parseRouteInput('not coordinates at all'), /lat, lon/i);
});

test('getRouteBounds, formatRouteCoordinatesForInput and normalizeRouteGeometry behave predictably', () => {
	const b = getRouteBounds([[4.4, 51.2], [4.6, 51.4]]);
	assert.equal(b.minLon, 4.4);
	assert.equal(b.maxLon, 4.6);
	assert.equal(b.centerLat, 51.3);
	assert.equal(getRouteBounds([]), null);

	const formatted = formatRouteCoordinatesForInput([[4.4, 51.2], [4.6, 51.4]]);
	assert.deepEqual(parsePlainTextCoordinates(formatted), [[4.4, 51.2], [4.6, 51.4]]);

	assert.deepEqual(normalizeRouteGeometry([[4.4, 51.2], [999, 51], 'bad']), [[4.4, 51.2]]);
});
