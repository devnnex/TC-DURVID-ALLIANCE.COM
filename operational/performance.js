/* Shared rendering and optional tools. Application data and permissions are unchanged. */
(() => {
  const root=new URL('./',document.currentScript.src),scripts=new Map(),frames=new Map();
  function loadScript(path){const url=new URL(path,root).href;if(!scripts.has(url)){const pending=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=url;script.onload=()=>resolve();script.onerror=()=>{script.remove();scripts.delete(url);reject(new Error('No se pudo abrir esta herramienta. Intenta nuevamente.'));};document.head.append(script);});scripts.set(url,pending);}return scripts.get(url);}
  function frame(key,render){if(frames.has(key))return;frames.set(key,requestAnimationFrame(()=>{frames.delete(key);render();}));}
  // Lucide keeps its source attribute on SVGs. Rendering them again replaces the same
  // nodes on every input; process only the newly inserted placeholders instead.
  if(window.lucide){const original=lucide.createIcons;lucide.createIcons=(options={})=>{const attr=options.nameAttr||'data-lucide';document.querySelectorAll('svg['+attr+']').forEach(svg=>svg.removeAttribute(attr));if(!document.querySelector('['+attr+']'))return;original(options);document.querySelectorAll('svg['+attr+']').forEach(svg=>svg.removeAttribute(attr));};}
  // Prepare one authorized view per idle turn, without delaying the first screen.
  // Callers recheck the current session before each task; nothing survives logout.
  function prepare(tasks,valid){const queue=[...tasks];const next=()=>{if(!queue.length||!valid())return;const run=()=>{if(!valid())return;try{queue.shift()();}finally{next();}};if(window.requestIdleCallback)requestIdleCallback(run,{timeout:500});else setTimeout(run,0);};next();}
  window.AlliancePerformance={loadScript,frame,prepare};
  // Do not rebuild a control while someone is using it. Keep only the newest
  // render and apply it after focus leaves, within the same authenticated scope.
  const waiting=new Map(),rootKeys=new WeakMap();let interactionScope='',releaseFrame=0,rootSerial=0;
  const scope=()=>{const i=window.OracleDb?.identity?.();return JSON.stringify(i?[i.endpoint,i.location,i.context?.user?.business_id,i.context?.user?.id,i.context?.roles,i.context?.permissions,i.context?.is_owner]:[location.pathname]);};
  const activeControl=()=>{let el=document.activeElement;while(el?.shadowRoot?.activeElement)el=el.shadowRoot.activeElement;return el;};
  const editing=root=>{const el=activeControl();return !!root&&(root.contains(document.activeElement)||root.contains(el))&&!!el&&(el.matches('input,textarea,select')||el.isContentEditable);};
  function flush(){releaseFrame=0;const current=scope();for(const [key,job]of waiting){if(current!==job.scope||!job.root.isConnected){waiting.delete(key);continue;}if(editing(job.root))continue;waiting.delete(key);const x=scrollX,y=scrollY,parents=[];for(let el=job.root;el;el=el.parentElement)if(el.scrollHeight>el.clientHeight||el.scrollWidth>el.clientWidth)parents.push([el,el.scrollTop,el.scrollLeft]);job.run();for(const [el,top,left]of parents)if(el.isConnected){el.scrollTop=top;el.scrollLeft=left;}if(scrollX!==x||scrollY!==y)window.scrollTo({left:x,top:y,behavior:'instant'});}}
  const release=()=>{if(!releaseFrame)releaseFrame=requestAnimationFrame(flush);};
  document.addEventListener('focusin',()=>{const current=scope();if(current!==interactionScope){waiting.clear();interactionScope=current;}});
  document.addEventListener('focusout',release);window.addEventListener('alliance-logout',()=>{waiting.clear();interactionScope='';});
  function defer(root,key,run){const current=scope();if(current!==interactionScope){waiting.clear();interactionScope=current;return false;}if(editing(root)){waiting.set(key,{root,run,scope:current});return true;}waiting.delete(key);return false;}
  function replace(root,html,retry){
    if(!editing(root)){root.innerHTML=html;return true;}
    const field=document.activeElement,template=document.createElement('template');template.innerHTML=html;
    const identifying=[...field.attributes].filter(a=>a.name==='id'||a.name==='name'||a.name.startsWith('data-')&&!a.name.startsWith('data-draft')).map(a=>'['+CSS.escape(a.name)+'="'+CSS.escape(a.value)+'"]');
    const selector=field.tagName.toLowerCase()+identifying.join(''),index=[...root.querySelectorAll(selector)].indexOf(field),next=template.content.querySelectorAll(selector)[index];
    const path=(node,end)=>{const result=[];for(let p=node;p&&p!==end;p=p.parentNode)result.unshift(p);return result;},oldPath=path(field,root),newPath=path(next,template.content);
    if(!next||oldPath.length!==newPath.length||oldPath.some((n,i)=>n.nodeName!==newPath[i].nodeName)){if(!rootKeys.has(root))rootKeys.set(root,++rootSerial);defer(root,'replace:'+rootKeys.get(root),retry||(()=>replace(root,html)));return false;}
    const x=scrollX,y=scrollY,scrolls=oldPath.filter(n=>n.nodeType===1).map(n=>[n,n.scrollTop,n.scrollLeft]);scrolls.push([root,root.scrollTop,root.scrollLeft]);
    for(let i=0;i<oldPath.length;i++){
      const parent=i?oldPath[i-1]:root,keep=oldPath[i],replacement=newPath[i],incoming=i?newPath[i-1]:template.content,siblings=[...incoming.childNodes],oldSiblings=[...parent.childNodes];let after=false,anchor=keep.nextSibling;
      for(const node of siblings){if(node===replacement){after=true;continue;}if(after){parent.insertBefore(node,anchor);}else parent.insertBefore(node,keep);}
      for(const node of oldSiblings)if(node!==keep)node.remove();
    }
    for(const [el,top,left]of scrolls){el.scrollTop=top;el.scrollLeft=left;}if(scrollX!==x||scrollY!==y)window.scrollTo({left:x,top:y,behavior:'instant'});return true;
  }
  window.AllianceInteraction={editing,flush,defer,replace};
})();
