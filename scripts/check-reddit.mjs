import { readFile, access } from 'node:fs/promises';
import { parseAppConfig } from '@devvit/shared-types/schemas/config-file.v1.js';
const raw=await readFile('devvit.json','utf8');
parseAppConfig(raw,false);
const config=JSON.parse(raw), root=config.post.dir;
if(config.server)await access(`${config.server.dir}/${config.server.entry}`);
const html=await readFile(`${root}/${config.post.entrypoints.default.entry}`,'utf8');
for(const match of html.matchAll(/(?:src|href)=["']([^"']+)["']/g)) {
 const path=match[1];
 if(/^(https?:)?\/\//.test(path))throw Error(`external client dependency: ${path}`);
 if(!path.startsWith('#'))await access(`${root}/${path.replace(/^\.\//,'')}`);
}
const js=await readFile(`${root}/game.js`,'utf8');
for(const marker of ['admin-toggle','admin-fight','debug-vessel','legacyRipples'])if(js.includes(marker))throw Error(`development control leaked: ${marker}`);
if(/<script(?![^>]*src=)[^>]*>\s*\S/.test(html))throw Error('inline executable script');
console.log('reddit package verified: installed Devvit schema, local entry assets, no admin controls in production');
