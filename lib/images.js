// Responsive images: reads data/image-variants.json (written by
// scripts/optimize-images.py) and turns an image path into a srcset list, so
// browsers download the smallest copy that still looks sharp. Images that
// have not been processed simply have no srcset and load at full size.
const fs = require('fs');
const path = require('path');

const MANIFEST_PATH = path.join(__dirname, '..', 'data', 'image-variants.json');

let manifest = null;

function loadManifest() {
	if (manifest) return manifest;
	try {
		manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
	} catch {
		manifest = {};
	}
	return manifest;
}

function srcset(src) {
	const entry = typeof src === 'string' ? loadManifest()[src] : null;
	if (!entry || !Array.isArray(entry.variants) || entry.variants.length < 2) return '';
	return entry.variants.map((v) => `${v.src} ${v.width}w`).join(', ');
}

// Smallest copy at least `minWidth` wide (falls back to the original).
function sized(src, minWidth) {
	const entry = typeof src === 'string' ? loadManifest()[src] : null;
	if (!entry || !Array.isArray(entry.variants)) return src;
	const match = entry.variants.find((v) => v.width >= minWidth);
	return match ? match.src : src;
}

module.exports = { srcset, sized };
