import publicRecords from './public-record.cjs';
import protocol from './protocol.cjs';
const sessionText=(record,entry)=>protocol.playerCommitmentText(record.manifest,entry.seat,entry.random,record.serverCommitment);
import { groth16, plonk } from 'snarkjs';
import legacyVerifier from './legacy-plonk-verifier.cjs';
import legacyKey from './legacy-plonk-verification-key.json';
import verifier from './verifier.cjs';
import session from './session.cjs';
import {applyRunoutOptions} from './runout-options.cjs';
import verificationKey from './verification-key.json';
const verifyCertificate=(certificate,expected)=>certificate?.proof?.protocol==='plonk'
 ?legacyVerifier.verifyCertificate(legacyKey,certificate,expected,plonk.verify)
 :verifier.verifyCertificate(verificationKey,certificate,expected,groth16.verify);
const sockets=new WeakMap(),preferences=new WeakMap();
function requestVerification(socket,value){
    const preference=preferences.get(socket);
    if(preference)preference.requested=value===true && preference.available===true;
}
function verificationRequested(socket){return preferences.get(socket)?.requested===true;}
const notifiedHands=new Set();let visibleHand,noticeTimer;
function hideResult(){
    clearTimeout(noticeTimer);
    const box=document.getElementById('nr-private-deal-verification');
    if(box)box.style.display='none';
    visibleHand=undefined;
}
function showResult(result){
    const key=result.handId||`round:${result.round}`;
    // Notices are success-only. Protocol failures still remain in ClientSession.
    if(result.status!=='deal_verified'){
        if(visibleHand===key)hideResult();
        return;
    }
    if(notifiedHands.has(key))return;
    notifiedHands.add(key);
    while(notifiedHands.size>128)notifiedHands.delete(notifiedHands.values().next().value);
    let box=document.getElementById('nr-private-deal-verification');
    if(!box){
        box=document.createElement('div');box.id='nr-private-deal-verification';
        box.setAttribute('role','status');box.setAttribute('aria-live','polite');
        Object.assign(box.style,{position:'fixed',bottom:'8px',left:'8px',zIndex:'10000',padding:'6px 10px',borderRadius:'5px',font:'12px sans-serif',maxWidth:'75vw',background:'#172020',color:'#fff',border:'1px solid #63c590'});
        document.body.appendChild(box);
    }
    box.textContent=`Hand ${result.round ?? ''}: your deal is verified`;
    if(result.publicRecordUrl){const link=document.createElement('a');link.href=result.publicRecordUrl;link.target='_blank';link.rel='noopener';link.textContent=' · Public record';link.style.color='#8be0db';box.appendChild(link);}
    const close=document.createElement('button');close.type='button';close.textContent='×';
    close.setAttribute('aria-label','Close verification message');
    Object.assign(close.style,{marginLeft:'10px',background:'transparent',border:'0',color:'inherit',cursor:'pointer',fontSize:'18px'});
    close.onclick=hideResult;box.appendChild(close);
    visibleHand=key;box.style.display='block';
    clearTimeout(noticeTimer);noticeTimer=setTimeout(hideResult,5000);
}
function attachSocket(socket,getOwnSeat){
    if(sockets.has(socket))return sockets.get(socket);
    let ownName,ownSeat=-1,settings={};
    const preference={requested:false,available:false};preferences.set(socket,preference);
    const enabled=()=>settings.isEncryptedShuffling===true && preference.requested;
    socket.on('REQ_PLAYER_GAME_SETTING',value=>{
        // An account's old saved setting is never an opt-in for this connection.
        if(value?.shuffleVerification!==true)preference.requested=false;
    });
    const notices=new Set();
    const report=result=>{if(enabled()||client.hands.has(result.handId))showResult(result);};
    const client=new session.ClientSession(verifyCertificate,report,()=>getOwnSeat?getOwnSeat():ownSeat,{onSignedRecord:record=>{
        if(!enabled()||document.getElementById('shuffleVerificationButton')?.checked!==true)return;
        console.info('[Shuffle verification] Signed value for manual public comparison',JSON.stringify({
            table:record.manifest.tableName,runningId:record.manifest.runningId,attempt:record.manifest.attempt,
            Cs:record.serverCommitment,url:publicRecords.publicPath(record.manifest),
            publicComparison:'Not checked automatically; publication runs in the background.',record
        }));
    }});
    socket.on('REQ_SHOW_MULTIDEAL',value=>applyRunoutOptions(document,value));
    socket.on('REQ_PLAYER_INFO',info=>{ownName=info?.name;});
    socket.on('REQ_TABLE_SETTINGS',value=>{
        settings=value||{};
        const option=document.getElementById('nr-shuffle-verification-option');
        preference.available=settings.isEncryptedShuffling===true;
        if(!preference.available)preference.requested=false;
        if(option)option.hidden=!preference.available;
        if(!enabled()&&!client.hands.size){const box=document.getElementById('nr-private-deal-verification');if(box)box.style.display='none';}
    });
    sockets.set(socket,client);client.attach(socket,{dealEvents:false,isEnabled:packet=>enabled()||client.hands.has(packet?.handId||packet?.manifest?.handId)});
    // Continue tracking proof deadlines even though only verified results create notices.
    const deadline=setInterval(()=>{if(enabled()||client.hands.size)client.checkDeadlines();},1000);
    deadline?.unref?.();
    socket.on('REQ_TABLE_STATUS',status=>{
        if((!enabled()&&!client.hands.size)||!Array.isArray(status?.seats))return;
        const previousSeat=ownSeat;
        if(getOwnSeat)ownSeat=getOwnSeat();
        else if(Number.isInteger(status.ownSeat))ownSeat=status.ownSeat;
        else if(typeof ownName==='string'){
            const matches=status.seats.map((s,i)=>s?.player?.name===ownName?i:-1).filter(i=>i>=0);
            ownSeat=matches.length===1?matches[0]:-1;
        }
        if(previousSeat>=0&&ownSeat<0)client.interruptContinuity('seat_left');
        const h=[...client.hands.values()].reverse().find(h=>!h.aborted&&h.manifest.round===status.round&&(status.tableId===undefined||h.manifest.tableId===String(status.tableId)));
        const actual=status.seats[ownSeat]?.cards;
        const dealt=status.seats.filter(s=>!s?.isDeadCards&&s?.cards?.length).length;
        if(!h){
            if(enabled()&&actual?.length&&!actual.includes('?')&&dealt>=2&&!notices.has(status.round)){
                notices.add(status.round);if(notices.size>128)notices.delete(notices.values().next().value);
                report({round:status.round,status:'unavailable',reason:'missing_original_commitment'});
            }
            return;
        }
        if(ownSeat<0)return;
        client.observeStatus(h,{...status,tableId:status.tableId??settings.id},ownSeat);
    });
    return client;
}
// Called by the desktop/mobile source on every new table connection. This
// adapter and all verification functions are served separately without obfuscation.
function connectSocket(createSocket,url,options,getOwnSeat){
    const socket=createSocket(url,options);
    attachSocket(socket,getOwnSeat);
    return socket;
}
// The verification key is pinned here, never taken from a server packet.
window.nrPokerPrivateProof=Object.freeze({requestVerification,verificationRequested,verifyCertificate,verifyOpening:verifier.verifyOpening,
    createSession:onResult=>new session.ClientSession(verifyCertificate,onResult),attachSocket,connectSocket});

// The public record page checks the saved confirmations locally, without login.
const publicData=document.getElementById('public-shuffle-record-data');
if(publicData){
 const status=document.getElementById('public-shuffle-record-status');
 (async()=>{
  const saved=JSON.parse(publicData.textContent);
  if(!saved.signed){status.textContent=saved.cancelled?'This preparation was cancelled.':'Preparation published; signatures pending.';return;}
  if(publicRecords.preparationText(saved.preparation)!==publicRecords.preparationText(saved.signed))throw Error('public_record_changed');
  if(!globalThis.crypto?.subtle)throw Error('signing_unavailable');
  await crypto.subtle.importKey('raw',Uint8Array.from(saved.signed.signers[0].publicKey.match(/../g),b=>parseInt(b,16)),'Ed25519',false,['verify']);
  await publicRecords.verifyConfirmations(saved.signed,saved.signed.entries,true);
  for(const entry of saved.signed.entries){
   const text=sessionText(saved.signed,entry);
   const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
   const hash=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
   if(hash!==entry.hash)throw Error('reveal_mismatch');
  }
  status.textContent=(saved.cancelled?'This preparation was cancelled after signing. ':'')+'All recorded signatures and contribution openings match this preparation. This checks agreement; the shuffle and dealt cards have separate proofs.';
 })().catch(error=>{status.textContent=error.name==='NotSupportedError'||error.message==='signing_unavailable'?'This browser cannot check these signatures.':'The recorded signatures or contributions do not match this preparation.';});
}
