'use strict';
const {poseidon,deckRoot,P}=require('./poseidon.cjs');
const protocol=2;
const cards=['S','H','D','C'].flatMap(s=>'AKQJT98765432'.split('').map(r=>r+s));
function field(x){return typeof x==='string'&&/^(0|[1-9][0-9]{0,76})$/.test(x)&&BigInt(x)<P;}
function requireFields(xs,length){if(!Array.isArray(xs)||xs.length!==length||!xs.every(field))throw new Error('invalid_public_fields');}
// BN254 point coordinates use the base field, distinct from scalar field P.
const Q=21888242871839275222246405745257275088696311157297823662689037894645226208583n;
function coordinate(x){return typeof x==='string'&&/^(0|[1-9][0-9]{0,76})$/.test(x)&&BigInt(x)<Q;}
function canonicalProof(proof){
 if(!proof||typeof proof!=='object'||Array.isArray(proof)||proof.protocol!=='groth16'||proof.curve!=='bn128')return false;
 const keys=['protocol','curve','pi_a','pi_b','pi_c'];
 if(Object.keys(proof).length!==keys.length||!keys.every(k=>Object.prototype.hasOwnProperty.call(proof,k)))return false;
 const g1=p=>Array.isArray(p)&&p.length===3&&coordinate(p[0])&&coordinate(p[1])&&p[2]==='1';
 const b=proof.pi_b;
 return g1(proof.pi_a)&&g1(proof.pi_c)&&Array.isArray(b)&&b.length===3&&
  b.every(p=>Array.isArray(p)&&p.length===2)&&b[0].every(coordinate)&&b[1].every(coordinate)&&b[2][0]==='1'&&b[2][1]==='0';
}
async function verifyCertificate(vk,certificate,expected,verifyProof){
 try{
  if(!certificate||certificate.version!==protocol||JSON.stringify(certificate).length>32768||!canonicalProof(certificate.proof)) return false;
  const {commitments,publicSignals,proof}=certificate;
  requireFields(commitments,52);requireFields(publicSignals,6);
  const wanted=[deckRoot(commitments),...expected.context,...expected.entropy,expected.serverCommitment];
  if(JSON.stringify(publicSignals)!==JSON.stringify(wanted))return false;
  // vk is pinned in the application bundle, never taken from the server message.
  return (await verifyProof(vk,publicSignals,proof))===true;
 }catch{return false;}
}
function verifyOpening(commitments,opening,position,actualCard){
 try{
  requireFields(commitments,52);
  if(!Number.isInteger(position)||position<0||position>51||!opening||opening.position!==position||opening.card!==actualCard||!field(opening.salt))return false;
  const id=cards.indexOf(actualCard);if(id<0)return false;
  return poseidon([2004,position,id,opening.salt]).toString()===commitments[position];
 }catch{return false;}
}
module.exports={protocol,cards,field,canonicalProof,verifyCertificate,verifyOpening};
