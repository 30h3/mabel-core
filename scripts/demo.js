// Offline protocol demo. No actual model, external service or hardware is used.
import {mkdirSync,existsSync,writeFileSync,readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {resolve,join} from 'node:path';
import {startFake} from '../test/fakes.js';
import {createCore} from '../src/server.js';
import {config} from '../src/config.js';

const dataDir=resolve(process.env.CORE_DEMO_DATA_DIR||'data/demo');mkdirSync(dataDir,{recursive:true,mode:0o700});
const tokenPath=join(dataDir,'owner-token');if(!existsSync(tokenPath))writeFileSync(tokenPath,randomBytes(32).toString('base64url'),{mode:0o600});
const fake=await startFake();
const core=createCore(config({CORE_OWNER_TOKEN:readFileSync(tokenPath,'utf8'),CORE_DATA_DIR:dataDir,CORE_PORT:process.env.CORE_PORT||'8137',CORE_MODEL_URL:fake.url+'/v1',CORE_MODEL:'synthetic-fixture',CORE_HA_URL:fake.url,CORE_HA_TOKEN:'synthetic-ha-token',CORE_HA_ENTITIES:'light.study,switch.desk'}));
// Demo settings follow this fixture's ephemeral port across restarts.
core.store.set('settings',{providerUrl:fake.url+'/v1',model:'synthetic-fixture',haUrl:fake.url,haToken:'synthetic-ha-token',entities:['light.study','switch.desk']});
const at=await core.listen();
console.log(`Synthetic demo: http://127.0.0.1:${at.port}. Sign in with the token in ${tokenPath}.`);
console.log('Try: Remember our evening lighting preference. Create an evening lights routine. What lighting do we prefer? Run evening lights.');
for(const sig of ['SIGINT','SIGTERM'])process.once(sig,async()=>{await core.close();await fake.close();process.exit(0);});
