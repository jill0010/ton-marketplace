// Separate static build only. No default origin/key/target; does not publish.
import {build} from 'vite';
import {readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {captureConfig,httpsUrl} from './contract.mjs';
const root=fileURLToPath(new URL('.',import.meta.url));
export function headersFor(config){
  const c=captureConfig(config);
  const bridge='bridgeUrl' in c.walletSource?' '+httpsUrl(c.walletSource.bridgeUrl).origin:'';
  return [
    'Cache-Control: no-store, max-age=0',
    'Referrer-Policy: no-referrer',
    'X-Content-Type-Options: nosniff',
    'X-Frame-Options: DENY',
    'X-Robots-Tag: noindex, nofollow, noarchive',
    'Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()',
    "Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'"+bridge+"; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'; worker-src 'none'"
  ];
}
export async function buildCapture(config,outDir){
  const c=captureConfig(config);
  await mkdir(outDir,{recursive:true});
  if((await readdir(outDir)).length!==0)throw Error('W04_CAPTURE_BUILD_OUTPUT_NOT_EMPTY');
  await build({configFile:false,envDir:false,root,publicDir:false,base:'/',
    define:{__W04_CAPTURE_CONFIG__:JSON.stringify(c)},
    build:{outDir,emptyOutDir:false,sourcemap:false,assetsInlineLimit:0,modulePreload:{polyfill:false}}});
  await writeFile(resolve(outDir,'tonconnect-manifest.json'),JSON.stringify({
    url:c.origin,name:'W04 Staging proof only',iconUrl:c.origin+'/wallet-proof.png'}));
  // Cloudflare Pages candidate header syntax. Any actual host must enforce
  // and independently read back equivalent headers before user interaction.
  await writeFile(resolve(outDir,'_headers'),'/*\n'+headersFor(c).map(s=>'  '+s).join('\n')+'\n');
  await writeFile(resolve(outDir,'wallet-proof.png'),Buffer.from(ICON,'base64'));
}
// Neutral generated 180x180 icon, not a production brand/asset.
const ICON='iVBORw0KGgoAAAANSUhEUgAAALQAAAC0CAIAAACyr5FlAAADHUlEQVR42u3dyXEbURBEQZohh+SSnOZNR11GBnBALQR+V3fnxLsTUT+DIFa+vf/8Jd32ZgLBITgEh+AQHIJDcAgOwSE4JDgEh+AQHIJDcAgOwSE4BIcEh+AQHIJDcGgZjm/ff+gpwSE4BAcccMABBxxwwAEHHHDAAQcccMABBxyCQ3AIDjjggAMOOOCAAw444IADDjjggENwCA7BAQcccMABBxxwwAEHHHDAAQcccAgOwSE44IADDjjggAMOOOA42HVdcMBxLwMOOB7KgAOOhzLgOITjKUMflgHHORz5Pq4PFxzncCT7uO4uOI7iyPRxPbjgOI0jzcf1+IKjAEeOj+vTC44aHAk+rj9dcJThqPVxQAYc9ffrsTLgiLhrz5QBR9x5RN0SONr4OH8b4Ojho+Snw9HAR9XPhSP9nAp/Y8ERfVq192Vw5J5Z+V/BcISeXMLjIzgSzy/kmRU44nzkPOcGR5aPHBlwZPmIkgFHkI80GXCk+AiUAUeEj0wZcNT7iJUBR7GPZBlwVL4vPFwGHGWfKMmXAUfx/UuyDDgSffjap0Xfz9FUBhxZPnxh3NJv9mknAw4y4Jj+cXg4Zj5mIaMAR4snPMgowxH+bCkZxThiX2ohIwJH4Ou0ZAThiHoTEBaJOBLeQUhGLo7atx+TkY6j6rMLZPTA4d9uRMmIw7GcSNpBJOLY6SPwFEJxbPOReQS5OPb4iN0/GscGH8njp+MYTCR/9h445vlosXkbHJN8dBm8E44ZPhqt3QxHdx+9pu6HoymRjiN3xdHLR9OFG+Po4qPvvL1x5PtovW17HMk+ug87AUcgkRmTzsGR42PMnqNwJPiYNOY0HLU+hi05EEeVj3kzzsRxmMjUASfjOONj8HrDcbzax+zp5uN4nY/xu63A8QofG0bbguOJRPbMtQvH132s2modjq/42DbURhz/52PhSktx/KuPnRPtxfGXRDaPsx3H5z6WLwPHQx9mgePeh0HguPdhCjgEh+AQHIJDcAgOwSE4BIfgsILgEByCQ3AIDsEhOASH4BAcEhyCQ3AIDsEhOASH4BAc2tZvanBw+1pAO6MAAAAASUVORK5CYII=';
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    if(!process.env.W04_CAPTURE_CONFIG_FILE)throw Error();
    const config=JSON.parse(await readFile(process.env.W04_CAPTURE_CONFIG_FILE,'utf8'));
    // Build outside the normal app and Mini App artifacts; no deployment.
    await buildCapture(config,resolve(root,'dist'));
  }catch{console.error('W04_CAPTURE_BUILD_HOLD');process.exitCode=1}
}
