function renderPageOrPartial(req, res, options) {
	const {
		pageTemplate,
		partialTemplate,
		context = {},
		statusCode = 200
	} = options;

	const isHxRequest = req.get('HX-Request') === 'true';
	const template = isHxRequest ? partialTemplate : pageTemplate;

	return res.status(statusCode).render(template, context);
}

module.exports = {
	renderPageOrPartial
};
