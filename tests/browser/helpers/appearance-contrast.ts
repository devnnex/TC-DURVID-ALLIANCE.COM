import type {Page} from '@playwright/test';
export async function contrastIssues(page:Page){
 return page.evaluate(()=>{
  const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
  const color=(value:string)=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=value;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].map((v,i)=>i===3?v/255:v);};
  const luminance=(rgb:number[])=>rgb.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
  const parent=(el:Element):Element|null=>el.parentElement||((el.getRootNode() as ShadowRoot).host??null);
  function background(el:Element){const layers:number[][]=[];let current:Element|null=el;while(current){const c=color(getComputedStyle(current).backgroundColor);layers.push(c);if(c[3]===1)break;current=parent(current);}let result=[255,255,255];for(const layer of layers.reverse())result=result.map((v,i)=>layer[i]*layer[3]+v*(1-layer[3]));return result;}
  const issues:Array<{selector:string;text:string;ratio:number;color:string;background:string}>=[];
  function inspect(scope:Document|ShadowRoot){for(const el of scope.querySelectorAll('*')){
   if(el.shadowRoot)inspect(el.shadowRoot);
   if(!el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})||el.closest('[aria-hidden="true"],.sr-only,script,style,option,[disabled]')||el.getAttribute('aria-disabled')==='true')continue;
   const style=getComputedStyle(el),size=parseFloat(style.fontSize);if(size<1||style.opacity==='0')continue;
   let text=[...el.childNodes].filter(n=>n.nodeType===Node.TEXT_NODE).map(n=>n.textContent?.trim()).filter(Boolean).join(' '),foreground=style.color;
   if(el instanceof HTMLInputElement||el instanceof HTMLTextAreaElement){if(el instanceof HTMLInputElement&&['checkbox','radio','range','color','hidden','password'].includes(el.type))continue;text=el.value||el.placeholder;if(!el.value&&el.placeholder)foreground=getComputedStyle(el,'::placeholder').color;}
   if(el instanceof HTMLSelectElement)text=el.selectedOptions[0]?.textContent||'';
   if(!text||el.getBoundingClientRect().width<2||el.getBoundingClientRect().height<2)continue;
   const bg=background(el),fg=color(foreground),composite=fg.slice(0,3).map((v,i)=>v*fg[3]+bg[i]*(1-fg[3]));
   const a=luminance(composite),b=luminance(bg),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05),minimum=size>=24||size>=18.66&&parseFloat(style.fontWeight)>=700?3:4.5;
   if(ratio+.001<minimum)issues.push({selector:el.tagName.toLowerCase()+(el.id?'#'+el.id:'')+(typeof el.className==='string'?'.'+el.className.trim().split(/\s+/).slice(0,3).join('.'):''),text:text.slice(0,80),ratio:Math.round(ratio*100)/100,color:style.color,background:'rgb('+bg.map(Math.round).join(',')+')'});
  }}inspect(document);return issues;
 });
}
