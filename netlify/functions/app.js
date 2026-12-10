'use strict';
const serverless = require('serverless-http');
const { app, ready } = require('../../server');

const handler = serverless(app, { binary: false });

exports.handler = async (event, context) => {
  await ready;
  return handler(event, context);
};
