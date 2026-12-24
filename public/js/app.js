(() => {
	// Light/dark theme toggle. The button stays hidden without JavaScript.
	const root = document.documentElement;
	const toggle = document.querySelector('[data-theme-toggle]');
	const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

	const applyTheme = (theme) => {
		root.setAttribute('data-bs-theme', theme);
		toggle?.setAttribute('aria-pressed', String(theme === 'dark'));
	};

	if (toggle) {
		toggle.hidden = false;
		applyTheme(root.getAttribute('data-bs-theme') || 'light');

		toggle.addEventListener('click', () => {
			const next = root.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark';
			applyTheme(next);
			try {
				localStorage.setItem('cf-theme', next);
			} catch {}
		});
	}

	systemDark.addEventListener('change', (event) => {
		let saved = null;
		try {
			saved = localStorage.getItem('cf-theme');
		} catch {}
		if (!saved) applyTheme(event.matches ? 'dark' : 'light');
	});

	// Animations. They follow the device's "reduce motion" setting until the
	// visitor picks on or off with the switch in the footer.
	const motionToggle = document.querySelector('[data-motion-toggle]');
	const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

	const applyMotion = (motion) => {
		root.setAttribute('data-motion', motion);
		if (motionToggle) {
			const on = motion !== 'reduce';
			motionToggle.setAttribute('aria-checked', String(on));
			motionToggle.querySelector('[data-motion-state]').textContent = on ? 'On' : 'Off';
		}
		if (motion === 'reduce') revealAll();
	};

	// Sections ease in as they scroll into view. Content is only hidden once
	// this script is running (the cf-reveal-ready class), so a failed script
	// never leaves anything invisible.
	const revealTargets = [
		'.cf-section-head', '.cf-card', '.cf-feature', '.cf-feature-photo', '.cf-panel',
		'.cf-form-card', '.cf-team > li', '.cf-thumb', '.cf-mosaic > *', '.cf-verse',
		'.cf-cta .container', '.cf-stats > *', '.cf-events > *', '.cf-scripture',
		'.cf-video', '.cf-empty', '.cf-trust ul', '.cf-chart',
	].join(', ');
	const pending = [...document.querySelectorAll(revealTargets)].filter(
		(el) => !el.closest('.cf-hero, .cf-page-head') && !el.parentElement.closest(revealTargets),
	);

	function revealAll() {
		pending.forEach((el) => el.classList.add('is-visible'));
	}

	if ('IntersectionObserver' in window && pending.length) {
		pending.forEach((el) => {
			el.classList.add('cf-reveal-target');
			// Neighbours that appear together follow one another, a beat apart.
			const siblings = [...el.parentElement.children].filter((child) => pending.includes(child));
			const step = Math.min(siblings.indexOf(el), 4);
			if (step > 0) el.style.setProperty('--cf-delay', `${step * 80}ms`);
		});

		const observer = new IntersectionObserver((entries) => {
			entries.forEach((entry) => {
				if (!entry.isIntersecting) return;
				entry.target.classList.add('is-visible');
				observer.unobserve(entry.target);
			});
		}, { rootMargin: '0px 0px -8% 0px' });

		pending.forEach((el) => observer.observe(el));
		root.classList.add('cf-reveal-ready');
	}

	if (motionToggle) {
		motionToggle.hidden = false;
		applyMotion(root.getAttribute('data-motion') || 'full');

		motionToggle.addEventListener('click', () => {
			const next = root.getAttribute('data-motion') === 'reduce' ? 'full' : 'reduce';
			applyMotion(next);
			try {
				localStorage.setItem('cf-motion', next);
			} catch {}
		});
	}

	reducedMotion.addEventListener('change', (event) => {
		let saved = null;
		try {
			saved = localStorage.getItem('cf-motion');
		} catch {}
		if (!saved) applyMotion(event.matches ? 'reduce' : 'full');
	});

	// Gallery viewer: open the carousel on the photo that was clicked and keep
	// the "Photo X of Y" heading in step. Without JavaScript, each thumbnail
	// is a plain link to the full-size image.
	const viewer = document.getElementById('galleryViewer');
	if (viewer) {
		const slides = [...viewer.querySelectorAll('.carousel-item')];
		const position = viewer.querySelector('[data-viewer-position]');
		const show = (index) => {
			slides.forEach((slide, i) => slide.classList.toggle('active', i === index));
			if (position) position.textContent = String(index + 1);
		};

		viewer.addEventListener('show.bs.modal', (event) => {
			show(Number(event.relatedTarget?.dataset.index) || 0);
		});
		viewer.addEventListener('slid.bs.carousel', (event) => {
			if (position) position.textContent = String(event.to + 1);
		});
	}

	// Swap a video thumbnail for the embedded player. Without JS (or if the
	// request fails) the link simply opens the video on YouTube.
	document.addEventListener('click', async (event) => {
		const link = event.target.closest('[data-video-player]');
		if (!link || event.metaKey || event.ctrlKey || event.shiftKey) return;

		event.preventDefault();

		try {
			const response = await fetch(link.dataset.videoPlayer);
			if (!response.ok) throw new Error('Player unavailable');

			const template = document.createElement('template');
			template.innerHTML = await response.text();
			const iframe = template.content.querySelector('iframe');
			iframe.src += '?autoplay=1';

			link.replaceWith(iframe);
			iframe.focus();
		} catch {
			window.location.assign(link.href);
		}
	});

	// Long event descriptions show four lines with a "Read more" button.
	// Without JavaScript the whole description simply shows.
	const setupEventDescriptions = (scope) => {
		scope.querySelectorAll('[data-event-desc]').forEach((desc) => {
			desc.classList.add('is-clamped');
			const button = desc.parentElement.querySelector('[data-event-more]');
			if (!button) return;
			if (desc.scrollHeight > desc.clientHeight + 1) {
				button.hidden = false;
			} else {
				desc.classList.remove('is-clamped');
				button.hidden = true;
			}
		});
	};
	document.addEventListener('click', (event) => {
		const button = event.target.closest('[data-event-more]');
		if (!button) return;
		const desc = document.getElementById(button.getAttribute('aria-controls'));
		if (!desc) return;
		const open = desc.classList.toggle('is-clamped') === false;
		button.setAttribute('aria-expanded', String(open));
		button.textContent = open ? 'Show less' : 'Read more';
	});
	const eventsOnPage = document.querySelector('.cf-events');
	if (eventsOnPage) setupEventDescriptions(eventsOnPage);

	// Live events: while the Events page is open (and the tab is visible),
	// re-check the list at the server's refresh interval and when the visitor
	// comes back to the tab. The server sends the list only (HX-Request), already
	// escaped. Without JavaScript the page simply shows the list as loaded.
	// Lists are compared by their text, because this script adds classes to the
	// page's copy (reveal animation, "Read more"): only real changes swap it in.
	const eventList = document.querySelector('#event-list[data-live-refresh]');
	if (eventList) {
		const interval = Math.max(Number.parseInt(eventList.dataset.liveRefresh, 10) || 60000, 15000);
		const signature = (node) => {
			const copy = node.cloneNode(true);
			copy.querySelectorAll('[data-event-more]').forEach((el) => el.remove());
			return copy.textContent.replace(/\s+/g, ' ').trim();
		};
		let lastSignature = signature(eventList);
		let busy = false;

		const refreshEvents = async () => {
			if (busy || document.visibilityState !== 'visible') return;
			busy = true;
			try {
				const response = await fetch(window.location.href, {
					headers: { 'HX-Request': 'true' },
					cache: 'no-store',
					credentials: 'same-origin'
				});
				if (!response.ok) return;
				const html = (await response.text()).trim();
				if (!html) return;
				const incoming = document.createElement('template');
				incoming.innerHTML = html;
				const next = signature(incoming.content);
				if (next !== lastSignature) {
					eventList.innerHTML = html;
					lastSignature = next;
					setupEventDescriptions(eventList);
				}
			} catch {
				// Offline or the server is restarting: try again next time.
			} finally {
				busy = false;
			}
		};

		window.setInterval(refreshEvents, interval);
		document.addEventListener('visibilitychange', refreshEvents);
	}
})();
