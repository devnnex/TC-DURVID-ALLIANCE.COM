/* The web edition never authenticates locally or stores credential proofs.
 * Retired credentials are revoked on logout without deleting drafts or pending operations. */
globalThis.AllianceOfflineAuth=(()=>{
  const credentialKey=(business,username)=>'credential:'+ALLIANCE_CONFIG.API_URL.replace(/\/$/,'')+':'+business+':'+String(username).trim()+(globalThis.BRANCH_CONFIG?.slug?':branch:'+encodeURIComponent(BRANCH_CONFIG.slug):'');
  async function logout(context){if(!context?.user)return;const key=credentialKey(context.user.business_slug,context.user.username),storage=globalThis.AllianceBrowserStorage||localStorage;storage.setItem('alliance-offline-revoked:'+key,'1');try{const profile=await AllianceOffline.authStore.get(key);if(profile?.context?.user?.id===context.user.id)await AllianceOffline.authStore.put({...profile,activeWrap:null,requireOnlineLogin:true});}catch{}}
  return {ready:()=>false,remember:async()=>{},cacheSession:async()=>{},logout,restore:async()=>null,restoreSession:async()=>null,active:async()=>null,login:async()=>{throw new Error('Conéctate a internet para iniciar sesión.');},ttl:0,credentialKey};
})();
