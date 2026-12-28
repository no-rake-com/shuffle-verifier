'use strict';
const {manifestText,contributors,hashesText}=require('./protocol.cjs');
const hex=(value,size)=>typeof value==='string'&&new RegExp('^[a-f0-9]{'+size+'}$').test(value);
const encode=text=>new TextEncoder().encode(text);
const toHex=buffer=>Array.from(new Uint8Array(buffer),b=>b.toString(16).padStart(2,'0')).join('');
const fromHex=text=>Uint8Array.from(text.match(/../g),b=>parseInt(b,16));
function signersText(manifest,signers){
 if(!Array.isArray(signers)||signers.length!==contributors(manifest).length||signers.some((s,i)=>s?.seat!==contributors(manifest)[i]||!hex(s.publicKey,64))||new Set(signers.map(s=>s.publicKey)).size!==signers.length)throw Error('invalid_public_signers');
 return JSON.stringify(signers.map(s=>[s.seat,s.publicKey]));
}
function preparationText(record){
 if(record?.version!==1||record.manifest?.transcriptRevision!==2||typeof record.serverCommitment!=='string'||!/^(0|[1-9][0-9]{0,76})$/.test(record.serverCommitment))throw Error('invalid_public_record');
 return JSON.stringify([1,manifestText(record.manifest),record.serverCommitment,signersText(record.manifest,record.signers)]);
}
function confirmationText(stage,record,detail){return JSON.stringify(['nrpoker-public-confirmation',1,stage,preparationText(record),detail]);}
function contributionConfirmation(record,seat,hash){if(!hex(hash,64))throw Error('invalid_player_commitment');return confirmationText('contribution',record,[seat,hash]);}
function rosterConfirmation(record,entries){return confirmationText('roster',record,hashesText(record.manifest,entries));}
function publicPath(manifest){
 manifestText(manifest);
 if(manifest.transcriptRevision!==2)throw Error('public_record_required');
 return '/shuffle-record/'+manifest.publicTable+'/'+manifest.runningId+'/'+manifest.attempt;
}
async function createSigner(){
 const key=await globalThis.crypto.subtle.generateKey({name:'Ed25519'},false,['sign','verify']);
 const publicKey=toHex(await globalThis.crypto.subtle.exportKey('raw',key.publicKey));
 return {publicKey,sign:async text=>toHex(await globalThis.crypto.subtle.sign('Ed25519',key.privateKey,encode(text)))};
}
async function verify(publicKey,text,signature){
 if(!hex(publicKey,64)||!hex(signature,128))return false;
 try{const key=await globalThis.crypto.subtle.importKey('raw',fromHex(publicKey),'Ed25519',false,['verify']);return await globalThis.crypto.subtle.verify('Ed25519',key,fromHex(signature),encode(text));}catch{return false;}
}
async function verifyConfirmations(record,entries,complete=false){
 signersText(record.manifest,record.signers);hashesText(record.manifest,entries);
 const common=complete?rosterConfirmation(record,entries):undefined;
 const checks=await Promise.all(entries.map(async(e,i)=>await verify(record.signers[i].publicKey,contributionConfirmation(record,e.seat,e.hash),e.signature)&&(!complete||await verify(record.signers[i].publicKey,common,e.rosterSignature))));
 if(checks.some(ok=>!ok))throw Error('invalid_public_confirmation');
}
async function readRecord(manifest,stage){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 try{
  const response=await fetch(publicPath(manifest)+'?format=json&stage='+stage,{credentials:'omit',cache:'no-store',redirect:'error',signal:controller.signal});
  if(!response.ok)throw Error('public_record_unavailable');
  const text=await response.text();if(text.length>32768)throw Error('invalid_public_record');
  return JSON.parse(text);
 }catch(error){if(['invalid_public_record'].includes(error.message))throw error;throw Error('public_record_unavailable');}
 finally{clearTimeout(timer);}
}
module.exports={signersText,preparationText,contributionConfirmation,rosterConfirmation,publicPath,createSigner,verify,verifyConfirmations,readRecord};
