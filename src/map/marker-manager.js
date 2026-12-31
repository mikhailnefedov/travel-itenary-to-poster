import L from 'leaflet';
import maplibregl from 'maplibre-gl';
import { state, updateState, getSelectedTheme, getSelectedArtisticTheme } from '../core/state.js';
import { markerIcons } from '../core/marker-icons.js';
import {
	getMarkerLabelMetrics,
	getMarkerThemeColors,
	hasMarkerLabel,
	createMarker,
} from '../core/marker-labels.js';
import { getMap, getArtisticMap } from './map-init.js';

let markers = [];
let artisticMarkers = [];

export function getMarkers() { return markers; }
export function getArtisticMarkers() { return artisticMarkers; }

function safeRemove(marker) {
	try { marker.remove(); } catch (e) { }
}

export function clearMarkers() {
	markers.forEach(safeRemove);
	artisticMarkers.forEach(safeRemove);
	markers = [];
	artisticMarkers = [];
}

function getIconSvg(iconType, size, color) {
	const raw = markerIcons[iconType] || markerIcons.pin;
	return raw.replace(
		'class="marker-pin"',
		`style="width: ${size}px; height: ${size}px; display: block; color: ${color}; filter: drop-shadow(0 2px 3px rgba(0,0,0,0.3));"`
	);
}

function buildMarkerContent(markerData, currentState, colors) {
	const metrics = getMarkerLabelMetrics(markerData, currentState);

	const root = document.createElement('div');
	root.className = 'marker-anchor';
	root.style.width = '0px';
	root.style.height = '0px';
	root.style.position = 'relative';
	root.style.overflow = 'visible';

	if (!metrics.labelOnly) {
		const iconEl = document.createElement('div');
		iconEl.className = 'marker-icon-el';
		iconEl.style.position = 'absolute';
		iconEl.style.left = `${-metrics.size / 2}px`;
		iconEl.style.top = `${-metrics.iconAnchorY}px`;
		iconEl.style.width = `${metrics.size}px`;
		iconEl.style.height = `${metrics.size}px`;
		iconEl.style.cursor = 'grab';
		iconEl.innerHTML = getIconSvg(metrics.iconType, metrics.size, colors.iconColor);
		root.appendChild(iconEl);
	}

	if (hasMarkerLabel(markerData)) {
		const labelEl = document.createElement('div');
		labelEl.className = 'marker-label-pill';
		labelEl.style.position = 'absolute';
		labelEl.style.left = metrics.domLeft;
		labelEl.style.top = metrics.domTop;
		labelEl.style.transform = metrics.domTransform;
		labelEl.style.height = `${metrics.boxHeight}px`;
		labelEl.style.boxSizing = 'border-box';
		labelEl.style.display = 'flex';
		labelEl.style.alignItems = 'center';
		labelEl.style.justifyContent = 'center';
		labelEl.style.padding = `0 ${metrics.padX}px`;
		labelEl.style.borderRadius = `${metrics.radius}px`;
		labelEl.style.background = colors.pillBg;
		labelEl.style.color = colors.labelTextColor;
		labelEl.style.border = `${metrics.borderWidth}px solid ${colors.borderColor}`;
		labelEl.style.boxShadow = '0 2px 6px rgba(0, 0, 0, 0.14)';
		labelEl.style.fontFamily = metrics.fontFamily;
		labelEl.style.fontSize = `${metrics.fontSize}px`;
		labelEl.style.fontWeight = String(metrics.fontWeight);
		labelEl.style.lineHeight = `${metrics.lineHeight}px`;
		labelEl.style.whiteSpace = 'pre';
		labelEl.style.cursor = 'grab';
		labelEl.style.userSelect = 'none';
		labelEl.textContent = markerData.label;
		root.appendChild(labelEl);
	}

	return root;
}

export function updateMarkerStyles(currentState) {
	const map = getMap();
	const artisticMap = getArtisticMap();
	if (!map) return;

	markers.forEach(safeRemove);
	artisticMarkers.forEach(safeRemove);
	markers = [];
	artisticMarkers = [];

	if (!currentState.showMarker) return;

	const colors = getMarkerThemeColors(currentState, getSelectedTheme(), getSelectedArtisticTheme());

	(currentState.markers || []).forEach((markerData, index) => {
		if (!Number.isFinite(markerData.lat) || !Number.isFinite(markerData.lon)) return;

		const lIcon = L.divIcon({
			className: 'custom-marker-anchor',
			html: buildMarkerContent(markerData, currentState, colors),
			iconSize: [0, 0],
			iconAnchor: [0, 0]
		});

		const lMarker = L.marker([markerData.lat, markerData.lon], {
			icon: lIcon,
			draggable: true
		}).addTo(map);

		lMarker.on('dragend', () => {
			const pos = lMarker.getLatLng();
			const current = state.markers || [];
			if (!current[index]) return;
			const newMarkers = current.map((m, i) => i === index ? { ...m, lat: pos.lat, lon: pos.lng } : m);
			updateState({ markers: newMarkers });
		});

		markers.push(lMarker);

		if (artisticMap) {
			const el = buildMarkerContent(markerData, currentState, colors);
			const aMarker = new maplibregl.Marker({
				element: el,
				draggable: true,
				anchor: 'center'
			})
				.setLngLat([markerData.lon, markerData.lat])
				.addTo(artisticMap);

			aMarker.on('dragend', () => {
				const pos = aMarker.getLngLat();
				const current = state.markers || [];
				if (!current[index]) return;
				const newMarkers = current.map((m, i) => i === index ? { ...m, lat: pos.lat, lon: pos.lng } : m);
				updateState({ markers: newMarkers });
			});

			artisticMarkers.push(aMarker);
		}
	});
}

export function updateMarkerIcon() {
	updateMarkerStyles(state);
}

export function updateMarkerSize() {
	updateMarkerStyles(state);
}

export function updateMarkerVisibility() {
	updateMarkerStyles(state);
}

export function updateMarkerPosition(lat, lon) {
	const newMarkers = [...(state.markers || [])];
	if (newMarkers.length > 0) {
		newMarkers[0] = { ...newMarkers[0], lat, lon };
		updateState({ markers: newMarkers });
	} else {
		updateState({ markers: [createMarker(lat, lon)] });
	}
}
