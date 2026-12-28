'use strict';
function applyRunoutOptions(document,packet){
 // Older servers omit the packet; current servers advertise only counts that fit.
 const allowed=Array.isArray(packet?.allowedCounts)?packet.allowedCounts:[2,3];
 for(const count of [2,3]){
  const button=document.getElementById(count===2?'dealTwice':'dealThreeTimes');
  if(button){button.disabled=!allowed.includes(count);button.style.display=button.disabled?'none':'';}
 }
}
module.exports={applyRunoutOptions};
