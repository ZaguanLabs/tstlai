const { TestEnvironment } = require('jest-environment-node');
const { JSDOM } = require('jsdom');

// Load jsdom's ESM dependencies with Node's native loader on every CI version.
// Keep Node's fetch and Web Streams so tests can connect directly to the real route.
module.exports = class DomTestEnvironment extends TestEnvironment {
  async setup() {
    await super.setup();
    this.global.JSDOM = JSDOM;
  }
};
