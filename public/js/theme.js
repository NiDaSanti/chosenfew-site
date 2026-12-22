// Runs in <head>, before the page paints, so there is no flash of the wrong
// theme or of content that is about to animate in.
// A saved choice wins; otherwise follow the device setting.
(() => {
	const root = document.documentElement;
	let theme;
	let motion;
	try {
		theme = localStorage.getItem('cf-theme');
		motion = localStorage.getItem('cf-motion');
	} catch {}
	if (theme !== 'light' && theme !== 'dark') {
		theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
	}
	if (motion !== 'full' && motion !== 'reduce') {
		motion = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduce' : 'full';
	}
	root.setAttribute('data-bs-theme', theme);
	// Animations only run when this says "full". Without JavaScript there is
	// no attribute, so nothing animates and nothing starts hidden.
	root.setAttribute('data-motion', motion);
})();
