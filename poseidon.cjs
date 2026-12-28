'use strict';
// Standard circomlib Poseidon reference permutation, with fixed upstream
// constants. Native BigInt makes the verifier portable without a WASM runtime.
const constants=require('./poseidon-constants.json');
const P=21888242871839275222246405745257275088548364400416034343698204186575808495617n;
const parsed=new Map();
function poseidon(inputs){
 const n=inputs.length;
 if(!Object.hasOwn(constants,n))throw new Error('unsupported_poseidon_arity');
 if(!parsed.has(n)){
  const v=constants[n];parsed.set(n,{C:v.C.map(BigInt),M:v.M.map(row=>row.map(BigInt)),partial:v.partial});
 }
 const {C,M,partial}=parsed.get(n),t=n+1;
 let state=[0n,...inputs.map(v=>{const x=BigInt(v);if(x<0n||x>=P)throw new Error('noncanonical_field');return x;})];
 const pow5=x=>{const sq=x*x%P;return sq*sq%P*x%P;};
 for(let r=0;r<8+partial;r++){
  state=state.map((x,i)=>(x+C[r*t+i])%P);
  if(r<4||r>=4+partial)state=state.map(pow5);else state[0]=pow5(state[0]);
  state=M.map(row=>row.reduce((acc,m,j)=>(acc+m*state[j])%P,0n));
 }
 return state[0];
}
function deckRoot(commitments){
 if(!Array.isArray(commitments)||commitments.length!==52)throw new Error('invalid_deck_commitments');
 return poseidon(Array.from({length:4},(_,g)=>poseidon(commitments.slice(13*g,13*g+13)))).toString();
}
module.exports={poseidon,deckRoot,P};
