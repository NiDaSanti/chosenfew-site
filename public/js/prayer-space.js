// Prayer Space: each approved prayer is a star in a slowly turning 3D sky.
//
// The prayers come from the list on the page (already escaped by the server),
// so the sky and the readable list always match and nothing extra is loaded.
// Drag to turn the sky, choose a star to read its prayer. With animations off
// (footer switch or the device's "reduce motion" setting) the sky holds still
// and only moves when dragged. Without JavaScript the list is the whole page.
(() => {
	const space = document.querySelector('[data-prayer-space]');
	const canvas = space?.querySelector('[data-space-canvas]');
	const ctx = canvas?.getContext('2d');
	if (!space || !ctx) return;

	const root = document.documentElement;
	const card = space.querySelector('[data-space-card]');
	const cardText = card.querySelector('[data-card-text]');
	const cardMeta = card.querySelector('[data-card-meta]');
	const cardCount = card.querySelector('[data-card-count]');
	const prayButton = card.querySelector('[data-card-pray]');
	const prayLabel = card.querySelector('[data-card-pray-label]');
	const randomButton = space.querySelector('[data-space-random]');
	const nextButton = card.querySelector('[data-card-next]');
	const cardTitle = card.querySelector('#space-card-title');
	const tip = space.querySelector('[data-space-tip]');
	const params = new URLSearchParams(window.location.search);
	const DAY_MS = 24 * 60 * 60 * 1000;

	space.querySelector('[data-space-hint]')?.removeAttribute('hidden');
	space.querySelector('[data-space-actions]')?.removeAttribute('hidden');

	// ---- Data --------------------------------------------------------------

	const items = [...document.querySelectorAll('[data-prayer-list] [data-prayer-id]')];

	// Small seeded random numbers, so every prayer keeps its place in the sky.
	const hashString = (value) => {
		let h = 2166136261;
		for (let i = 0; i < value.length; i += 1) {
			h ^= value.charCodeAt(i);
			h = Math.imul(h, 16777619);
		}
		return h >>> 0;
	};
	const seeded = (seed) => () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	const pointInShell = (rand, inner, outer, flatten) => {
		const theta = rand() * Math.PI * 2;
		const phi = Math.acos(2 * rand() - 1);
		const r = inner + (outer - inner) * Math.cbrt(rand());
		return {
			x: r * Math.sin(phi) * Math.cos(theta),
			y: r * Math.cos(phi) * flatten,
			z: r * Math.sin(phi) * Math.sin(theta)
		};
	};

	const STAR_COLORS = ['#fff6e0', '#ffe4a8', '#ddd2ff', '#c3d6ff'];

	const stars = items.map((item) => {
		const rand = seeded(hashString(item.dataset.prayerId));
		const prayed = Number.parseInt(item.dataset.prayed, 10) || 0;
		const posted = Date.parse(item.querySelector('[data-prayer-date]')?.getAttribute('datetime') || '');
		return {
			...pointInShell(rand, 0.35, 1, 0.8),
			id: item.dataset.prayerId,
			item,
			text: item.querySelector('[data-prayer-text]')?.textContent.trim() || '',
			name: item.querySelector('[data-prayer-name]')?.textContent.trim() || 'Anonymous',
			date: item.querySelector('[data-prayer-date]')?.textContent.trim() || '',
			prayed,
			// Prayers from the last day glow a little brighter.
			fresh: Number.isFinite(posted) && Date.now() - posted < DAY_MS,
			bornAt: null,
			color: STAR_COLORS[Math.floor(rand() * STAR_COLORS.length)],
			size: 1.7 + rand() * 1.1 + Math.min(Math.log2(prayed + 1) * 0.35, 1.6),
			phase: rand() * Math.PI * 2,
			speed: 0.6 + rand() * 1.2,
			sx: 0,
			sy: 0,
			depth: 0,
			radius: 0
		};
	});

	const dustRand = seeded(20270308);
	const dust = Array.from({ length: stars.length ? 420 : 620 }, () => ({
		...pointInShell(dustRand, 1.6, 3.6, 1),
		alpha: 0.25 + dustRand() * 0.55,
		size: dustRand() < 0.9 ? 1 : 1.6
	}));

	// One soft glow per colour, drawn once and reused for every star.
	const sprites = new Map(STAR_COLORS.map((color) => {
		const sprite = document.createElement('canvas');
		sprite.width = sprite.height = 64;
		const g = sprite.getContext('2d');
		const gradient = g.createRadialGradient(32, 32, 0, 32, 32, 32);
		gradient.addColorStop(0, 'rgba(255,255,255,1)');
		gradient.addColorStop(0.12, color);
		gradient.addColorStop(0.35, `${color}55`);
		gradient.addColorStop(1, `${color}00`);
		g.fillStyle = gradient;
		g.fillRect(0, 0, 64, 64);
		return [color, sprite];
	}));

	// ---- View --------------------------------------------------------------

	const CAMERA_DISTANCE = 2.7;
	const MAX_PITCH = 1.3;
	const view = { yaw: 0.6, pitch: -0.18, targetYaw: null, targetPitch: null, vYaw: 0, vPitch: 0 };
	let width = 0;
	let height = 0;
	let focal = 1;
	let stretch = 1;
	// On narrow screens the open card covers the lower sky, so the view slides up.
	let offsetY = 0;
	// The title sits top left, so the middle of the sky sits a little right and down.
	let centerX = 0;
	let centerY = 0;
	let dpr = 1;
	let selected = null;
	let dirty = true;

	const motionOn = () => root.getAttribute('data-motion') !== 'reduce';
	const clampPitch = (value) => Math.max(-MAX_PITCH, Math.min(MAX_PITCH, value));
	const wrapAngle = (value) => Math.atan2(Math.sin(value), Math.cos(value));

	const resize = () => {
		const rect = space.getBoundingClientRect();
		dpr = Math.min(window.devicePixelRatio || 1, 2);
		width = rect.width;
		height = rect.height;
		canvas.width = Math.round(width * dpr);
		canvas.height = Math.round(height * dpr);
		focal = Math.min(width, height * 1.25) * 0.95;
		// On wide screens the sky spreads sideways instead of bunching in the middle.
		stretch = Math.max(1, Math.min(1.9, width / (height * 1.15)));
		centerX = width / 2 + (width >= 992 ? width * 0.06 : 0);
		centerY = height / 2 + height * (width < 768 ? 0.14 : 0.07);
		dirty = true;
	};

	const project = (p, cosY, sinY, cosP, sinP) => {
		const x1 = p.x * cosY - p.z * sinY;
		const z1 = p.x * sinY + p.z * cosY;
		const y2 = p.y * cosP - z1 * sinP;
		const z2 = p.y * sinP + z1 * cosP + CAMERA_DISTANCE;
		const scale = focal / z2;
		return { x: centerX + x1 * scale * stretch, y: centerY + offsetY + y2 * scale, z: z2, scale: CAMERA_DISTANCE / z2 };
	};

	const draw = (time) => {
		const cosY = Math.cos(view.yaw);
		const sinY = Math.sin(view.yaw);
		const cosP = Math.cos(view.pitch);
		const sinP = Math.sin(view.pitch);
		const twinkle = motionOn();

		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, width, height);

		// Far-off dust turns more slowly, which gives the sky its depth.
		const dustCosY = Math.cos(view.yaw * 0.4);
		const dustSinY = Math.sin(view.yaw * 0.4);
		ctx.fillStyle = '#ffffff';
		for (const d of dust) {
			const p = project(d, dustCosY, dustSinY, cosP, sinP);
			if (p.z <= 0.1 || p.x < 0 || p.y < 0 || p.x > width || p.y > height) continue;
			ctx.globalAlpha = d.alpha * Math.min(1, p.scale * 1.6);
			ctx.fillRect(p.x, p.y, d.size, d.size);
		}

		drawShootingStar(time);

		for (const star of stars) {
			const p = project(star, cosY, sinY, cosP, sinP);
			star.sx = p.x;
			star.sy = p.y;
			star.depth = p.z;
			star.radius = star.size * (0.55 + p.scale * 0.75) * (star.fresh ? 1.25 : 1) * birthScale(star, time);
		}

		// Far stars first, so near ones glow on top.
		const order = stars.slice().sort((a, b) => b.depth - a.depth);
		for (const star of order) {
			if (star.depth <= 0.2) continue;
			const near = Math.max(0, Math.min(1, (CAMERA_DISTANCE + 1 - star.depth) / 2));
			const flicker = twinkle ? 0.8 + 0.2 * Math.sin(time * 0.001 * star.speed + star.phase) : 1;
			if (star.radius <= 0.05) continue;
			const glow = star.radius * 7;
			ctx.globalAlpha = (0.45 + near * 0.55) * flicker;
			ctx.drawImage(sprites.get(star.color), star.sx - glow / 2, star.sy - glow / 2, glow, glow);
		}

		// A just-posted star arrives with a ring of light.
		for (const star of stars) {
			if (star.bornAt === null || star.depth <= 0.2) continue;
			const age = (time - star.bornAt) / 1800;
			if (age >= 1 || !twinkle) continue;
			ctx.globalAlpha = 0.8 * (1 - age);
			ctx.strokeStyle = '#fff6e0';
			ctx.lineWidth = 2;
			ctx.beginPath();
			ctx.arc(star.sx, star.sy, 8 + age * 70, 0, Math.PI * 2);
			ctx.stroke();
		}

		if (selected && selected.depth > 0.2) {
			const pulse = twinkle ? 1 + 0.12 * Math.sin(time * 0.004) : 1;
			ctx.globalAlpha = 0.9;
			ctx.strokeStyle = '#e9d98f';
			ctx.lineWidth = 1.5;
			ctx.beginPath();
			ctx.arc(selected.sx, selected.sy, (selected.radius * 3 + 6) * pulse, 0, Math.PI * 2);
			ctx.stroke();
		}

		ctx.globalAlpha = 1;
	};

	// New star: grows in over a moment (instantly with animations off).
	const birthScale = (star, time) => {
		if (star.bornAt === null || !motionOn()) return 1;
		if (star.bornAt < 0) star.bornAt = time;
		const t = Math.min(1, (time - star.bornAt) / 900);
		const back = 1.7;
		return 1 + (back + 1) * Math.pow(t - 1, 3) + back * Math.pow(t - 1, 2);
	};

	// Now and then a shooting star crosses the far sky (animations on only).
	let shooting = null;
	let nextShootingAt = 4000 + Math.random() * 6000;
	const drawShootingStar = (time) => {
		if (!motionOn()) {
			shooting = null;
			return;
		}
		if (!shooting && time > nextShootingAt) {
			const fromLeft = Math.random() < 0.5;
			shooting = {
				start: time,
				x: width * (fromLeft ? 0.1 + Math.random() * 0.3 : 0.6 + Math.random() * 0.3),
				y: height * (0.08 + Math.random() * 0.3),
				dx: (fromLeft ? 1 : -1) * width * (0.25 + Math.random() * 0.15),
				dy: height * (0.12 + Math.random() * 0.12)
			};
		}
		if (!shooting) return;
		const t = (time - shooting.start) / 1100;
		if (t >= 1) {
			shooting = null;
			nextShootingAt = time + 7000 + Math.random() * 9000;
			return;
		}
		const ease = 1 - Math.pow(1 - t, 2);
		const headX = shooting.x + shooting.dx * ease;
		const headY = shooting.y + shooting.dy * ease;
		const tailX = headX - shooting.dx * 0.22;
		const tailY = headY - shooting.dy * 0.22;
		const gradient = ctx.createLinearGradient(tailX, tailY, headX, headY);
		gradient.addColorStop(0, 'rgba(255,255,255,0)');
		gradient.addColorStop(1, 'rgba(255,248,230,0.85)');
		ctx.globalAlpha = Math.sin(Math.PI * t);
		ctx.strokeStyle = gradient;
		ctx.lineWidth = 1.4;
		ctx.beginPath();
		ctx.moveTo(tailX, tailY);
		ctx.lineTo(headX, headY);
		ctx.stroke();
	};

	// ---- Motion loop -------------------------------------------------------

	let running = false;
	let onScreen = true;
	let last = 0;

	const step = (time) => {
		if (!running) return;
		const dt = Math.min(64, time - (last || time));
		last = time;
		const animate = motionOn();

		const targetOffset = selected && width < 768 ? -Math.min(card.offsetHeight / 2, height * 0.3) : 0;
		if (Math.abs(targetOffset - offsetY) > 0.5) {
			offsetY += (targetOffset - offsetY) * (animate ? Math.min(1, dt * 0.006) : 1);
			dirty = true;
		} else {
			offsetY = targetOffset;
		}

		if (view.targetYaw !== null) {
			// Glide to the chosen star (or jump there with animations off).
			const k = animate ? Math.min(1, dt * 0.005) : 1;
			const dYaw = wrapAngle(view.targetYaw - view.yaw);
			const dPitch = view.targetPitch - view.pitch;
			view.yaw += dYaw * k;
			view.pitch += dPitch * k;
			if (Math.abs(dYaw) < 0.001 && Math.abs(dPitch) < 0.001) view.targetYaw = view.targetPitch = null;
			dirty = true;
		} else if (!dragging && animate) {
			// Gentle drift, plus the spin left over from a drag.
			view.yaw += view.vYaw * dt + (selected ? 0 : 0.00005 * dt);
			view.pitch = clampPitch(view.pitch + view.vPitch * dt);
			view.vYaw *= 0.94;
			view.vPitch *= 0.94;
			dirty = true;
		}

		if (dirty || animate) {
			draw(time);
			dirty = false;
		}
		window.requestAnimationFrame(step);
	};

	const updateRunning = () => {
		const shouldRun = onScreen && document.visibilityState === 'visible';
		if (shouldRun && !running) {
			running = true;
			last = 0;
			window.requestAnimationFrame(step);
		} else if (!shouldRun) {
			running = false;
		}
	};

	// ---- Picking a star ----------------------------------------------------

	const starAt = (x, y) => {
		let best = null;
		let bestDistance = Infinity;
		for (const star of stars) {
			if (star.depth <= 0.2) continue;
			const reach = Math.max(14, star.radius * 3.5);
			const distance = Math.hypot(star.sx - x, star.sy - y);
			if (distance <= reach && distance - star.depth * 2 < bestDistance) {
				best = star;
				bestDistance = distance - star.depth * 2;
			}
		}
		return best;
	};

	let prayedIds = new Set();
	try {
		prayedIds = new Set(JSON.parse(localStorage.getItem('cf-prayed') || '[]'));
	} catch {}

	const describeCount = (count) => {
		if (!count) return 'Be the first to pray for this.';
		return count === 1 ? '1 person has prayed for this.' : `${count} people have prayed for this.`;
	};

	const renderCard = (star) => {
		cardTitle.textContent = star.bornAt !== null ? 'Your prayer' : 'A prayer';
		cardText.textContent = star.text;
		cardMeta.textContent = [star.name, star.date].filter(Boolean).join(' · ');
		cardCount.textContent = describeCount(star.prayed);
		const done = prayedIds.has(star.id);
		prayButton.disabled = done;
		prayLabel.textContent = done ? 'You prayed for this' : 'I prayed for this';
	};

	let returnFocus = null;

	const openStar = (star, { focus = false } = {}) => {
		selected = star;
		hideTip();
		renderCard(star);
		card.hidden = false;
		space.classList.add('has-card');
		stars.forEach((s) => s.item.classList.toggle('is-current', s === star));
		// Bring the star round to the middle of the sky.
		const rho = Math.hypot(star.x, star.z);
		view.targetYaw = Math.atan2(star.x, star.z) + Math.PI;
		view.targetPitch = clampPitch(Math.atan2(-star.y, rho));
		view.vYaw = view.vPitch = 0;
		dirty = true;
		if (focus) card.focus();
	};

	const closeCard = () => {
		if (card.hidden) return;
		card.hidden = true;
		space.classList.remove('has-card');
		selected?.item.classList.remove('is-current');
		selected = null;
		dirty = true;
		if (returnFocus) {
			returnFocus.focus();
			returnFocus = null;
		}
	};

	card.querySelector('[data-space-close]').addEventListener('click', closeCard);
	card.addEventListener('keydown', (event) => {
		if (event.key === 'Escape') closeCard();
	});

	const showRandom = () => {
		if (!stars.length) return;
		const choices = stars.length > 1 ? stars.filter((s) => s !== selected) : stars;
		openStar(choices[Math.floor(Math.random() * choices.length)], { focus: true });
	};
	randomButton?.addEventListener('click', () => {
		returnFocus = randomButton;
		showRandom();
	});
	if (stars.length > 1) {
		nextButton.hidden = false;
		nextButton.addEventListener('click', showRandom);
	}

	prayButton.addEventListener('click', async () => {
		const star = selected;
		if (!star || prayedIds.has(star.id)) return;
		prayButton.disabled = true;
		try {
			const response = await fetch(`/prayer-space/${encodeURIComponent(star.id)}/prayed`, {
				method: 'POST',
				headers: { Accept: 'application/json' },
				credentials: 'same-origin',
				cache: 'no-store'
			});
			if (!response.ok) throw new Error('not saved');
			const { count } = await response.json();
			star.prayed = Number(count) || star.prayed + 1;
			const listCount = star.item.querySelector('[data-prayer-count]');
			if (listCount) listCount.textContent = star.prayed === 1 ? '· 1 person prayed' : `· ${star.prayed} people prayed`;
			prayedIds.add(star.id);
			try {
				localStorage.setItem('cf-prayed', JSON.stringify([...prayedIds].slice(-500)));
			} catch {}
			if (selected === star) {
				renderCard(star);
				cardCount.textContent = `Thank you for praying. ${describeCount(star.prayed)}`;
			}
		} catch {
			if (selected === star) {
				prayButton.disabled = false;
				cardCount.textContent = "That didn't go through. Please try again in a moment.";
			}
		}
	});

	// ---- Hover preview (mouse only) ----------------------------------------

	let tipStar = null;
	function showTip(star) {
		if (!tip) return;
		if (tipStar !== star) {
			tipStar = star;
			tip.textContent = star.text.length > 90 ? `${star.text.slice(0, 89).trimEnd()}…` : star.text;
		}
		tip.style.setProperty('--tip-x', `${Math.min(Math.max(star.sx, 130), width - 130)}px`);
		tip.style.setProperty('--tip-y', `${Math.max(star.sy, 70)}px`);
		tip.hidden = false;
	}
	function hideTip() {
		if (!tip || tip.hidden) return;
		tip.hidden = true;
		tipStar = null;
	}

	// ---- Dragging ----------------------------------------------------------

	let dragging = false;
	let pointerStart = null;
	let lastPointer = null;

	const localPoint = (event) => {
		const rect = canvas.getBoundingClientRect();
		return { x: event.clientX - rect.left, y: event.clientY - rect.top, t: event.timeStamp };
	};

	canvas.addEventListener('pointerdown', (event) => {
		if (event.button !== 0) return;
		pointerStart = lastPointer = localPoint(event);
		view.targetYaw = view.targetPitch = null;
		view.vYaw = view.vPitch = 0;
		canvas.setPointerCapture(event.pointerId);
	});

	canvas.addEventListener('pointermove', (event) => {
		const point = localPoint(event);
		if (!pointerStart) {
			const star = starAt(point.x, point.y);
			space.classList.toggle('is-over-star', Boolean(star));
			if (event.pointerType === 'mouse' && star && star !== selected) showTip(star);
			else hideTip();
			return;
		}
		hideTip();
		if (!dragging && Math.hypot(point.x - pointerStart.x, point.y - pointerStart.y) > 5) {
			dragging = true;
			space.classList.add('is-dragging');
		}
		if (!dragging) return;
		const dx = point.x - lastPointer.x;
		const dy = point.y - lastPointer.y;
		const dt = Math.max(1, point.t - lastPointer.t);
		const turn = 2.6 / Math.max(width, 1);
		view.yaw += dx * turn;
		view.pitch = clampPitch(view.pitch - dy * turn);
		view.vYaw = (dx * turn) / dt;
		view.vPitch = (-dy * turn) / dt;
		lastPointer = point;
		dirty = true;
	});

	const endPointer = (event) => {
		if (!pointerStart) return;
		const point = localPoint(event);
		if (!dragging && event.type === 'pointerup') {
			const star = starAt(point.x, point.y);
			if (star) {
				returnFocus = null;
				openStar(star);
			} else {
				closeCard();
			}
		}
		if (event.type === 'pointercancel' || point.t - lastPointer.t > 80) view.vYaw = view.vPitch = 0;
		dragging = false;
		pointerStart = lastPointer = null;
		space.classList.remove('is-dragging');
	};
	canvas.addEventListener('pointerup', endPointer);
	canvas.addEventListener('pointercancel', endPointer);
	canvas.addEventListener('pointerleave', () => {
		space.classList.remove('is-over-star');
		hideTip();
	});

	// ---- Start -------------------------------------------------------------

	resize();
	if ('ResizeObserver' in window) new ResizeObserver(resize).observe(space);
	else window.addEventListener('resize', resize);

	if ('IntersectionObserver' in window) {
		new IntersectionObserver((entries) => {
			onScreen = entries[0].isIntersecting;
			updateRunning();
		}).observe(space);
	}
	document.addEventListener('visibilitychange', updateRunning);
	new MutationObserver(() => { dirty = true; }).observe(root, { attributes: true, attributeFilter: ['data-motion'] });

	// Just posted (?new=<id>): the new star is born and opens. A #prayer-<id>
	// link opens that star too.
	const newId = params.get('new');
	const born = newId && stars.find((s) => s.id === newId);
	const linked = born || stars.find((s) => `#prayer-${s.id}` === window.location.hash);
	if (born) born.bornAt = -1;
	if (linked) openStar(linked);
	if (born) cardCount.textContent = 'Your star is in the sky. Thank you for sharing.';

	updateRunning();
})();

// The rest of the page: a shorter list, the character counter, and the
// "Add your prayer" links. Everything here works without it too.
(() => {
	// Show the newest prayers first, the rest on request.
	const list = document.querySelector('[data-prayer-list]');
	const SHOWN = 12;
	const items = list ? [...list.children] : [];
	if (items.length > SHOWN) {
		const target = window.location.hash.startsWith('#prayer-') ? document.getElementById(window.location.hash.slice(1)) : null;
		const hidden = items.slice(SHOWN).filter((item) => item !== target);
		hidden.forEach((item) => item.classList.add('is-collapsed'));
		if (hidden.length) {
			const more = document.createElement('button');
			more.type = 'button';
			more.className = 'btn btn-outline-primary cf-prayer-more';
			more.textContent = `Show ${hidden.length} more ${hidden.length === 1 ? 'prayer' : 'prayers'}`;
			more.addEventListener('click', () => {
				hidden.forEach((item) => item.classList.remove('is-collapsed'));
				hidden[0].setAttribute('tabindex', '-1');
				hidden[0].focus();
				more.remove();
			});
			list.after(more);
		}
	}

	// Characters left, shown once the prayer gets long.
	const field = document.querySelector('[data-char-count]');
	const counter = field && document.getElementById(field.dataset.charCount);
	if (field && counter) {
		const max = Number(field.getAttribute('maxlength')) || 1000;
		const update = () => {
			const left = max - field.value.length;
			counter.hidden = field.value.length < max * 0.6;
			counter.textContent = `${left} ${left === 1 ? 'character' : 'characters'} left`;
			counter.classList.toggle('is-near', left <= 100);
		};
		field.addEventListener('input', update);
		update();
	}

	// "Add your prayer" jumps to the form and puts the cursor in it.
	document.querySelectorAll('[data-share-link]').forEach((link) => {
		link.addEventListener('click', (event) => {
			if (!field) return;
			event.preventDefault();
			document.getElementById('share-prayer')?.scrollIntoView({ block: 'start' });
			field.focus({ preventScroll: true });
		});
	});
})();
