'use strict';
const {field,verifyOpening}=require('./verifier.cjs');
const publicRecords=require('./public-record.cjs');
const {contributors,manifestText,playerCommitmentText,hashesText,entropyText,holePositions}=require('./protocol.cjs');
async function sha256(text){
 const bytes=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
async function digestLimbs(text){const h=await sha256(text);return [BigInt('0x'+h.slice(0,32)).toString(),BigInt('0x'+h.slice(32)).toString()];}
function randomHex(){return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');}
class ClientSession {
 constructor(verifyCertificate,onResult=()=>{},getSeat,options={}){this.onSignedRecord=options.onSignedRecord||(()=>{});this.getSeat=getSeat;this.verifyCertificate=verifyCertificate;this.onResult=result=>{const hand=this.hands?.get(result.handId);if(hand?.manifest.transcriptRevision===2)result.publicRecordUrl=publicRecords.publicPath(hand.manifest);onResult(result);};this.hand=null;this.hands=new Map();this.cancelledAttempts=0;this.lastNow=()=>Date.now();}
 async commit(packet){
  const text=manifestText(packet?.manifest);
  if(this.getSeat&&packet.seat!==this.getSeat())throw new Error('wrong_local_seat');
  if(!field(packet.serverCommitment)||!contributors(packet.manifest).includes(packet.seat))throw new Error('invalid_commit_request');
  const old=this.hands.get(packet.manifest.handId);
  if(old){
   if(old.text!==text||old.serverCommitment!==packet.serverCommitment||old.seat!==packet.seat)throw new Error('commitment_replaced');
   if(old.failed||old.aborted)throw new Error('hand_already_rejected');
   return old.commitPromise||{handId:packet.manifest.handId,hash:await old.hashPromise};
  }
  const unresolved=[...this.hands.values()].filter(h=>h.manifest.tableId===packet.manifest.tableId&&!h.aborted&&!h.completed&&!h.continuityLost);
  const previous=packet.manifest.previousHandId&&this.hands.get(packet.manifest.previousHandId);
  // One prepared successor may coexist with the observed current hand. A
  // server cannot use prefetch to replace an undealt preparation or skip hands.
  if(packet.manifest.previousHandId&&(!previous||previous.manifest.tableId!==packet.manifest.tableId||
     previous.manifest.round+1!==packet.manifest.round||previous.failed||previous.aborted||previous.continuityLost||
     (!previous.dealSeen&&!previous.playSeen)))throw new Error('invalid_previous_hand');
  if(unresolved.some(h=>h!==previous))throw new Error('hand_replayed_unresolved');
  if(this.hand&&this.hand.manifest.tableId===packet.manifest.tableId&&(packet.manifest.round<this.hand.manifest.round||(packet.manifest.round===this.hand.manifest.round&&(!this.hand.aborted||(packet.manifest.attempt||0)<=(this.hand.manifest.attempt||0)))))throw new Error('hand_replayed');
  if(this.hands.size>=64){
   const expired=[...this.hands].find(([id,h])=>h!==this.hand&&(h.verified||h.failed||h.completed));
   if(!expired)throw new Error('too_many_pending_proofs');
   if(expired[1].completed&&!expired[1].verified&&!expired[1].failed)this.onResult({handId:expired[0],round:expired[1].manifest.round,status:'unavailable',reason:'verification_record_limit'});
   this.hands.delete(expired[0]);
  }
  const random=randomHex();
  const h={manifest:structuredClone(packet.manifest),seat:packet.seat,serverCommitment:packet.serverCommitment,text,random,hash:null,hashes:null,certificate:null,failed:false};
  // Reserve the hand synchronously so concurrent requests cannot replace its secret.
  this.hand=h;this.hands.set(h.manifest.handId,h);
  this.onResult({handId:h.manifest.handId,round:h.manifest.round,status:'pending',attempt:h.manifest.attempt,cancelledAttempts:this.cancelledAttempts});
  h.hashPromise=sha256(playerCommitmentText(h.manifest,h.seat,random,h.serverCommitment));
  h.commitPromise=(async()=>{
   h.hash=await h.hashPromise;
   if(h.manifest.transcriptRevision===2){
    const signer=await this.signer();
    const record=structuredClone({version:1,manifest:h.manifest,serverCommitment:h.serverCommitment,signers:packet.signers});
    publicRecords.preparationText(record);
    if(record.signers.find(s=>s.seat===h.seat)?.publicKey!==signer.publicKey)throw Error('public_record_changed');
    if(h.failed||h.aborted)throw Error('public_record_unavailable');
    h.publicRecord=structuredClone(record);
    h.signature=await signer.sign(publicRecords.contributionConfirmation(record,h.seat,h.hash));
   }
   if(this.hand!==h)throw new Error('hand_changed');
   return {handId:h.manifest.handId,hash:h.hash,...(h.signature?{signature:h.signature}:{})};
  })();
  return h.commitPromise;
 }
 reveal(packet){
  const h=this.requireHand(packet);
  const text=hashesText(h.manifest,packet.hashes);
  if(packet.hashes.find(e=>e.seat===h.seat)?.hash!==h.hash)throw new Error('own_contribution_replaced');
  if(h.hashes!==null&&h.hashes!==text)throw new Error('roster_replaced');
  h.hashes=text;
  if(h.manifest.transcriptRevision===2)return (async()=>{
   if(!h.publicRecord)throw Error('public_record_unavailable');
   await publicRecords.verifyConfirmations(h.publicRecord,packet.hashes);
   h.rosterSignaturePromise ||= this.signer().then(signer=>signer.sign(publicRecords.rosterConfirmation(h.publicRecord,packet.hashes)));
   const rosterSignature=await h.rosterSignaturePromise;
   if(h.failed||h.aborted)throw Error('public_record_unavailable');
   return {handId:h.manifest.handId,random:h.random,rosterSignature};
  })();
  return {handId:h.manifest.handId,random:h.random};
 }
 requireHand(packet){
  const h=this.hands.get(packet?.handId);
  if(!h||h.failed)throw new Error('unknown_or_failed_hand');
  return h;
 }
 async transcript(h,entries){
  if(h.hashes===null||hashesText(h.manifest,entries)!==h.hashes)throw new Error('roster_mismatch');
  const entropy=entropyText(h.manifest,h.serverCommitment,entries);
  for(const e of entries)if(await sha256(playerCommitmentText(h.manifest,e.seat,e.random,h.serverCommitment))!==e.hash)throw new Error('reveal_mismatch');
  return {context:await digestLimbs(h.text),entropy:await digestLimbs(entropy),serverCommitment:h.serverCommitment};
 }
 async prepared(packet){
  const h=this.requireHand(packet);
  try{
   await this.transcript(h,packet.entries);
   if(h.manifest.transcriptRevision===2){
    if(!h.publicRecord)throw Error('public_record_unavailable');
    const record=structuredClone({...h.publicRecord,entries:packet.entries});
    await publicRecords.verifyConfirmations(record,record.entries,true);
    h.signaturesConfirmed=true;h.publicSignedRecord=record;
    // Reporting is optional and must never affect the preparation ACK.
    try{this.onSignedRecord(structuredClone(record));}catch{}
   }
   if(!Array.isArray(packet.commitments)||packet.commitments.length!==52||!packet.commitments.every(field))throw new Error('invalid_card_commitments');
   if(h.prepared&&JSON.stringify(h.prepared)!==JSON.stringify(packet.commitments))throw new Error('deck_replaced');
   h.prepared=[...packet.commitments];
   return {handId:h.manifest.handId,ok:true,status:'pending'};
  }catch(e){return this.reject(h,e);}
 }
 reject(h,e){const unavailable=['public_record_unavailable','signing_unavailable'].includes(e.message);h.failed=true;h.failureReason=e.message;this.onResult({handId:h.manifest.handId,round:h.manifest.round,status:unavailable?'unavailable':'rejected',reason:e.message});return {handId:h.manifest.handId,ok:false,...(unavailable?{status:'unavailable'}:{}),reason:e.message};}
 async certificate(packet){
  const h=this.hands.get(packet?.handId);
  if(!h){this.onResult({handId:packet?.handId,status:'unavailable',reason:'missing_original_commitment'});return {ok:false,reason:'unknown_hand'};}
  if(h.failed)return {ok:false,reason:'hand_already_rejected'};
  const text=JSON.stringify(packet);
  if(h.certificateText){if(h.certificateText===text)return {handId:h.manifest.handId,ok:true};return this.reject(h,new Error('certificate_replaced'));}
  if(h.checking){if(h.checkingText===text)return h.checking;return this.reject(h,new Error('certificate_replaced'));}
  h.checkingText=text;
  h.checking=(async()=>{
   try{
    const expected=await this.transcript(h,packet.entries);
    if(h.manifest.transcriptRevision===2&&!h.signaturesConfirmed)throw Error('public_record_unavailable');
    if(h.prepared&&JSON.stringify(h.prepared)!==JSON.stringify(packet.certificate?.commitments))throw new Error('deck_replaced');
    if(!await this.verifyCertificate(packet.certificate,expected))throw new Error('invalid_shuffle_proof');
    if(h.failed)throw new Error('hand_already_rejected');
    h.certificate=structuredClone(packet.certificate);h.certificateText=text;h.verified=true;
    this.onResult({handId:h.manifest.handId,round:h.manifest.round,status:h.continuityLost?'unavailable':h.cards?'deal_verified':'shuffle_verified',reason:h.continuityLost?'continuity_not_observed':undefined});
    return {handId:h.manifest.handId,ok:true};
   }catch(e){return this.reject(h,e);}
  })();
  return h.checking;
 }
 activate(packet){
  const h=this.requireHand(packet);
  if(!h.manifest.previousHandId)throw Error('not_a_prepared_successor');
  const previous=this.hands.get(h.manifest.previousHandId);
  if(!previous?.completed)throw Error('previous_hand_not_completed');
  const seats=packet.seats;
  if(!Array.isArray(seats)||seats.length<2||!seats.includes(h.seat)||!seats.every((seat,i)=>h.manifest.seats.includes(seat)&&(i===0||seat>seats[i-1]))||
     !Number.isInteger(packet.dealer)||packet.dealer<0||packet.dealer>8)throw Error('invalid_active_layout');
  const layout=JSON.stringify([seats,packet.dealer]);
  if(h.activeLayout&&h.activeLayout!==layout)return this.reject(h,Error('active_layout_replaced'));
  h.activeLayout=layout;h.activeSeats=[...seats];h.activeDealer=packet.dealer;
  return {handId:h.manifest.handId,ok:true};
 }
 observeStatus(h,status,localSeat){
  const activeSeats=h.activeSeats||h.manifest.seats;
  if(h.failed){
   // Keep the rejected result, while still observing the ordinary end of play.
   // A rejection alone never releases an unresolved or undealt preparation.
   if(!h.aborted&&(h.playSeen||h.dealSeen)&&localSeat===h.seat&&status.round===h.manifest.round&&String(status.tableId)===h.manifest.tableId&&status.gameType===h.manifest.gameType){
    const remaining=activeSeats.filter(i=>status.seats[i]?.fold!==true&&status.seats[i]?.cards?.length);
    if(status.state==='Showdown'&&(remaining.length===1||status.cards?.length===5))h.terminalSeen=true;
    if(h.terminalSeen&&status.state==='None')h.completed=true;
   }
   return;
  }
  try{
   if(localSeat!==h.seat)throw new Error('local_seat_changed');
   const dealt=status.seats.map((s,i)=>!s?.isDeadCards&&Array.isArray(s?.cards)&&s.cards.length?i:-1).filter(i=>i>=0);
   if(dealt.length||status.cards?.length||(h.playSeen&&status.state!=='None')){
    if(status.tableId!==undefined&&String(status.tableId)!==h.manifest.tableId)throw new Error('table_changed');
    if(h.manifest.previousHandId&&!h.activeLayout)throw Error('missing_active_layout');
    if(status.gameType!==h.manifest.gameType||status.seatOfDealer!==(h.activeDealer??h.manifest.dealer))throw new Error('game_arrangement_changed');
    if(!h.observedRoster){
     if(JSON.stringify(dealt)!==JSON.stringify(activeSeats))throw new Error('dealing_roster_changed');
     h.observedRoster=dealt.map(i=>({seat:i,name:status.seats[i].player?.name}));
    }else if(dealt.some(i=>!activeSeats.includes(i))||h.observedRoster.some(o=>status.seats[o.seat]?.cards?.length&&status.seats[o.seat]?.player?.name!==o.name))throw new Error('dealing_roster_changed');
    const proof=status.fairness;
    if(!proof||proof.handId!==h.manifest.handId||proof.seat!==h.seat)throw new Error('missing_card_proof');
    // Board checks are independent of whether folded/mucked own cards are visible.
    const checked=this.board({handId:h.manifest.handId,number:proof.boardNumber,cards:status.cards||[],openings:proof.boardOpenings});
    if(checked.ok===false&&checked.status!=='unavailable')return;
    const actual=status.seats[localSeat]?.cards;
    if(Array.isArray(actual)&&actual.length&&!actual.includes('?')){
     if(status.seats[localSeat].isDeadCards)throw new Error('unexpected_dead_cards');
     if(!this.deal({handId:h.manifest.handId,cards:actual,openings:proof.openings}).ok)return;
    }
    h.playSeen=true;
    const remaining=activeSeats.filter(i=>status.seats[i]?.fold!==true&&status.seats[i]?.cards?.length);
    if(status.state==='Showdown'&&(remaining.length===1||(status.cards?.length===5)))h.terminalSeen=true;
   }
   if(h.playSeen&&h.terminalSeen&&status.state==='None'&&!h.completed){
    h.completed=true;h.proofDue=this.lastNow()+30000;this.checkDeadlines();
   }
  }catch(e){this.reject(h,e);}
 }
 interruptContinuity(reason='connection_interrupted'){
  for(const h of this.hands.values())if(!h.completed&&!h.aborted&&!h.continuityLost){
   h.continuityLost=true;h.continuityReason=reason;
   this.onResult({handId:h.manifest.handId,round:h.manifest.round,status:h.failed?'rejected':'unavailable',reason:h.failed?(h.failureReason||'previous_verification_failed'):reason});
  }
 }
 checkDeadlines(){
  for(const h of this.hands.values())if(h.completed&&!h.verified&&!h.failed&&h.proofDue<=this.lastNow()&&!h.overdue){h.overdue=true;this.onResult({handId:h.manifest.handId,round:h.manifest.round,status:'unavailable',reason:'certificate_overdue'});}
 }

 deal(packet){
  const h=this.requireHand(packet);
  h.dealSeen=true;
  try{
   if(h.manifest.previousHandId&&!h.activeLayout)throw Error('missing_active_layout');
   if((!h.certificate&&!h.prepared)||!Array.isArray(packet.cards)||!Array.isArray(packet.openings))throw new Error('missing_card_proof');
   const positions=holePositions(h.manifest,h.seat);
   if(packet.cards.length!==positions.length||packet.openings.length!==positions.length)throw new Error('wrong_card_count');
   for(let i=0;i<positions.length;i++)if(!verifyOpening(h.prepared||h.certificate.commitments,packet.openings[i],positions[i],packet.cards[i]))throw new Error('incorrect_deal');
   if(h.cards&&JSON.stringify(h.cards)!==JSON.stringify(packet.cards))throw new Error('cards_changed');
   h.cards=[...packet.cards];
   this.onResult({handId:h.manifest.handId,round:h.manifest.round,status:h.continuityLost?'unavailable':h.verified?'deal_verified':'deal_pending',reason:h.continuityLost?'continuity_not_observed':undefined});
   return {handId:h.manifest.handId,ok:true,status:h.continuityLost?'unavailable':h.verified?'verified':'pending'};
  }catch(e){return this.reject(h,e);}
 }
 board(packet){
  const h=this.requireHand(packet);
  try{
   const commitments=h.prepared||h.certificate?.commitments;
   if(!commitments||!Array.isArray(packet.cards)||!Array.isArray(packet.openings)||packet.cards.length!==packet.openings.length||packet.cards.length>5)throw new Error('missing_board_proof');
   if(!Number.isInteger(packet.number)||packet.number<1||packet.number>3)throw new Error('unexpected_board_number');
   if(packet.cards.length===0)return {ok:true};
   const count=holePositions(h.manifest,h.seat).length*h.manifest.seats.length;
   const old=h.board||{number:1,cards:[],positions:[],cursor:51-count};
   if(packet.number<old.number)throw new Error('unexpected_board_number');
   // A later runout can arrive after an unobserved river or an entire missed board.
   // Validate its visible commitments, but never claim its dealing order was observed.
   const gap=packet.number>old.number&&(packet.number!==old.number+1||old.cards.length!==5);
   if(h.boardGap||gap){
    const positions=packet.openings.map(o=>o?.position);
    for(let i=0;i<positions.length;i++)if(positions[i]>51-count||!verifyOpening(commitments,packet.openings[i],positions[i],packet.cards[i]))throw new Error('incorrect_board');
    if(new Set(positions).size!==positions.length)throw new Error('incorrect_board');
    if(packet.number===old.number&&(packet.cards.length<old.cards.length||old.cards.some((c,i)=>c!==packet.cards[i]||old.positions[i]!==positions[i])))throw new Error('board_changed');
    h.boardGap=true;h.continuityLost=true;h.continuityReason='board_observation_interrupted';
    h.board={number:packet.number,cards:[...packet.cards],positions};
    this.onResult({handId:h.manifest.handId,round:h.manifest.round,status:'unavailable',reason:h.continuityReason});
    return {ok:false,status:'unavailable',reason:h.continuityReason};
   }
   let shared=old.cards.length,cursor=old.cursor,positions=[...old.positions];
   if(packet.number===old.number+1){
    if(old.cards.length!==5)throw new Error('unfinished_previous_board');
    shared=0;while(shared<packet.cards.length&&packet.cards[shared]===old.cards[shared])shared++;
    if(![0,3,4].includes(shared))throw new Error('invalid_shared_board');
    positions=positions.slice(0,shared);
   }else if(packet.number!==old.number)throw new Error('unexpected_board_number');
   if(packet.cards.length<shared||packet.cards.slice(0,shared).some((c,i)=>c!==old.cards[i]))throw new Error('board_changed');
   for(let i=0;i<packet.cards.length;i++){
    const position=i<shared?positions[i]:cursor--;
    if(!verifyOpening(commitments,packet.openings[i],position,packet.cards[i]))throw new Error('incorrect_board');
    positions[i]=position;
   }
   h.board={number:packet.number,cards:[...packet.cards],positions,cursor};
   return {ok:true};
  }catch(e){return this.reject(h,e);}
 }
 signer(){return this.signerPromise ||= publicRecords.createSigner().catch(()=>{this.signerPromise=null;throw Error('signing_unavailable');});}
 capability(packet){const basic={ok:true,version:2,transcriptRevision:1,continuityRevision:1,...(packet?.prefetchRevision===1?{prefetchRevision:1}:{}),...(packet?.proofSystem==='groth16'?{proofSystem:'groth16'}:{}),...(packet?.minPlayers===2?{minPlayers:2}:{})};return [1,2].includes(packet?.publicRecordRevision)?this.signer().then(signer=>({...basic,publicRecordRevision:packet.publicRecordRevision,publicKey:signer.publicKey})):basic;}
 abort(packet){const h=this.hands.get(packet?.handId);if(h){if(h.dealSeen||h.verified)return this.reject(h,new Error('cannot_cancel_dealt_hand'));h.aborted=true;h.failed=true;h.cancelReason=typeof packet.reason==='string'?packet.reason.slice(0,120):'unspecified';this.cancelledAttempts++;this.onResult({handId:h.manifest.handId,round:h.manifest.round,status:'aborted',reason:h.cancelReason,cancelledAttempts:this.cancelledAttempts});}return {ok:true};}
 failure(packet){const h=this.hands.get(packet?.handId);if(!h){this.onResult({handId:packet?.handId,status:'unavailable',reason:'missing_original_commitment'});return {ok:false,reason:'unknown_hand'};}if(h.failed||h.verified)return {handId:h.manifest.handId,ok:!h.failed};h.overdue=true;this.onResult({handId:h.manifest.handId,round:h.manifest.round,status:'unavailable',reason:'certificate_unavailable'});return {handId:h.manifest.handId,ok:false,status:'unavailable',reason:'certificate_unavailable'};}
 attach(socket,options={}){
  const bind=(event,method)=>socket.on(event,async (packet,ack)=>{
   try{if(options.isEnabled&&!options.isEnabled(packet)){if(typeof ack==='function')ack({ok:false,status:'unavailable',reason:'verification_disabled'});return;}const result=await this[method](packet);if(typeof ack==='function')ack(result);}
   catch(e){const id=packet?.handId||packet?.manifest?.handId;const h=this.hands.get(id);const unavailable=['public_record_unavailable','signing_unavailable'].includes(e.message);const result=h?this.reject(h,e):{ok:false,reason:e.message,...(unavailable?{status:'unavailable'}:{})};if(!h)this.onResult({handId:id,status:unavailable?'unavailable':'rejected',reason:e.message});if(typeof ack==='function')ack(result);}
  });
  socket.on('disconnect',()=>this.interruptContinuity());
  bind('REQ_FAIRNESS_V2_CAPABILITY','capability');bind('REQ_FAIRNESS_V2_ABORT','abort');
  bind('REQ_FAIRNESS_V2_COMMIT','commit');bind('REQ_FAIRNESS_V2_REVEAL','reveal');
  bind('REQ_FAIRNESS_V2_FAILURE','failure');
  bind('REQ_FAIRNESS_V2_PREPARED','prepared');
  bind('REQ_FAIRNESS_V2_ACTIVATE','activate');
  bind('REQ_FAIRNESS_V2_CERTIFICATE','certificate');if(options.dealEvents!==false)bind('REQ_FAIRNESS_V2_DEAL','deal');
  return this;
 }
}
module.exports={ClientSession,sha256,digestLimbs};
