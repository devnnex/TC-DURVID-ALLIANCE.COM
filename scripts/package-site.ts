import {createHash} from 'node:crypto';
import { cp,mkdir,readFile,writeFile,readdir } from 'node:fs/promises';
import { apiBaseUrl } from '../apps/web/src/api-url.js';
const root=new URL('../',import.meta.url),out=new URL('../dist/',import.meta.url);
await mkdir(out,{recursive:true});
for(const name of ['index.html','portal.css','brand.css','api-config.js','open-local.js','manifest.webmanifest','service-worker.js','pwa.js','assets','negocios','operational'])await cp(new URL(name,root),new URL(name,out),{recursive:true});
const publicApiUrl=process.env.PUBLIC_API_URL||(process.env.RENDER_EXTERNAL_URL?process.env.RENDER_EXTERNAL_URL.replace(/\/$/,'')+'/api/v1':'');
if(publicApiUrl){
  const url=new URL(publicApiUrl);
  if(url.protocol!=='https:')throw new Error('PUBLIC_API_URL debe usar HTTPS.');
  const value=apiBaseUrl(publicApiUrl,{hostname:url.hostname,protocol:url.protocol});
  const file=new URL('api-config.js',out),original=await readFile(file,'utf8');
  await writeFile(file,original.replace(/^const API_URL = .*;$/m,`const API_URL = ${JSON.stringify(value)};`));
}
// Retire the former /admin/ offline worker while retaining its registration/update contract.
// This minimal worker replaces any installed Workbox cache and always uses the network.
const onlineAdminWorker=`self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('workbox-'))await caches.delete(key);await self.clients.claim();})()));self.addEventListener('fetch',e=>{if(e.request.method==='GET')e.respondWith(fetch(new Request(e.request,{cache:'no-store'})));});`;
await writeFile(new URL('admin/sw.js',out),onlineAdminWorker);
// Every public build changes the worker version when its application files change.
const workerFile=new URL('service-worker.js',out),worker=await readFile(workerFile,'utf8');const fingerprint=createHash('sha256');fingerprint.update(worker.replace(/const BUILD_VERSION='[^']*';/,"const BUILD_VERSION='build';"));
async function hashFolder(folder:URL,prefix=''){for(const entry of (await readdir(folder,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){const path=prefix+entry.name,url=new URL(entry.name+(entry.isDirectory()?'/':''),folder);if(entry.isDirectory())await hashFolder(url,path+'/');else if(path!=='service-worker.js'){fingerprint.update(path);fingerprint.update(await readFile(url));}}}
await hashFolder(out);const version=fingerprint.digest('hex').slice(0,24);const compiledWorker=worker.replace(/const BUILD_VERSION='[^']*';/,"const BUILD_VERSION='"+version+"';");await writeFile(workerFile,compiledWorker);await writeFile(new URL('service-worker.js',root),compiledWorker);
// The document and every script/style URL identify the same build, bypassing HTTP/CDN caches.
async function versionDocuments(folder:URL){for(const entry of await readdir(folder,{withFileTypes:true})){const url=new URL(entry.name+(entry.isDirectory()?'/':''),folder);if(entry.isDirectory()){if(entry.name!=='admin')await versionDocuments(url);}else if(entry.name.endsWith('.html')){let html=await readFile(url,'utf8');html=html.replace(/<head(?:\s[^>]*)?>/i,tag=>tag+'<meta name="alliance-build" content="'+version+'">');html=html.replace(/window\.__APP_ASSET_VERSION__\s*=\s*"[^"]*"/,`window.__APP_ASSET_VERSION__ = "${version}"`);html=html.replace(/\b(src|href)=(['"])([^'"\s<>]+\.(?:js|css))(?:\?[^'"\s<>]*)?\2/gi,(match,attribute,quote,path)=>/^(?:https?:)?\/\//i.test(path)?match:attribute+'='+quote+path+'?v='+version+quote);await writeFile(url,html);}}}
await versionDocuments(out);
console.log('Portal y accesos originales empaquetados junto al nuevo /admin/.');
