// Run from repository root. Create a new closed upload tree, never deploy the checkout.
import { mkdtemp, mkdir, writeFile, readFile, copyFile, readdir } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { paint } from './preview-art.mjs';
import { createHash } from 'node:crypto';

await mkdir('work',{recursive:true});
const root=await mkdtemp(resolve('work','uit-preview-'));
const site=join(root,'site');
for (const dir of ['api','src/routes','site/assets','site/licenses','empty']) await mkdir(join(root,dir),{recursive:true});
const emit=(file,data)=>writeFile(join(root,file),typeof data==='string'?data:JSON.stringify(data,null,2)+'\n');
const read=file=>readFile(file,'utf8');
const files=['auth','campusclock','chemistry','compatibility','config','dateideas','db','freetime','index','limits',
  'owner-mail','pool','postgres','preview','util','verification','routes/auth','routes/discover','routes/magic','routes/matches','routes/profile'];
for(const file of files) await copyFile('server/src/'+file+'.js',join(root,'src',file+'.js'));
const config=JSON.parse(await read('server/package.json'));
const lock=JSON.parse(await read('package-lock.json'));
const deps=Object.fromEntries(Object.keys(config.dependencies).map(name=>[name,lock.packages['node_modules/'+name].version]));
await emit('package.json',{name:'uit-match-fixture',private:true,version:'1.0.0',type:'module',engines:{node:'24.x'},dependencies:deps});
// Copy the exact dependency closure from the audited workspace lockfile.
const pkg=JSON.parse(await read(join(root,'package.json')));
const selected={ '':pkg };
function include(name, parent='', optional=false) {
  let base=parent;
  let key;
  for (;;) {
    key=(base ? base+'/' : '')+'node_modules/'+name;
    if (lock.packages[key]) break;
    if (!base) {
      if (optional) return;
      throw Error('Missing runtime dependency: '+name);
    }
    const offset=base.lastIndexOf('/node_modules/');
    base=offset===-1?'':base.slice(0,offset);
  }
  if(selected[key]) return;
  const p=lock.packages[key];
  if(!p.resolved?.startsWith('https://registry.npmjs.org/') || !p.integrity) throw Error('Review dependency source.');
  selected[key]=p;
  for(const d of Object.keys(p.dependencies || {})) include(d,key);
  for(const d of Object.keys(p.optionalDependencies || {})) include(d,key,true);
  for(const d of Object.keys(p.peerDependencies || {})) include(d,key,p.peerDependenciesMeta?.[d]?.optional);
}
for(const name of Object.keys(deps))include(name);
await emit('package-lock.json',{name:pkg.name,version:pkg.version,lockfileVersion:3,requires:true,packages:selected});
await emit('api/index.mjs',`import path from 'node:path';
import { protectedSite } from '../src/preview.js';
import { previewOptions } from '../src/postgres.js';
previewOptions(process.env);
const api = (await import('../src/index.js')).default;
export default protectedSite(api,path.join(process.cwd(),'site'),process.env.UIT_PREVIEW_GATE,'https://'+process.env.VERCEL_URL);
`);
await emit('guard.mjs',`import { previewOptions } from './src/postgres.js';
previewOptions(process.env);
if(process.env.VERCEL_ENV!=='preview') throw Error('Preview only.');
`);
await emit('empty/.gitkeep','');
await emit('vercel.json',{
  framework:null, buildCommand:'node guard.mjs', installCommand:'npm ci --omit=dev --ignore-scripts --no-audit --no-fund',
  outputDirectory:'empty', regions:['sin1'],
  functions:{'api/index.mjs':{includeFiles:'{src/**,site/**}',maxDuration:25}},
  rewrites:[{source:'/(.*)',destination:'/api/index'}]
});
let html=await read('web/dist-preview/index.html');
html=html.replace(/<title>.*?<\/title>/,'<title>UIT Match · Private preview</title>')
  .replace(/content="UIT Match is[^"]+"/,'content="Protected fictional preview. No real enrollment."');
await emit('site/index.html',html);
for(const name of await readdir('web/dist-preview/assets')){
  if(!/^[\w-]+\.(js|css|woff2)$/.test(name)) throw Error('Unexpected frontend output.');
  const contents=await readFile('web/dist-preview/assets/'+name);
  if(/heart\.glb|heart-tissue|\.fbx|hands\.glb|\.stl|sourceMappingURL=/.test(contents.toString('latin1'))) throw Error('Review frontend references.');
  await writeFile(join(site,'assets',name),contents);
}
for(const name of ['@fontsource-variable/cormorant-garamond','@fontsource-variable/fraunces','@fontsource-variable/outfit','three','react','react-dom','@babel/runtime','react-router-dom','react-router','@remix-run/router','scheduler','zustand','its-fine','react-reconciler','react-use-measure','suspend-react']){
  const folder=(name==='zustand'?'node_modules/@react-three/fiber/':'')+'node_modules/'+name;
  const license=(await readdir(folder)).find(file=>/^license(\.(md|txt))?$/i.test(file));
  if(!license)throw Error('License required for '+name);
  await copyFile(join(folder,license),join(site,'licenses',name.replace('@','').replace('/','-')+'.txt'));
}
await copyFile('scripts/licenses/react-three-fiber.txt',join(site,'licenses','react-three-fiber.txt'));
await paint(site);
const entries=await readdir(root,{recursive:true,withFileTypes:true});
const hashes=[];
let size=0;
for(const entry of entries.filter(f=>f.isFile())){
  const file=join(entry.parentPath,entry.name);
  const content=await readFile(file);
  size+=content.length;
  hashes.push(createHash('sha256').update(content).digest('hex')+'  '+relative(root,file).replaceAll('\\','/'));
}
if(size>8500000)throw Error('Unexpected package size.');
await writeFile('work/preview-manifest.txt',hashes.sort().join('\n')+'\n');
await writeFile('work/preview-path.txt',relative(process.cwd(),root));
console.log('Prepared',hashes.length,'files,',size,'bytes in',relative(process.cwd(),root));
