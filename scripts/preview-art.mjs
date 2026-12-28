import sharp from 'sharp';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

// Original seeded artwork. Nothing from the general-purpose public directory
// is copied except the approved hand plate from the design checkpoint.
export async function paint(site) {
  const dir = join(site,'entrance');
  await mkdir(dir,{recursive:true});
  await mkdir(join(site,'samples'),{recursive:true});
  const hands = await readFile('web/public/entrance/reaching.webp');
  if (createHash('sha256').update(hands).digest('hex') !== 'edc430c1652faeaf39b4574419521785f1ec889325488d99989311dbe2613732') {
    throw new Error('Hand artwork changed. Review the source before including it.');
  }
  await writeFile(join(dir,'reaching.webp'),hands);
  let seed=15783;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  const grid=Float32Array.from({length:65536},random);
  const at=(x,y)=>grid[(x&255)+((y&255)<<8)];
  const mix=(a,b,t)=>a+(b-a)*t;
  const smooth=t=>t*t*(3-2*t);
  function noise(x,y) {
    const a=Math.floor(x),b=Math.floor(y),s=smooth(x-a),t=smooth(y-b);
    return mix(mix(at(a,b),at(a+1,b),s),mix(at(a,b+1),at(a+1,b+1),s),t);
  }
  function fog(x,y) {
    let a=0;
    for(let j=0;j<7;j++){
      a+=noise(x,y)*.5**(j+1);
      const next=1.71*x-1.09*y;
      y=1.09*x+1.71*y;x=next;
    }
    return a;
  }
  const clamp=n=>Math.max(0,Math.min(n,1));
  for(const [name,w,h] of [['twilight',1500,950],['twilight-mobile',710,1300],
    ['cumulus',1250,800],['cumulus-mobile',670,1030],['dawn',1050,700]]){
    const raw=Buffer.alloc(w*h*4);
    const sky=name.startsWith('twilight');
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const x=i/w,y=j/h,k=4*(j*w+i);
      const n=fog(x*w/h*5+9,y*6+(name==='dawn'?33:0));
      const grain=(random()-.5)*6;
      if(sky) {
        const band=Math.exp(-((y-.46)**2)/.115);
        const nebula=Math.max(0,n-.31)*Math.exp(-((x+y*.6-.88)**2)/.14);
        const star=random()<.0012?random()*210:0;
        raw[k]=Math.min(255,15+54*band+65*nebula+grain+star);
        raw[k+1]=Math.min(255,10+23*band+35*nebula+grain+star);
        raw[k+2]=Math.min(255,35+52*band+98*nebula+grain+star);
        raw[k+3]=255;
      } else {
        const cloud=n*.59+y-1.13+.24*(2*x-1)**2;
        const light=clamp(.7-cloud*2+(n-.5)*1.6);
        raw[k]=130+119*light+grain;raw[k+1]=79+130*light+grain;raw[k+2]=111+59*light+grain;
        raw[k+3]=smooth(clamp(cloud*12))*247;
      }
    }
    await sharp(raw,{raw:{width:w,height:h,channels:4}}).webp({quality:85}).toFile(join(dir,name+'.webp'));
  }
  const svg=(w,h,s)=>Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 700 850">'+s+'</svg>');
  const colors=[['#251e65','#ee8896'],['#0c455c','#a4e4cc'],['#623758','#feb982'],
    ['#1e225b','#9689e7'],['#401b66','#ffabb8'],['#0b405c','#f49a83']];
  for(let i=0;i<6;i++) {
    const [sky,land] = colors[i], x=193+i*58;
    const stars=Array.from({length:100},()=>'<circle fill="#fff2d9" opacity="'+random()+'" r="'+(1+random()*2)+'" cx="'+random()*700+'" cy="'+random()*400+'"/>').join('');
    const art=svg(700,850,`<defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset=".69" stop-color="${land}"/><stop offset="1" stop-color="${sky}"/></linearGradient></defs>
    <rect width="700" height="850" fill="url(#g)"/>${stars}
    <circle cx="${x}" cy="281" r="123" fill="#ffefd2"/>
    <circle cx="${x}" cy="281" r="140" stroke="#ffefd2" opacity=".63" fill="none"/>
    <path d="M0 300Q210 ${600-i*47} 410 417T740 345V850H0Z" fill="${sky}" opacity=".58"/>
    <path d="M0 476Q130 ${330+i*46} 364 501T730 395V850H0Z" fill="${sky}"/>
    <path d="M0 500Q200 760 460 540T700 520V850H0Z" fill="#161328" opacity=".86"/>
    <path d="M114 133q0 22 23 22-23 0-23 22 0-22-23-22 23 0 23-22M554 86q0 33 32 33-32 0-32 33 0-33-32-33 32 0 32-33" fill="#fff6db"/>`);
    await sharp(art).webp({quality:86}).toFile(join(site,'samples',i+'.webp'));
  }
  // Original lightweight poster for reduced motion, save-data and no WebGL.
  const heart=svg(700,850,`<defs><radialGradient id="m" cx=".24" cy=".24" r=".88"><stop stop-color="#ffc4a6"/><stop offset=".29" stop-color="#c3354f"/><stop offset=".74" stop-color="#830f2b"/><stop offset="1" stop-color="#420f29"/></radialGradient></defs>
    <g fill="none" stroke="#9c223b" stroke-linecap="round"><path d="M202 321Q205 153 114 84M309 298C262 57 527 0 533 311" stroke-width="96"/><path d="M360 140L333 37M414 125L427 34M464 143L515 61" stroke-width="33"/></g>
    <path d="M142 281C218 168 484 150 572 309C666 488 539 780 461 789C366 796 56 603 91 405Q97 331 142 281Z" fill="url(#m)" stroke="#f69480" stroke-width="3"/>
    <path d="M245 392Q383 148 618 263" fill="none" stroke="url(#m)" stroke-width="92" stroke-linecap="round"/>
    <g fill="none" stroke="#feae83" stroke-linecap="round"><path d="M434 283Q444 376 399 429T398 590T449 760" stroke-width="9"/><path d="M418 357Q277 426 152 417M397 435Q343 520 204 555M394 566Q316 602 299 643M422 378Q516 367 531 303M395 490Q520 431 541 492M405 617Q451 621 474 685" stroke-width="5"/></g>`);
  for(const [suffix,w,h] of [['',1440,900],['-mobile',720,1380]]) {
    const p=await sharp(heart).resize({height:suffix?580:490}).png().toBuffer();
    await sharp({create:{width:w,height:h,channels:4,background:'#00000000'}}).composite([{input:p,gravity:'center'}])
      .webp({quality:90}).toFile(join(dir,'pulse'+suffix+'.webp'));
  }
}
