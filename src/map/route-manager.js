import L from 'leaflet';
import { state, getSelectedTheme, getSelectedArtisticTheme } from '../core/state.js';
import { normalizeRouteGeometry, getRouteBounds } from '../core/route-import.js';
import { getMap, getArtisticMap } from './map-init.js';

const ROUTE_LINE_WIDTH = 4;
const ROUTE_CASING_WIDTH = 9;

let routeLineCasing = null;
let routeLine = null;

function getActiveRouteCoords(currentState) {
	if (!currentState || !currentState.showRoute) return [];
	const coords = Array.isArray(currentState.routeGeometry) ? currentState.routeGeometry : [];
	return coords.length >= 2 ? coords : [];
}

function emptyRouteGeoJson() {
	return { type: 'FeatureCollection', features: [] };
}

function routeGeoJson(coords) {
	if (!coords || coords.length < 2) return emptyRouteGeoJson();
	return {
		type: 'Feature',
		properties: {},
		geometry: {
			type: 'LineString',
			coordinates: coords
		}
	};
}

function removeLeafletRoute() {
	if (routeLineCasing) { routeLineCasing.remove(); routeLineCasing = null; }
	if (routeLine) { routeLine.remove(); routeLine = null; }
}

function setArtisticLayerVisibility(artisticMap, visible) {
	if (!artisticMap) return;
	for (const id of ['route-line', 'route-line-casing', 'route-line-glow']) {
		if (artisticMap.getLayer(id)) {
			try {
				artisticMap.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
			} catch (e) { }
		}
	}
}

export function updateRouteStyles(currentState = state) {
	const map = getMap();
	const artisticMap = getArtisticMap();

	const isArtistic = currentState.renderMode === 'artistic';
	const theme = isArtistic ? getSelectedArtisticTheme() : getSelectedTheme();
	const color = (theme && theme.route) || '#EF4444';
	const casingColor = isArtistic
		? ((theme && theme.bg) || '#ffffff')
		: ((theme && theme.background) || (theme && theme.bg) || '#ffffff');

	const coords = getActiveRouteCoords(currentState);
	const hasRoute = coords.length >= 2;
	const latlngs = hasRoute ? coords.map(c => [c[1], c[0]]) : [];

	if (map) {
		if (hasRoute) {
			if (!routeLineCasing) {
				routeLineCasing = L.polyline(latlngs, {
					color: casingColor,
					weight: ROUTE_CASING_WIDTH,
					opacity: 1.0,
					lineCap: 'round',
					lineJoin: 'round',
					interactive: false
				}).addTo(map);
			} else {
				routeLineCasing.setLatLngs(latlngs).setStyle({ color: casingColor, weight: ROUTE_CASING_WIDTH });
				if (!map.hasLayer(routeLineCasing)) routeLineCasing.addTo(map);
			}

			if (!routeLine) {
				routeLine = L.polyline(latlngs, {
					color: color,
					weight: ROUTE_LINE_WIDTH,
					opacity: 1.0,
					lineCap: 'round',
					lineJoin: 'round',
					interactive: false
				}).addTo(map);
			} else {
				routeLine.setLatLngs(latlngs).setStyle({ color: color, weight: ROUTE_LINE_WIDTH });
				if (!map.hasLayer(routeLine)) routeLine.addTo(map);
			}
		} else {
			removeLeafletRoute();
		}
	}

	if (artisticMap) {
		const source = artisticMap.getSource('route-source');
		if (source && typeof source.setData === 'function') {
			try {
				source.setData(routeGeoJson(coords));
			} catch (e) { }
		}

		setArtisticLayerVisibility(artisticMap, hasRoute);

		if (artisticMap.getLayer('route-line')) {
			try {
				artisticMap.setPaintProperty('route-line', 'line-color', color);
				artisticMap.setPaintProperty('route-line', 'line-width', ROUTE_LINE_WIDTH);
			} catch (e) { }
		}
		if (artisticMap.getLayer('route-line-casing')) {
			try {
				artisticMap.setPaintProperty('route-line-casing', 'line-color', isArtistic ? ((theme && theme.bg) || '#ffffff') : casingColor);
				artisticMap.setPaintProperty('route-line-casing', 'line-width', ROUTE_CASING_WIDTH);
			} catch (e) { }
		}
		if (artisticMap.getLayer('route-line-glow')) {
			try {
				artisticMap.setPaintProperty('route-line-glow', 'line-color', color);
			} catch (e) { }
		}
	}
}

export function syncRouteMarkers() {
	updateRouteStyles(state);
}

export function fitRouteToView(options = {}) {
	const coords = normalizeRouteGeometry(state.routeGeometry);
	if (coords.length < 2) return false;
	const b = getRouteBounds(coords);
	if (!b) return false;

	const padding = options.padding ?? 48;
	const maxZoom = options.maxZoom ?? 14;
	const animate = options.animate !== false;

	const map = getMap();
	const artisticMap = getArtisticMap();

	if (state.renderMode === 'artistic' && artisticMap) {
		artisticMap.fitBounds(
			[[b.minLon, b.minLat], [b.maxLon, b.maxLat]],
			{ padding, maxZoom, duration: animate ? 600 : 0 }
		);
		if (map) map.fitBounds([[b.minLat, b.minLon], [b.maxLat, b.maxLon]], { padding: [padding, padding], maxZoom, animate: false });
	} else if (map) {
		map.fitBounds([[b.minLat, b.minLon], [b.maxLat, b.maxLon]], { padding: [padding, padding], maxZoom, animate });
		if (artisticMap) artisticMap.jumpTo({ center: [b.centerLon, b.centerLat] });
	} else {
		return false;
	}
	return true;
}
