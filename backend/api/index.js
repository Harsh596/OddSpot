const path = require('path');
require('dotenv').config();
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { app } = require('../app');
const { connect } = require('../db');
const { validateJwtConfig } = require('../services/token');
const { validateFuzzConfig } = require('../utils/fuzzLocation');

let configValidated = false;

module.exports = async function handler(req, res) {
  if (!configValidated) {
    validateJwtConfig();
    validateFuzzConfig();
    configValidated = true;
  }

  await connect();
  return app(req, res);
};
