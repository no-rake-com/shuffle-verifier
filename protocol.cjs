'use strict';
const {field}=require('./verifier.cjs');
const MODES=new Map([['nlh',2],['plo',4],['plo5',5],['plo6',6]]);
function contributors(m){return m.contributors||m.seats;}
function manifestText(m){
 if(!m||m.version!==2||typeof m.handId!=='string'||!/^[a-f0-9]{32}$/.test(m.handId)||typeof m.tableId!=='string'||!/^[-A-Za-z0-9_]{1,100}$/.test(m.tableId)||!Number.isSafeInteger(m.round)||m.round<1||!MODES.has(m.gameType)||!Array.isArray(m.seats)||m.seats.length<2||m.seats.length>9||!m.seats.every((s,i)=>Number.isInteger(s)&&s>=0&&s<9&&(i===0||s>m.seats[i-1]))||(!Number.isInteger(m.dealer)||m.dealer<0||m.dealer>8)||m.burnCards!==false||m.seats.length*MODES.get(m.gameType)+5>52)throw new Error('invalid_manifest');
 if(m.attempt!==undefined&&(!Number.isSafeInteger(m.attempt)||m.attempt<0))throw new Error('invalid_attempt');
 const active=contributors(m);
 if(!Array.isArray(active)||active.length<1||!active.every((s,i)=>m.seats.includes(s)&&(i===0||s>active[i-1])))throw new Error('invalid_contributors');
 const transcript=[2,m.handId,m.tableId,m.round,m.gameType,m.seats,m.dealer,false,active];
 if(m.attempt!==undefined||m.transcriptRevision!==undefined){
  if(![1,2].includes(m.transcriptRevision)||m.attempt===undefined)throw new Error('unsupported_transcript_revision');
  transcript.push(m.transcriptRevision,m.attempt);
  if(m.transcriptRevision===2){
   if(typeof m.publicTable!=='string'||!/^[-a-z0-9]{1,100}$/.test(m.publicTable)||typeof m.runningId!=='string'||!/^[a-f0-9]{32}-[1-9][0-9]{0,15}$/.test(m.runningId)||!m.runningId.endsWith('-'+m.round)||typeof m.tableName!=='string'||m.tableName.length<1||m.tableName.length>100)throw Error('invalid_public_context');
   transcript.push(m.publicTable,m.runningId,m.tableName);
  }
 }
 if(m.previousHandId!==undefined){
  if(m.transcriptRevision!==2||typeof m.previousHandId!=='string'||!/^[a-f0-9]{32}$/.test(m.previousHandId)||m.previousHandId===m.handId||m.round<2)throw Error('invalid_previous_hand');
  transcript.push(['previousHandId',m.previousHandId]);
 }
 return JSON.stringify(transcript);
}
function playerCommitmentText(manifest,seat,random,serverCommitment){
 manifestText(manifest);
 if(!contributors(manifest).includes(seat)||typeof random!=='string'||!/^[a-f0-9]{64}$/.test(random))throw new Error('invalid_contribution');
 if(manifest.transcriptRevision===2){if(!field(serverCommitment))throw Error('missing_server_commitment');return JSON.stringify(['nrpoker-contribution',2,manifestText(manifest),serverCommitment,seat,random]);}
 return JSON.stringify([2,manifest.handId,seat,random]);
}
function hashesText(manifest,hashes){
 manifestText(manifest);
 if(!Array.isArray(hashes)||hashes.length!==contributors(manifest).length||!hashes.every((h,i)=>h?.seat===contributors(manifest)[i]&&typeof h.hash==='string'&&/^[a-f0-9]{64}$/.test(h.hash)))throw new Error('invalid_commitment_roster');
 return JSON.stringify(hashes.map(h=>[h.seat,h.hash]));
}
function entropyText(manifest,serverCommitment,entries){
 const m=manifestText(manifest);
 if(!field(serverCommitment))throw new Error('invalid_server_commitment');
 hashesText(manifest,entries);
 entries.forEach(e=>playerCommitmentText(manifest,e.seat,e.random,serverCommitment));
 return JSON.stringify([2,m,serverCommitment,entries.map(e=>[e.seat,e.hash,e.random])]);
}
function holePositions(manifest,seat){
 manifestText(manifest);const ix=manifest.seats.indexOf(seat);
 if(ix<0)throw new Error('seat_not_in_hand');
 return Array.from({length:MODES.get(manifest.gameType)},(_,j)=>51-ix*MODES.get(manifest.gameType)-j);
}
module.exports={contributors,manifestText,playerCommitmentText,hashesText,entropyText,holePositions};
