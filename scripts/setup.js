import {writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {randomBytes} from 'node:crypto';

if(existsSync('.env')){console.log('.env already exists; keeping your configuration.');}
else {
  writeFileSync('.env',`CORE_OWNER_TOKEN=${randomBytes(32).toString('base64url')}\nCORE_HOST=127.0.0.1\nCORE_PORT=8137\nCORE_ORIGINS=http://localhost:8137,http://127.0.0.1:8137\nCORE_DATA_DIR=./data\nCORE_TIMEZONE=UTC\n`,{flag:'wx',mode:0o600});
  console.log('Created .env. Copy CORE_OWNER_TOKEN into the local web sign-in screen. Keep this file private.');
}
mkdirSync('data',{recursive:true,mode:0o700});
