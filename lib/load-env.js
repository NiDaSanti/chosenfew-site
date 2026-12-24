// Loads a local .env file if there is one (settings: docs/technical.md, section 14).
// Values already set in the environment, such as on the host, take priority.
// Tests skip it so local credentials never leak into test runs.
const fs = require('fs');
const path = require('path');

const envPath = path.join(__dirname, '..', '.env');

if (!process.env.NODE_TEST_CONTEXT && fs.existsSync(envPath)) {
	process.loadEnvFile(envPath);
}
