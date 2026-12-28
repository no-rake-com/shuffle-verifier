'use strict';
const assert=require('node:assert/strict');
const {ClientSession}=require('../session.cjs'),{poseidon}=require('../poseidon.cjs'),{cards}=require('../verifier.cjs');
(async()=>{
 const client=new ClientSession(async()=>false);
 const manifest={version:2,handId:'c'.repeat(32),tableId:'test',round:1,gameType:'nlh',seats:[0,2,5,7],contributors:[0],dealer:1,burnCards:false};
 const hash=await client.commit({manifest,seat:0,serverCommitment:'1'});
 const reveal=client.reveal({handId:manifest.handId,hashes:[{seat:0,hash:hash.hash}]});
 const commitments=cards.map((_,i)=>poseidon([2004,i,i,i+1]).toString());
 assert.equal((await client.prepared({handId:manifest.handId,entries:[{seat:0,hash:hash.hash,random:reveal.random}],commitments})).ok,true);
 const opening=position=>({position,card:cards[position],salt:String(position+1)});
 const board=(number,positions)=>client.board({handId:manifest.handId,number,cards:positions.map(p=>cards[p]),openings:positions.map(opening)});
 assert.equal(board(1,[43,42,41]).ok,true);
 assert.equal(board(1,[43,42,41,40,39]).ok,true);
 assert.equal(board(1,[43,42,41,40,39]).ok,true,'repeat status is idempotent');
 assert.equal(board(2,[43,42,41,38]).ok,true,'second runout shares the flop');
 assert.equal(board(2,[43,42,41,38,37]).ok,true);
 assert.equal(board(2,[43,42,41,38,36]).ok,false,'valid opening at wrong board position must fail');
 assert.equal(client.hand.failed,true);
 console.log('PASS: ordered community cards, shared-flop runout, idempotent status and wrong-position rejection');
})().catch(e=>{console.error(e);process.exitCode=1;});
// Missing observations must not be reported as an incorrect deal.
{
 const commitments=cards.map((_,i)=>poseidon([2004,i,i,i+1]).toString());
 const manifest={version:2,handId:'d'.repeat(32),tableId:'gap-test',round:1,gameType:'nlh',seats:[0,2,5,7],dealer:1,burnCards:false};
 const make=()=>{
  const results=[],client=new ClientSession(async()=>true,r=>results.push(r));
  const h={manifest,seat:0,prepared:commitments,verified:true,failed:false};
  client.hands.set(manifest.handId,h);client.hand=h;
  const packet=(number,positions)=>({handId:manifest.handId,number,cards:positions.map(p=>cards[p]),openings:positions.map(position=>({position,card:cards[position],salt:String(position+1)}))});
  return {client,h,results,packet};
 };
 for(const [first,next,positions]of [[[],2,[38,37,36]],[ [43,42,41],2,[43,42,41,38] ],[[43,42,41,40,39],3,[33,32,31]]]){
  const {client,h,results,packet}=make();
  assert(client.board(packet(1,first)).ok);
  assert.equal(client.board(packet(next,positions)).status,'unavailable');
  assert.equal(h.failed,false);assert.equal(h.continuityLost,true);
  assert.equal(client.board(packet(next,positions)).status,'unavailable');
  assert.equal(results.at(-1).status,'unavailable');
  const own=require('../protocol.cjs').holePositions(manifest,0);
  assert.equal(client.deal(packet(next,own)).status,'unavailable','valid own cards cannot restore whole-hand success');
  const changed=packet(next,positions);changed.cards[0]='XX';
  assert.equal(client.board(changed).ok,false);assert(h.failed);
  client.interruptContinuity();assert(h.failed,'interruption cannot erase incorrect cards');
 }
 for(const bad of [0,4,2.5,'2']){const {client,h,packet}=make();assert.equal(client.board(packet(bad,[43,42,41])).ok,false);assert(h.failed);}
 {
  const {client,h,packet}=make();
  assert.equal(client.board(packet(2,[43,43,42])).ok,false);assert(h.failed,'repeated public position is incorrect even across a gap');
 }
 {
  const {client,h,packet}=make();
  assert.equal(client.board(packet(2,[51,50,49])).ok,false);assert(h.failed,'private positions cannot stand in for a public board');
 }
 {
  const {client,h,packet}=make(),p=packet(2,[38,37,36]);
  const seats=Array.from({length:9},(_,i)=>({cards:manifest.seats.includes(i)?['?','?']:[],player:{name:String(i)}}));
  seats[0].cards=['XX','XX'];
  client.observeStatus(h,{tableId:manifest.tableId,gameType:'nlh',seatOfDealer:1,state:'Flop',seats,cards:p.cards,fairness:{handId:manifest.handId,seat:0,boardNumber:2,boardOpenings:p.openings,openings:[]}},0);
  assert(h.failed,'a missed board must not skip checking own cards');
 }
 console.log('PASS: missed river/board stays unavailable, malformed cards stay rejected, own-card checks continue');
}
