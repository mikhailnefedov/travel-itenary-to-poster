import html2canvas from 'html2canvas';
import { getMapInstance, getArtisticMapInstance, updateRouteStyles } from '../map/map-init.js';
import { state, getSelectedTheme, getSelectedArtisticTheme } from './state.js';
import { markerIcons } from './marker-icons.js';
import { hexToRgba } from './utils.js';
import { canvasToPngBlobWithDpi } from './png-dpi.js';
import { getMarkerLabelMetrics, getLabelCanvasBox, getMarkerThemeColors, hasMarkerLabel } from './marker-labels.js';

const EXPORT_DPI = 300;

function project(lat, lon, scale) {
	const siny = Math.sin(lat * Math.PI / 180);
	const y = 0.5 - Math.log((1 + siny) / (1 - siny)) / (4 * Math.PI);
	return {
		x: (lon + 180) / 360 * scale,
		y: y * scale
	};
}

const IOS_MAX_CANVAS_PIXELS = 16777216;
const TEXT_SCALE_REFERENCE = 1080;
const OVERLAY_SIZE_MULTIPLIER = {
	small: 0.75,
	medium: 1,
	large: 1.35,
};

const BASE_OVERLAY_TEXT = {
	pad: 48,
	city: 64,
	country: 20,
	coords: 16,
	gap: 8,
	cityGap: 40,
	dividerWidth: 128,
	dividerHeight: 1.5,
	attribution: 8,
	attributionOffset: 12,
};

function getPosterTextScale(width, height) {
	const shortestSide = Math.max(1, Math.min(width || TEXT_SCALE_REFERENCE, height || TEXT_SCALE_REFERENCE));
	return shortestSide / TEXT_SCALE_REFERENCE;
}

function clamp(value, min, max) {
	return Math.max(min, Math.min(max, value));
}

function getOverlayTextConfig(width, height, size = 'medium') {
	const posterScale = getPosterTextScale(width, height);
	const sizeMultiplier = OVERLAY_SIZE_MULTIPLIER[size] || OVERLAY_SIZE_MULTIPLIER.medium;
	const scale = posterScale * sizeMultiplier;

	return {
		pad: clamp(BASE_OVERLAY_TEXT.pad * scale, 12, 480),
		city: clamp(BASE_OVERLAY_TEXT.city * scale, 28, 420),
		country: clamp(BASE_OVERLAY_TEXT.country * scale, 10, 150),
		coords: clamp(BASE_OVERLAY_TEXT.coords * scale, 9, 120),
		gap: clamp(BASE_OVERLAY_TEXT.gap * scale, 4, 90),
		cityGap: clamp(BASE_OVERLAY_TEXT.cityGap * scale, 12, 280),
		dividerWidth: clamp(BASE_OVERLAY_TEXT.dividerWidth * scale, 72, 900),
		dividerHeight: clamp(BASE_OVERLAY_TEXT.dividerHeight * scale, 1, 12),
		attribution: clamp(BASE_OVERLAY_TEXT.attribution * scale, 6, 72),
		attributionOffset: clamp(BASE_OVERLAY_TEXT.attributionOffset * scale, 8, 120),
	};
}

function applyPosterTextLayout(elements, width, height, matWidth = 0, size = 'medium') {
	const sizeConfig = getOverlayTextConfig(width, height, size);
	const cityToDividerGap = sizeConfig.cityGap;
	const overlayGap = sizeConfig.gap;
	const dividerThickness = sizeConfig.dividerHeight;

	if (elements.overlay) {
		elements.overlay.style.padding = `${sizeConfig.pad}px`;
		elements.overlay.style.gap = '0px';
		elements.overlay.style.rowGap = '0px';
	}
	if (elements.city) {
		elements.city.style.fontSize = `${sizeConfig.city}px`;
		elements.city.style.lineHeight = '1.12';
		elements.city.style.margin = '0px';
		elements.city.style.paddingTop = '0px';
	}
	if (elements.country) {
		elements.country.style.fontSize = `${sizeConfig.country}px`;
		elements.country.style.lineHeight = '1.2';
		elements.country.style.margin = '0px';
		elements.country.style.paddingTop = `${overlayGap}px`;
	}
	if (elements.coords) {
		elements.coords.style.fontSize = `${sizeConfig.coords}px`;
		elements.coords.style.lineHeight = '1.2';
		elements.coords.style.margin = '0px';
		elements.coords.style.paddingTop = `${overlayGap}px`;
	}
	if (elements.divider) {
		elements.divider.style.display = 'block';
		elements.divider.style.width = `${sizeConfig.dividerWidth}px`;
		elements.divider.style.height = '0px';
		elements.divider.style.margin = '0px';
		elements.divider.style.paddingTop = `${cityToDividerGap}px`;
		elements.divider.style.backgroundColor = 'transparent';
		elements.divider.style.borderBottom = `${dividerThickness}px solid currentColor`;
		elements.divider.style.color = elements.city?.style.color || 'currentColor';
		elements.divider.style.boxSizing = 'content-box';
	}
	if (elements.attribution) {
		const offset = sizeConfig.attributionOffset;
		elements.attribution.style.fontSize = `${sizeConfig.attribution}px`;
		elements.attribution.style.lineHeight = '1.2';
		elements.attribution.style.right = `${matWidth + offset}px`;
		elements.attribution.style.bottom = `${matWidth + offset}px`;
	}
}

async function fetchTileAsBlobURL(src) {
	try {
		const resp = await fetch(src, { mode: 'cors', credentials: 'omit' });
		if (!resp.ok) return null;
		const blob = await resp.blob();
		return URL.createObjectURL(blob);
	} catch {
		return null;
	}
}

function loadImage(src) {
	return new Promise((resolve) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => resolve(null);
		img.src = src;
	});
}

async function captureMapSnapshot() {
	const artisticContainer = document.getElementById('artistic-map');
	const mapPreviewContainer = document.getElementById('map-preview');
	const posterContainer = document.getElementById('poster-container');

	if (!posterContainer) return null;

	const isArtistic = state.renderMode === 'artistic';

	const matWidth = state.matEnabled ? (state.matWidth || 0) : 0;
	const effectiveWidth = state.width - (2 * matWidth);
	const effectiveHeight = state.height - (2 * matWidth);

	let canvasWidth = Math.max(1, effectiveWidth);
	let canvasHeight = Math.max(1, effectiveHeight);
	if (canvasWidth * canvasHeight > IOS_MAX_CANVAS_PIXELS) {
		const ratio = Math.sqrt(IOS_MAX_CANVAS_PIXELS / (canvasWidth * canvasHeight));
		canvasWidth = Math.floor(canvasWidth * ratio);
		canvasHeight = Math.floor(canvasHeight * ratio);
	}

	const canvas = document.createElement('canvas');
	canvas.width = canvasWidth;
	canvas.height = canvasHeight;
	const ctx = canvas.getContext('2d');

	if (isArtistic) {
		const artisticMap = getArtisticMapInstance();
		if (artisticMap && artisticContainer) {
			const originalWidth = artisticContainer.style.width;
			const originalHeight = artisticContainer.style.height;
			const routeLayers = ['route-line', 'route-line-casing', 'route-line-glow'];
			try {
				artisticContainer.style.width = `${effectiveWidth}px`;
				artisticContainer.style.height = `${effectiveHeight}px`;

				routeLayers.forEach(l => {
					if (artisticMap.getLayer(l)) artisticMap.setLayoutProperty(l, 'visibility', 'none');
				});

				artisticMap.resize();

				let mapDataURL = null;
				await new Promise(resolve => {
					const timer = setTimeout(() => {
						try { mapDataURL = artisticMap.getCanvas().toDataURL(); } catch (e) { }
						resolve();
					}, 1500);
					artisticMap.once('idle', () => {
						clearTimeout(timer);
						try { mapDataURL = artisticMap.getCanvas().toDataURL(); } catch (e) { }
						resolve();
					});
				});

				if (mapDataURL) {
					const mapImg = await loadImage(mapDataURL);
					if (mapImg) ctx.drawImage(mapImg, 0, 0, canvas.width, canvas.height);
				} else {
					const mapCanvas = artisticMap.getCanvas();
					ctx.drawImage(mapCanvas, 0, 0, canvas.width, canvas.height);
				}

				const canvasScale = canvas.width / Math.max(1, effectiveWidth);
				const zoom = artisticMap.getZoom();
				const center = artisticMap.getCenter();
				const scale = Math.pow(2, zoom) * 512;
				const centerPoint = project(center.lat, center.lng, scale);
				const projectToCanvas = (lat, lon) => {
					const p = project(lat, lon, scale);
					return {
						x: (canvas.width / 2) + (p.x - centerPoint.x) * canvasScale,
						y: (canvas.height / 2) + (p.y - centerPoint.y) * canvasScale,
					};
				};

				const theme = getSelectedArtisticTheme();
				const color = theme.route || '#EF4444';
				const themeBg = theme.bg || '#ffffff';

				if (state.showRoute && Array.isArray(state.routeGeometry) && state.routeGeometry.length >= 2) {
					const points = state.routeGeometry.map(c => projectToCanvas(c[1], c[0]));
					drawComplexRouteToCtx(ctx, points, color, themeBg, canvasScale);
				}

				if (state.showMarker && state.markers && state.markers.length > 0) {
					const standardTheme = getSelectedTheme();
					for (const markerData of state.markers) {
						const { x, y } = projectToCanvas(markerData.lat, markerData.lon);
						await drawMarkerToCtx(ctx, x, y, markerData, state, standardTheme, theme, canvasScale);
					}
				}

				return canvas.toDataURL('image/png');
			} catch (e) {
				console.error('Gagal capture Artistic Map:', e);
			} finally {
				artisticContainer.style.width = originalWidth;
				artisticContainer.style.height = originalHeight;
				try { artisticMap.resize(); } catch (e) { }
				try { updateRouteStyles(state); } catch (e) { }
			}
		}
	} else if (mapPreviewContainer) {
		try {
			const tiles = Array.from(mapPreviewContainer.querySelectorAll('.leaflet-tile'));

			const containerRect = mapPreviewContainer.getBoundingClientRect();
			const tileScaleFactor = containerRect.width > 0 ? (effectiveWidth / containerRect.width) : 1;

			const tileData = tiles
				.filter(tile => tile.complete && tile.naturalWidth > 0)
				.map(tile => {
					const tileRect = tile.getBoundingClientRect();
					return {
						src: tile.src,
						x: (tileRect.left - containerRect.left) * tileScaleFactor,
						y: (tileRect.top - containerRect.top) * tileScaleFactor,
						w: tileRect.width * tileScaleFactor,
						h: tileRect.height * tileScaleFactor,
					};
				});

			await Promise.all(tileData.map(async (td) => {
				let blobURL = await fetchTileAsBlobURL(td.src);
				if (!blobURL) {
					blobURL = td.src;
				}
				const img = await loadImage(blobURL);
				if (img) ctx.drawImage(img, td.x, td.y, td.w, td.h);
				if (blobURL.startsWith('blob:')) URL.revokeObjectURL(blobURL);
			}));

			const map = getMapInstance();
			if (!map) return canvas.toDataURL('image/png');

			const canvasScale = canvas.width / Math.max(1, effectiveWidth);
			const zoom = map.getZoom();
			const center = map.getCenter();
			const scaleMap = Math.pow(2, zoom) * 256;
			const centerPoint = project(center.lat, center.lng, scaleMap);
			const projectToCanvas = (lat, lon) => {
				const p = project(lat, lon, scaleMap);
				return {
					x: (canvas.width / 2) + (p.x - centerPoint.x) * canvasScale,
					y: (canvas.height / 2) + (p.y - centerPoint.y) * canvasScale,
				};
			};

			const theme = getSelectedTheme();
			const artisticTheme = getSelectedArtisticTheme();
			const themeBg = theme.background || '#ffffff';
			const routeColor = theme.route || '#EF4444';

			if (state.showRoute && Array.isArray(state.routeGeometry) && state.routeGeometry.length >= 2) {
				const points = state.routeGeometry.map(c => projectToCanvas(c[1], c[0]));
				drawComplexRouteToCtx(ctx, points, routeColor, themeBg, canvasScale);
			}

			if (state.showMarker && state.markers && state.markers.length > 0) {
				for (const markerData of state.markers) {
					const { x, y } = projectToCanvas(markerData.lat, markerData.lon);
					await drawMarkerToCtx(ctx, x, y, markerData, state, theme, artisticTheme, canvasScale);
				}
			}

			return canvas.toDataURL('image/png');
		} catch (e) {
			console.error('Gagal capture Leaflet Map:', e);
		}
	}
	return null;
}

function drawComplexRouteToCtx(ctx, points, color, themeBg = '#ffffff', scaleFactor = 1) {
	if (!points || points.length < 2) return;

	const mainWidth = 4 * scaleFactor;
	const casingWidth = 9 * scaleFactor;

	ctx.beginPath();
	ctx.moveTo(points[0].x, points[0].y);
	for (let i = 1; i < points.length; i++) {
		ctx.lineTo(points[i].x, points[i].y);
	}
	ctx.strokeStyle = themeBg;
	ctx.lineWidth = casingWidth;
	ctx.lineCap = 'round';
	ctx.lineJoin = 'round';
	ctx.stroke();

	ctx.beginPath();
	ctx.moveTo(points[0].x, points[0].y);
	for (let i = 1; i < points.length; i++) {
		ctx.lineTo(points[i].x, points[i].y);
	}
	ctx.strokeStyle = color;
	ctx.lineWidth = mainWidth;
	ctx.lineCap = 'round';
	ctx.lineJoin = 'round';
	ctx.stroke();
}

function traceRoundRect(ctx, x, y, w, h, r) {
	const radius = Math.max(0, Math.min(r, w / 2, h / 2));
	ctx.beginPath();
	ctx.moveTo(x + radius, y);
	ctx.lineTo(x + w - radius, y);
	ctx.arcTo(x + w, y, x + w, y + radius, radius);
	ctx.lineTo(x + w, y + h - radius);
	ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
	ctx.lineTo(x + radius, y + h);
	ctx.arcTo(x, y + h, x, y + h - radius, radius);
	ctx.lineTo(x, y + radius);
	ctx.arcTo(x, y, x + radius, y, radius);
	ctx.closePath();
}

const markerImageCache = new Map();

function loadMarkerSvgImage(iconType, color, sizePx) {
	const key = `${iconType}|${color}|${Math.round(sizePx)}`;
	if (markerImageCache.has(key)) return markerImageCache.get(key);

	const promise = new Promise((resolve) => {
		const svgString = markerIcons[iconType] || markerIcons.pin;
		const svg = svgString
			.replace('currentColor', color)
			.replace('width="100"', `width="${sizePx}"`)
			.replace('height="100"', `height="${sizePx}"`);

		const img = new Image();
		let url;
		try {
			url = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
		} catch {
			url = 'data:image/svg+xml,' + encodeURIComponent(svg);
		}
		img.onload = () => resolve(img);
		img.onerror = () => resolve(null);
		img.src = url;
	});

	markerImageCache.set(key, promise);
	return promise;
}

async function drawMarkerToCtx(ctx, x, y, markerData, currentState, standardTheme, artisticTheme, scaleFactor = 1) {
	const metrics = getMarkerLabelMetrics(markerData, currentState);
	const colors = getMarkerThemeColors(currentState, standardTheme, artisticTheme);
	const size = metrics.size * scaleFactor;

	if (!metrics.labelOnly) {
		const img = await loadMarkerSvgImage(metrics.iconType, colors.iconColor, size);
		if (img) {
			const anchorY = metrics.iconType === 'pin' ? size : size / 2;
			ctx.drawImage(img, x - size / 2, y - anchorY, size, size);
		}
	}

	if (hasMarkerLabel(markerData)) {
		const fontSize = metrics.fontSize * scaleFactor;
		const borderWidth = metrics.borderWidth * scaleFactor;

		ctx.save();
		ctx.font = `${metrics.fontWeight} ${fontSize}px ${metrics.fontFamily}`;
		const textWidth = ctx.measureText(markerData.label).width;
		const box = getLabelCanvasBox(metrics, textWidth, x, y, scaleFactor);

		traceRoundRect(ctx, box.boxLeft, box.boxTop, box.boxWidth, box.boxHeight, box.radius);
		ctx.fillStyle = colors.pillBg;
		ctx.fill();
		ctx.lineWidth = borderWidth;
		ctx.strokeStyle = colors.borderColor;
		ctx.stroke();

		ctx.fillStyle = colors.labelTextColor;
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillText(markerData.label, box.textX, box.textY);
		ctx.restore();
	}
}

export async function exportToPNG(element, filename, statusElement, options = {}) {
	if (statusElement) statusElement.classList.remove('hidden');

	try {
		if (document.fonts) {
			try {
				if (document.fonts.load) await document.fonts.load("600 28px 'Outfit'");
				if (document.fonts.ready) await document.fonts.ready;
			} catch (e) { }
		}

		const snapshot = await captureMapSnapshot();
		const targetWidth = state.width;
		const targetHeight = state.height;

		// Use target dimensions rather than offsetWidth/offsetHeight: #poster-container has a
		// CSS size transition, so reading live offsets right after a preset click can capture
		// an in-between (or previous-orientation) size.
		const logicalContainerWidth = targetWidth;
		const logicalContainerHeight = targetHeight;

		let outputW = targetWidth;
		let outputH = targetHeight;
		if (outputW * outputH > IOS_MAX_CANVAS_PIXELS) {
			const ratio = Math.sqrt(IOS_MAX_CANVAS_PIXELS / (outputW * outputH));
			outputW = Math.floor(outputW * ratio);
			outputH = Math.floor(outputH * ratio);
		}
		const scale = logicalContainerWidth > 0 ? (outputW / logicalContainerWidth) : 1;

		const overlayCanvas = await html2canvas(element, {
			useCORS: true,
			scale: scale,
			logging: false,
			backgroundColor: null,
			width: Math.round(logicalContainerWidth),
			height: Math.round(logicalContainerHeight),
			windowWidth: Math.round(logicalContainerWidth),
			windowHeight: Math.round(logicalContainerHeight),
			imageTimeout: 0,
			ignoreElements: (el) => {
				return el.id === 'map-preview' || el.id === 'artistic-map' || el.classList.contains('leaflet-control-container');
			},
			onclone: (clonedDoc) => {
				const isArtistic = state.renderMode === 'artistic';
				const theme = getSelectedTheme();
				const artisticTheme = getSelectedArtisticTheme();
				const activeTheme = isArtistic ? artisticTheme : theme;
				const themeColor = activeTheme.background || activeTheme.bg || activeTheme.overlayBg || '#ffffff';
				const textColor = activeTheme.text || activeTheme.textColor || '#000000';
				const overlaySize = state.overlaySize || 'medium';

				const clonedScaler = clonedDoc.querySelector('#poster-scaler');
				const clonedContainer = clonedDoc.querySelector('#poster-container');
				const clonedMain = clonedDoc.querySelector('main');

				clonedDoc.body.style.width = `${Math.round(logicalContainerWidth)}px`;
				clonedDoc.body.style.height = `${Math.round(logicalContainerHeight)}px`;
				clonedDoc.body.style.overflow = 'visible';

				if (clonedMain) {
					clonedMain.style.display = 'block';
					clonedMain.style.padding = '0';
					clonedMain.style.margin = '0';
					clonedMain.style.width = `${Math.round(logicalContainerWidth)}px`;
					clonedMain.style.height = `${Math.round(logicalContainerHeight)}px`;
					clonedMain.style.transform = 'none';
				}

				if (clonedScaler) {
					clonedScaler.style.transition = 'none';
					clonedScaler.style.transform = 'none';
					clonedScaler.style.width = `${Math.round(logicalContainerWidth)}px`;
					clonedScaler.style.height = `${Math.round(logicalContainerHeight)}px`;
					clonedScaler.style.margin = '0';
					clonedScaler.style.padding = '0';
				}

				if (clonedContainer) {
					clonedContainer.style.transition = 'none';
					clonedContainer.style.transform = 'none';
					clonedContainer.style.width = `${Math.round(logicalContainerWidth)}px`;
					clonedContainer.style.height = `${Math.round(logicalContainerHeight)}px`;
					clonedContainer.style.position = 'relative';
					clonedContainer.style.margin = '0';
					clonedContainer.style.boxShadow = 'none';
					clonedContainer.style.overflow = 'hidden';
					clonedContainer.style.backgroundColor = 'transparent';

					const cMap = clonedDoc.querySelector('#map-preview');
					const cArt = clonedDoc.querySelector('#artistic-map');
					const cBorder = clonedDoc.querySelector('#mat-border');
					if (cMap) cMap.style.visibility = 'hidden';
					if (cArt) cArt.style.visibility = 'hidden';
					if (cBorder) cBorder.style.visibility = 'hidden';


					const matEnabled = state.matEnabled;
					const matWidthLogical = matEnabled ? (state.matWidth / scale) : 0;

					if (matEnabled && state.matShowBorder) {
						const borderDiv = clonedDoc.createElement('div');
						borderDiv.style.position = 'absolute';
						borderDiv.style.top = `${matWidthLogical}px`;
						borderDiv.style.left = `${matWidthLogical}px`;
						borderDiv.style.width = `${logicalContainerWidth - 2 * matWidthLogical}px`;
						borderDiv.style.height = `${logicalContainerHeight - 2 * matWidthLogical}px`;
						const borderWidth = (state.matBorderWidth || 1) / scale;
						const textColorForBorder = activeTheme.text || activeTheme.textColor || '#000000';
						borderDiv.style.border = `${borderWidth}px solid ${textColorForBorder}`;
						borderDiv.style.opacity = state.matBorderOpacity || 1;
						borderDiv.style.zIndex = '6';
						borderDiv.style.pointerEvents = 'none';
						borderDiv.style.boxSizing = 'border-box';
						clonedContainer.appendChild(borderDiv);
					}

					const vignette = clonedDoc.querySelector('#vignette-overlay');
					if (vignette) {
						vignette.style.position = 'absolute';
						vignette.style.top = `${matWidthLogical}px`;
						vignette.style.left = `${matWidthLogical}px`;
						vignette.style.width = `${logicalContainerWidth - 2 * matWidthLogical}px`;
						vignette.style.height = `${logicalContainerHeight - 2 * matWidthLogical}px`;
						vignette.style.pointerEvents = 'none';
						vignette.style.zIndex = '5';

						const bgType = state.overlayBgType || 'vignette';
						if (bgType === 'vignette') {
							vignette.style.display = 'block';
							vignette.style.opacity = '1';
							const colorSolid = hexToRgba(themeColor, 1);
							const colorTrans = hexToRgba(themeColor, 0);
							vignette.style.background = `linear-gradient(to bottom, ${colorSolid} 0%, ${colorSolid} 3%, ${colorTrans} 20%, ${colorTrans} 80%, ${colorSolid} 97%, ${colorSolid} 100%)`;
						} else if (bgType === 'radial') {
							vignette.style.display = 'block';
							vignette.style.opacity = '1';
							const colorSolid = hexToRgba(themeColor, 1);
							const colorTrans = hexToRgba(themeColor, 0);
							vignette.style.background = `radial-gradient(circle, ${colorTrans} 0%, ${colorTrans} 20%, ${hexToRgba(themeColor, 0.4)} 70%, ${colorSolid} 100%)`;
						} else {
							vignette.style.display = 'none';
						}
					}
				}

				const overlay = clonedDoc.querySelector('#poster-overlay');
				if (overlay) {
					overlay.style.position = 'absolute';
					overlay.style.right = '';
					overlay.style.bottom = '';
					overlay.style.transform = 'translate(-50%, -50%)';
					overlay.style.maxWidth = '90%';
					overlay.style.width = 'max-content';
					overlay.style.zIndex = '10';

					const overlayX = state.overlayX !== undefined ? state.overlayX : 0.5;
					const overlayY = state.overlayY !== undefined ? state.overlayY : 0.85;

					overlay.style.left = `${overlayX * 100}%`;
					overlay.style.top = `${overlayY * 100}%`;
					{
						const EDGE = 8;
						const cW = logicalContainerWidth;
						const cH = logicalContainerHeight;
						const oW = overlay.offsetWidth;
						const oH = overlay.offsetHeight;
						if (cW > 0 && cH > 0 && oW > 0 && oH > 0) {
							const cx = Math.max((oW / 2 + EDGE) / cW, Math.min(1 - (oW / 2 + EDGE) / cW, overlayX));
							const cy = Math.max((oH / 2 + EDGE) / cH, Math.min(1 - (oH / 2 + EDGE) / cH, overlayY));
							overlay.style.left = `${cx * 100}%`;
							overlay.style.top = `${cy * 100}%`;
						}
					}

					const clonedOverlayBg = clonedDoc.querySelector('.overlay-bg');
					if (clonedOverlayBg && clonedContainer) {
						clonedContainer.appendChild(clonedOverlayBg);
						clonedOverlayBg.style.position = 'absolute';
						clonedOverlayBg.style.top = '0';
						clonedOverlayBg.style.left = '0';
						clonedOverlayBg.style.right = '0';
						clonedOverlayBg.style.bottom = '0';
						clonedOverlayBg.style.width = '100%';
						clonedOverlayBg.style.height = '100%';
						clonedOverlayBg.style.pointerEvents = 'none';
						clonedOverlayBg.style.zIndex = '1';
						clonedOverlayBg.style.display = 'none';
					}
				}

				const city = clonedDoc.querySelector('#display-city');
				if (city) {
					city.style.transform = 'none';
					city.style.color = textColor;
					city.style.fontFamily = state.cityFont;
				}

				const country = clonedDoc.querySelector('#display-country');
				if (country) {
					country.style.transform = 'none';
					country.style.color = textColor;
					country.style.fontFamily = state.countryFont;
					if (state.showCountry === false) country.style.display = 'none';
				}

				const coords = clonedDoc.querySelector('#display-coords');
				if (coords) {
					coords.style.transform = 'none';
					coords.style.color = textColor;
					coords.style.fontFamily = state.coordsFont;
					if (state.showCoords === false) coords.style.display = 'none';
				}

				const attr = clonedDoc.querySelector('#poster-attribution');
				if (attr) {
					attr.style.color = textColor;
					attr.style.opacity = '0.35';
				}

				const clonedDivider = clonedDoc.querySelector('#poster-divider');
				if (clonedDivider) {
					clonedDivider.style.transform = 'none';
					clonedDivider.style.backgroundColor = textColor;
					if (state.showCountry === false && state.showCoords === false) {
						clonedDivider.style.display = 'none';
					}
				}

				const matWidthLogical = state.matEnabled ? (state.matWidth / scale) : 0;
				applyPosterTextLayout({ overlay, city, country, coords, divider: clonedDivider, attribution: attr }, targetWidth, targetHeight, matWidthLogical, overlaySize);
			}
		});

		const isArtistic = state.renderMode === 'artistic';
		const activeTheme = isArtistic ? getSelectedArtisticTheme() : getSelectedTheme();
		const bgColor = activeTheme.background || activeTheme.bg || '#ffffff';

		const finalCanvas = document.createElement('canvas');
		finalCanvas.width = outputW;
		finalCanvas.height = outputH;
		const finalCtx = finalCanvas.getContext('2d');

		finalCtx.fillStyle = bgColor;
		finalCtx.fillRect(0, 0, finalCanvas.width, finalCanvas.height);

		if (snapshot) {
			let snapSrc = snapshot;
			try {
				const arr = snapshot.split(',');
				const mime = arr[0].match(/:(.*?);/)[1];
				const bstr = atob(arr[1]);
				let n = bstr.length;
				const u8 = new Uint8Array(n);
				while (n--) u8[n] = bstr.charCodeAt(n);
				snapSrc = URL.createObjectURL(new Blob([u8], { type: mime }));
			} catch (e) { }

			const snapImg = await loadImage(snapSrc);
			if (snapSrc.startsWith('blob:')) URL.revokeObjectURL(snapSrc);

			if (snapImg) {
				const matPx = state.matEnabled
					? Math.round(state.matWidth * finalCanvas.width / targetWidth)
					: 0;
				finalCtx.drawImage(
					snapImg,
					matPx, matPx,
					finalCanvas.width - 2 * matPx,
					finalCanvas.height - 2 * matPx
				);
			}
		}

		finalCtx.drawImage(overlayCanvas, 0, 0, finalCanvas.width, finalCanvas.height);

		const pngBlob = await canvasToPngBlobWithDpi(finalCanvas, EXPORT_DPI);
		const downloadUrl = URL.createObjectURL(pngBlob);
		const link = document.createElement('a');
		link.download = filename;
		link.href = downloadUrl;
		document.body.appendChild(link);
		link.click();
		link.remove();
		setTimeout(() => URL.revokeObjectURL(downloadUrl), 10000);
	} catch (error) {
		console.error('Export failed:', error);
		alert('Export failed. Please check internet connection or try again.');
	} finally {
		if (statusElement) statusElement.classList.add('hidden');
	}
}
