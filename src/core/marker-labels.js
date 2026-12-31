export const BASE_MARKER_SIZE = 40;
export const DEFAULT_MARKER_LABEL_SIZE = 28;
export const MIN_MARKER_LABEL_SIZE = 12;
export const MAX_MARKER_LABEL_SIZE = 72;
export const MAX_MARKER_LABEL_LENGTH = 120;

export const LABEL_FONT_FAMILY = "'Outfit', sans-serif";
export const LABEL_FONT_WEIGHT = 600;
export const LABEL_LINE_HEIGHT_RATIO = 1.2;
export const LABEL_PADDING_X_RATIO = 0.44;
export const LABEL_PADDING_Y_RATIO = 0.2;
export const LABEL_GAP_RATIO = 0.26;
export const LABEL_PILL_ALPHA = 0.92;

let idCounter = 0;

export function generateMarkerId() {
	idCounter += 1;
	return `m_${Date.now().toString(36)}_${idCounter}_${Math.random().toString(36).slice(2, 7)}`;
}

export function normalizeLabelText(value) {
	if (value === undefined || value === null) return '';
	return String(value).replace(/[\r\n\t]+/g, ' ').slice(0, MAX_MARKER_LABEL_LENGTH);
}

export function normalizeMarkerLabelSize(value) {
	const n = Number(value);
	if (!Number.isFinite(n) || n <= 0) return DEFAULT_MARKER_LABEL_SIZE;
	return Math.min(MAX_MARKER_LABEL_SIZE, Math.max(MIN_MARKER_LABEL_SIZE, Math.round(n)));
}

export function normalizeMarker(raw, existingIds = null) {
	if (!raw || typeof raw !== 'object') return null;
	const lat = Number(raw.lat);
	const lon = Number(raw.lon);
	if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
	if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;

	let id = typeof raw.id === 'string' && raw.id ? raw.id : generateMarkerId();
	if (existingIds) {
		while (existingIds.has(id)) id = generateMarkerId();
		existingIds.add(id);
	}

	return {
		id,
		lat,
		lon,
		label: normalizeLabelText(raw.label),
		labelOnly: Boolean(raw.labelOnly),
	};
}

export function normalizeMarkers(list) {
	if (!Array.isArray(list)) return [];
	const ids = new Set();
	const out = [];
	for (const item of list) {
		const m = normalizeMarker(item, ids);
		if (m) out.push(m);
	}
	return out;
}

export function createMarker(lat, lon, options = {}) {
	return {
		id: generateMarkerId(),
		lat,
		lon,
		label: normalizeLabelText(options.label || ''),
		labelOnly: Boolean(options.labelOnly),
	};
}

/**
 * Finds a position near the map center for a new marker, nudging slightly so new
 * markers do not stack invisibly on top of an existing marker at the exact spot.
 */
export function findOpenMarkerPosition(centerLat, centerLon, existingMarkers = []) {
	const baseLat = Number(centerLat) || 0;
	const baseLon = Number(centerLon) || 0;
	const isOccupied = (lat, lon) => existingMarkers.some(m =>
		Math.abs(m.lat - lat) < 0.0005 && Math.abs(m.lon - lon) < 0.0005
	);

	if (!isOccupied(baseLat, baseLon)) {
		return { lat: baseLat, lon: baseLon };
	}

	const step = 0.0025;
	for (let ring = 1; ring <= 20; ring++) {
		for (let dx = -ring; dx <= ring; dx++) {
			for (let dy = -ring; dy <= ring; dy++) {
				if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
				const lat = Math.max(-89.9, Math.min(89.9, baseLat + dy * step));
				const lon = Math.max(-180, Math.min(180, baseLon + dx * step));
				if (!isOccupied(lat, lon)) return { lat, lon };
			}
		}
	}
	return { lat: baseLat, lon: baseLon };
}

export function hasMarkerLabel(markerData) {
	return Boolean(markerData && markerData.label !== undefined && markerData.label !== null
		&& String(markerData.label).trim().length > 0);
}

export function getMarkerLabelMetrics(markerData, currentState) {
	const iconType = currentState.markerIcon || 'pin';
	const markerSize = Number(currentState.markerSize) > 0 ? Number(currentState.markerSize) : 1;
	const fontSize = normalizeMarkerLabelSize(currentState.markerLabelSize);
	const labelOnly = Boolean(markerData && markerData.labelOnly);
	const size = BASE_MARKER_SIZE * markerSize;

	const iconAnchorY = iconType === 'pin' ? size : size / 2;
	// Pin icon center of visual head sits above the geographic point; align label with it.
	const labelCenterY = iconType === 'pin' ? -0.6 * size : 0;

	const lineHeight = fontSize * LABEL_LINE_HEIGHT_RATIO;
	const padX = fontSize * LABEL_PADDING_X_RATIO;
	const padY = fontSize * LABEL_PADDING_Y_RATIO;
	const boxHeight = lineHeight + 2 * padY;
	const gap = fontSize * LABEL_GAP_RATIO;
	const borderWidth = Math.max(1, fontSize * 0.045);

	return {
		iconType,
		labelOnly,
		size,
		iconAnchorY,
		fontSize,
		fontWeight: LABEL_FONT_WEIGHT,
		fontFamily: LABEL_FONT_FAMILY,
		lineHeight,
		padX,
		padY,
		boxHeight,
		gap,
		borderWidth,
		radius: boxHeight / 2,
		// Used by DOM label pill placement relative to the 0x0 point anchor:
		domLeft: labelOnly ? '0px' : `${size / 2 + gap}px`,
		domTop: `${(labelOnly ? 0 : labelCenterY) - boxHeight / 2}px`,
		domTransform: labelOnly ? 'translateX(-50%)' : 'none',
		// Relative center offsets for canvas placement:
		labelCenterOffsetX: labelOnly ? 0 : size / 2 + gap, // canvas adds measured half-width
		labelCenterY: labelOnly ? 0 : labelCenterY,
	};
}

export function getLabelCanvasBox(metrics, textWidth, x, y, scaleFactor = 1) {
	const s = Number(scaleFactor) > 0 ? Number(scaleFactor) : 1;
	const boxHeight = metrics.boxHeight * s;
	const padX = metrics.padX * s;
	const boxWidth = Math.max(0, textWidth || 0) + 2 * padX;
	const boxLeft = metrics.labelOnly
		? x - boxWidth / 2
		: x + (metrics.size / 2 + metrics.gap) * s;
	const centerY = y + metrics.labelCenterY * s;
	return {
		boxLeft,
		boxTop: centerY - boxHeight / 2,
		boxWidth,
		boxHeight,
		textX: boxLeft + boxWidth / 2,
		textY: centerY,
		radius: metrics.radius * s,
	};
}

export function getMarkerThemeColors(currentState, standardTheme, artisticTheme) {
	const isArtistic = currentState.renderMode === 'artistic';
	const theme = (isArtistic ? artisticTheme : standardTheme) || {};
	const labelTextColor = isArtistic
		? (theme.text || '#0f172a')
		: (theme.textColor || theme.text || '#0f172a');
	const labelBgColor = isArtistic
		? (theme.bg || theme.background || '#ffffff')
		: (theme.background || theme.bg || '#ffffff');
	const iconColor = theme.route || labelTextColor || '#EF4444';
	const borderColor = toCssRgba(labelTextColor, 0.18);
	const pillBg = toCssRgba(labelBgColor, LABEL_PILL_ALPHA);
	return { iconColor, labelTextColor, labelBgColor, borderColor, pillBg };
}

export function toCssRgba(color, alpha = 1) {
	if (!color || typeof color !== 'string') return `rgba(255, 255, 255, ${alpha})`;
	const trimmed = color.trim();
	if (trimmed.startsWith('rgb')) {
		const nums = trimmed.match(/-?\d+(?:\.\d+)?/g);
		if (nums && nums.length >= 3) return `rgba(${nums[0]}, ${nums[1]}, ${nums[2]}, ${alpha})`;
	}
	let h = trimmed.replace('#', '');
	if (h.length === 3 || h.length === 4) h = h.slice(0, 3).split('').map(c => c + c).join('');
	if (/^[0-9A-Fa-f]{6}$/.test(h)) {
		const r = parseInt(h.slice(0, 2), 16);
		const g = parseInt(h.slice(2, 4), 16);
		const b = parseInt(h.slice(4, 6), 16);
		return `rgba(${r}, ${g}, ${b}, ${alpha})`;
	}
	return trimmed;
}
