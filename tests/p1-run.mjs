import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('../',import.meta.url));
const unit=readdirSync(new URL('./',import.meta.url)).filter(name=>name.endsWith('.test.mjs')).sort();
function run(...args){
 const child=spawnSync(process.execPath,args,{cwd,stdio:'inherit',env:{...process.env,STOCK_EMBEDDED:'yes'}});
 if(child.error)throw child.error;
 if(child.status!==0)process.exit(child.status||1);
}
run('--test',...unit.map(name=>'tests/'+name));
for(const suite of ['listed-cart-flow','stock-race','shipping-pg','order-amendments','p0-messenger'])run('tests/'+suite+'.mjs');
console.log('PASS SnailChat P0 + P1');
