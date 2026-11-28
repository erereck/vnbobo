#!/usr/bin/env node
/** Executável: `npm run vnbobo -- <comando>` ou `node packages/cli/src/bin.ts <comando>`. */
import { main } from './index.ts';

process.exitCode = await main(process.argv.slice(2));
