import {build} from 'vite';
import {finalize} from './finalize.mjs';
import {context} from 'esbuild';

// Finalize every output before Devvit observes a completed rebuild. Passing
// --watch to `npm run build` previously passed it to the finalizer, not Vite.
const server=await context({entryPoints:['src/server/index.ts'],bundle:true,platform:'node',target:'node22',format:'cjs',outfile:'dist/server/index.cjs',logLevel:'info'});
await server.rebuild();await server.watch();
await build({plugins:[{name:'devvit-finalize',closeBundle:finalize}],build:{watch:{}}});
