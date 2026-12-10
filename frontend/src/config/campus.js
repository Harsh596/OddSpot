// frontend/src/config/campus.js
// Campus-first configuration driven by optional VITE_CAMPUS_* environment variables.

function parseNumber(val, fallback) {
  if (val === undefined || val === null || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function parseCampusSectors(raw, defaultRadius = 1500) {
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (s) =>
          s &&
          typeof s.name === 'string' &&
          s.name.trim() &&
          Number.isFinite(Number(s.lat)) &&
          Number.isFinite(Number(s.lng))
      )
      .map((s) => ({
        name: s.name.trim(),
        lat: Number(s.lat),
        lng: Number(s.lng),
        radius: parseNumber(s.radius, defaultRadius),
        flag: s.flag || '🎓',
        country: (import.meta.env.VITE_CAMPUS_COUNTRY || '').trim() || 'Campus',
        isCampusSector: true,
      }));
  } catch {
    return [];
  }
}

const rawName = (import.meta.env.VITE_CAMPUS_NAME || '').trim();
const rawLat = import.meta.env.VITE_CAMPUS_LAT;
const rawLng = import.meta.env.VITE_CAMPUS_LNG;
const hasCampusCoords =
  rawLat !== undefined &&
  rawLng !== undefined &&
  rawLat !== '' &&
  rawLng !== '' &&
  Number.isFinite(Number(rawLat)) &&
  Number.isFinite(Number(rawLng));

const defaultRadius = parseNumber(
  import.meta.env.VITE_CAMPUS_RADIUS_M,
  hasCampusCoords ? 2000 : 10000
);

export const CAMPUS_CONFIG = {
  configured: Boolean(rawName || hasCampusCoords),
  name: rawName || 'Campus Hub',
  city: (import.meta.env.VITE_CAMPUS_CITY || '').trim(),
  country: (import.meta.env.VITE_CAMPUS_COUNTRY || '').trim(),
  lat: hasCampusCoords ? Number(rawLat) : 12.9716,
  lng: hasCampusCoords ? Number(rawLng) : 77.5946,
  defaultRadius,
};

export const CAMPUS_SECTORS = parseCampusSectors(
  import.meta.env.VITE_CAMPUS_SECTORS,
  Math.min(defaultRadius, 2000)
);

export function getExplorePresets(fallbackCities = []) {
  const campusEntry = CAMPUS_CONFIG.configured
    ? [
        {
          name: CAMPUS_CONFIG.name,
          lat: CAMPUS_CONFIG.lat,
          lng: CAMPUS_CONFIG.lng,
          radius: CAMPUS_CONFIG.defaultRadius,
          country: CAMPUS_CONFIG.country || 'Campus',
          flag: '🎓',
          isCampusSector: true,
        },
      ]
    : [];

  return [...campusEntry, ...CAMPUS_SECTORS, ...fallbackCities];
}
