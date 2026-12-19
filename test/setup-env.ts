// The engine words its reasons in the configured default language; the tests assert
// the English copy, so pin the locale before anything reads the config.
process.env.DEFAULT_LANG = 'en';
