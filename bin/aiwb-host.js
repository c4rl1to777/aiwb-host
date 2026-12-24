#!/usr/bin/env node
import('../src/cli/index.js').then((m) => m.main(process.argv.slice(2)));