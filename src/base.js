'use strict';
// Set BASE_PATH when the app is served under a sub-path (e.g. /ledger on alwaysdata).
module.exports = (process.env.BASE_PATH || '').replace(/\/+$/, '');
