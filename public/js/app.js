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
})();
