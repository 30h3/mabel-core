import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {config} from './config.js';
import {createCore} from './server.js';

try {process.loadEnvFile('.env');}catch(e){if(e.code!=='ENOENT')throw e;}
const settings=config();
const extension=settings.extension?(await import(pathToFileURL(resolve(settings.extension)).href)).default:null;
const core=createCore(settings,{extension});
const at=await core.listen();
console.log(`Mabel Core listening on ${settings.host}:${at.port}`);
let closing=false;
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,async()=>{if(closing)return;closing=true;await core.close();process.exit(0);});
