import {build,context} from 'esbuild';
export const serverOptions={entryPoints:['src/server/index.ts'],bundle:true,platform:'node',target:'node22',format:'cjs',outfile:'dist/server/index.cjs',logLevel:'info'};
if(process.argv.includes('--watch')){const watcher=await context(serverOptions);await watcher.watch();}
else await build(serverOptions);
