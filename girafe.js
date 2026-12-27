/* La girafe-unité, signature de Girafomètre : 1 girafe = 5 m. Charger après moteur.js.
   girafe(c, x, y, h, options)  une girafe de h pixels, pieds en (x, y). Options : miroir, robe, tache, sombre,
                                cou (0 replié, 1 déplié), allume (graduations du cou, 0 à 1), clin, tete (radians).
   pile(c, x, y, h, i0, i1, options)       girafes empilées en équilibre, de la i0-ième à la i1-ième.
   colonne(c, x, y, pxParGirafe, n, pas, largeur, A, B)   de très loin : une bande = « pas » girafes. */
(()=>{
const C={encre:'#14231f',papier:'#f3efe4',vif:'#ffcf33',accent:'#ff5a36'},mix=(a,b,x)=>a+(b-a)*x;
/* ---------- La girafe-unité : boîte de 300 x 500, pieds en y=500, cornes en y=0 ---------- */
const P2=s=>new Path2D(s);
const G={pf:P2('M150 290L174 290L168 500L152 500Z M62 296L88 296L79 500L63 500Z'),
 pp:P2('M178 270L208 270L201 500L183 500Z M34 284L68 284L56 500L38 500Z'),
 sab:P2('M183 480H201.5V500H183Z M38 480H57V500H38Z'),
 corps:P2('M28 262C28 230 58 220 100 212L160 192C196 186 214 204 214 236L209 296C206 318 190 322 170 320L62 318C38 316 28 296 28 262Z'),
 tete:P2('M194 50C197 28 216 22 234 28L286 60C300 69 297 90 280 92L238 90C212 92 197 78 194 50Z'),
 oreille:P2('M200 44C184 30 170 30 160 36C168 52 184 60 202 56Z')};
const TACHES=[[62,250,20,15],[104,240,18,17],[146,226,17,14],[80,288,19,13],[124,280,18,15],[168,262,17,18],[186,300,12,10],[44,286,9,9]];
function girafe(c,x,y,h,{miroir=false,robe=C.vif,tache=C.accent,sombre=C.encre,cou=1,allume=1,clin=0,tete=0}={}){
  const k=h/500;c.save();c.translate(x,y);c.scale(miroir?-k:k,k);c.translate(-120,-500);
  if(h<9){c.fillStyle=miroir?tache:robe;c.fillRect(88,0,64,500);c.restore();return;}
  const fin=h>70,dx=-(1-cou)*46,dy=(1-cou)*158; // le cou se déplie comme un mètre
  c.fillStyle=tache;c.fill(G.pf);
  if(fin){c.strokeStyle=robe;c.lineWidth=7;c.lineCap='round';c.beginPath();c.moveTo(34,246);c.quadraticCurveTo(12,272,17,330);c.stroke();c.fillStyle=sombre;c.beginPath();c.ellipse(17,342,8,17,0,0,7);c.fill();}
  c.fillStyle=robe;c.fill(G.pp);if(fin){c.fillStyle=sombre;c.fill(G.sab);}
  c.fillStyle=robe;c.fill(G.corps);
  const A=[134,222],B=[200+dx,62+dy],B2=[246+dx,72+dy],A2=[214,256];
  c.beginPath();c.moveTo(...A);c.lineTo(...B);c.lineTo(...B2);c.lineTo(...A2);c.closePath();c.fill();
  c.fillStyle=tache;TACHES.forEach(([X,Y,a,b],i)=>{c.beginPath();c.ellipse(X,Y,a,b,i,0,7);c.fill();});
  // Graduations du cou : la signature de la chaîne.
  c.strokeStyle=tache;c.lineCap='round';const n=7;
  if(cou>.4)for(let i=0;i<n;i++){const u=(i+.7)/n,X=mix(A[0],B[0],u),Y=mix(A[1],B[1],u),l=(i%2?24:40)*(1-.3*u);if(allume*n<i+.5&&fin)c.strokeStyle='rgb(20 35 31 / .18)';c.lineWidth=10*Math.min(1,.5+cou/2);c.beginPath();c.moveTo(X+3,Y);c.lineTo(X+3+l,Y+l*.12);c.stroke();}
  c.translate(dx,dy);c.translate(214,70);c.rotate(tete);c.translate(-214,-70);
  c.strokeStyle=sombre;c.lineWidth=8;c.beginPath();c.moveTo(214,36);c.lineTo(209,11);c.moveTo(233,34);c.lineTo(232,9);c.stroke();
  c.fillStyle=sombre;c.beginPath();c.arc(209,8,8,0,7);c.arc(232,8,8,0,7);c.fill();
  c.fillStyle=tache;c.fill(G.oreille);c.fillStyle=robe;c.fill(G.tete);
  c.fillStyle=sombre;c.beginPath();c.ellipse(234,50,6,Math.max(.8,6*(1-clin)),0,0,7);c.fill();
  if(fin){c.beginPath();c.ellipse(284,72,2.6,3.6,-.4,0,7);c.fill();c.lineWidth=3;c.beginPath();c.moveTo(262,84);c.quadraticCurveTo(276,86,287,81);c.stroke();}
  c.restore();}
// Pile en équilibre : une sur deux est retournée, les pieds de l'une reposent sur la tête de l'autre.
const ECART=95/500;
function pile(c,x,y,h,i0,i1,o={},bal=0){for(let i=i0;i<i1;i++){const Y=y-i*h;if(Y<-20||Y-h>1960)continue;girafe(c,x+(i%2?ECART*h:0)+bal*i*i*.5-ECART*h/2,Y,h,{...o,miroir:!!(i%2)});}}
// Colonne vue de loin : trop fine pour des girafes, bandes alternées de « pas » girafes. Largeur non à l'échelle.
function colonne(c,x,y,pxParGirafe,n,pas,l,A,B){const q=pas*pxParGirafe;for(let i=0;i*pas<n;i++){const h=Math.min(q,(n-i*pas)*pxParGirafe);c.fillStyle=i%2?B:A;c.fillRect(x-l/2,y-i*q-h,l,h+.6);}}
window.Girafe={girafe,pile,colonne,ECART};
})();
