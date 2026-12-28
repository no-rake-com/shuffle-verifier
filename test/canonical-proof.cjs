'use strict';
const assert=require('node:assert/strict');
const {canonicalProof,verifyCertificate}=require('../verifier.cjs');
const {deckRoot}=require('../poseidon.cjs');
const proof={protocol:'groth16',curve:'bn128',pi_a:['1','2','1'],pi_b:[['1','2'],['3','4'],['1','0']],pi_c:['1','2','1']};
const Q=21888242871839275222246405745257275088696311157297823662689037894645226208583n;
(async()=>{
 assert(canonicalProof(proof));
 const commitments=Array(52).fill('1'),expected={context:['1','2'],entropy:['3','4'],serverCommitment:'5'};
 const packet={version:2,commitments,publicSignals:[deckRoot(commitments),...expected.context,...expected.entropy,'5'],proof};
 let calls=0;const checker=async()=>{calls++;return true;};
 assert(await verifyCertificate({},packet,expected,checker));
 for(const key of ['pi_a','pi_c'])for(const value of [[Q.toString(),'2','1'],['01','2','1'],[1,'2','1'],['1','2','2'],['0','1','0'],['1','2']]){
  const changed=structuredClone(packet);changed.proof[key]=value;
  assert.equal(await verifyCertificate({},changed,expected,checker),false,key);
 }
 for(const value of [Q.toString(),'-1','01','0x1',1,null])for(const row of [0,1])for(const col of [0,1]){
  const changed=structuredClone(packet);changed.proof.pi_b[row][col]=value;
  assert.equal(await verifyCertificate({},changed,expected,checker),false,'invalid G2 coordinate');
 }
 for(const value of [[['1','2'],['3','4']], [['1','2'],['3','4'],['0','0']], [['1','2'],['3','4'],['1','1']]])assert(!canonicalProof({...proof,pi_b:value}));
 assert(!canonicalProof({...proof,unused:'1'}));assert(!canonicalProof({...proof,protocol:'plonk'}));
 assert.equal(calls,1,'noncanonical values must never reach the mathematical checker');
 console.log('PASS: canonical Groth16 proof boundary rejects coordinate aliases, malformed points and extra fields');
})().catch(e=>{console.error(e);process.exitCode=1;});
