'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const session=require('../session.cjs'),verifier=require('../verifier.cjs'),legacyVerifier=require('../legacy-plonk-verifier.cjs');
(async()=>{
 const client=new session.ClientSession(async()=>true,()=>{},()=>0);
 assert.equal(client.capability({version:2}).proofSystem,undefined,'Old servers must not receive an unknown ACK field');
 assert.equal(client.capability({version:2,proofSystem:'groth16'}).proofSystem,'groth16');
 let newChecks=0,oldChecks=0;
 const context={window:{},document:{getElementById:()=>null},session,verifier:{verifyCertificate:async()=>{newChecks++;return true;}},legacyVerifier:{verifyCertificate:async()=>{oldChecks++;return true;}},verificationKey:{},legacyKey:{},groth16:{verify(){}},plonk:{verify(){}},setInterval,clearInterval};
 const source=fs.readFileSync(require.resolve('../browser-entry.js'),'utf8').replace(/^import .*;\r?\n/gm,'');
 vm.runInNewContext(source+'\nwindow.checkUpgrade=verifyCertificate;',context);
 assert(await context.window.checkUpgrade({proof:{protocol:'plonk'}},{}));
 assert(await context.window.checkUpgrade({proof:{protocol:'groth16'}},{}));
 assert.equal(oldChecks,1);assert.equal(newChecks,1);
 console.log('PASS: rolling upgrade retains pinned PLONK verification and advertises Groth16 only when requested');
})().catch(e=>{console.error(e);process.exitCode=1;});
