function getMissing(keys, source) {
  return keys.filter((key) => {
    const value = source[key];
    return typeof value !== 'string' || value.trim() === '';
  });
}

function validateRuntimeConfig(env = process.env) {
  const isProduction = env.NODE_ENV === 'production';
  const requiredInProduction = ['MAIL_API_KEY', 'MAIL_FROM', 'PRAYER_TO_EMAIL'];
  const missingProductionVars = getMissing(requiredInProduction, env);

  if (isProduction && missingProductionVars.length > 0) {
    throw new Error(
      `Missing required environment variables for production: ${missingProductionVars.join(', ')}`
    );
  }

  if (!isProduction && missingProductionVars.length > 0) {
    console.warn(
      `Mail config not fully set (${missingProductionVars.join(', ')}). Prayer submissions may fail until configured.`
    );
  }

  if (env.EVENTS_SOURCE === 'google-calendar') {
    const { CALENDAR_ENV_VARS } = require('./events-source');
    const hasFeed = CALENDAR_ENV_VARS.some(({ name }) => typeof env[name] === 'string' && env[name].trim());
    if (!hasFeed) {
      console.warn('EVENTS_SOURCE is google-calendar but no calendar URL is set. Events will come from data/events.json.');
    }
  }

  return {
    isProduction,
    missingProductionVars
  };
}

module.exports = {
  validateRuntimeConfig
};
