// ───────────────────────── Shaders ─────────────────────────
// World: x runs along the shore (repeats every W metres), y is up, z runs from sea (-) to land (+).
// Simulation textures cover z from Z0 to Z0+L. Texture guide:
//   uS   water state: depth, x momentum, z momentum, breaking strength
//   uB   ground: sand height, rock height, edits, resting height
//   uD   water ready to draw: surface height, depth, x speed, z speed (smooth)
//   uF   foam, bubbles, stirred-up sand, breaking     uW  wetness, film, stranded foam, swash marks
//   uA   how far the flow has carried the foam pattern (two staggered copies)
const W = 64, L = 44, Z0 = -30, H0 = 2.4;
const DR = [-10, -3, 20, 12.5];      // x, z, width, depth of the fine footprint layer
const GL_COMMON = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray;
#define PI 3.14159265
const float W=${W}.,L=${L}.,Z0=${Z0}.,H0=${H0.toFixed(2)},G=9.81;
uniform float T[${LAYER.length}];
${LAYER.map((t, i) => `#define T_${t.id} T[${i}]`).join('\n')}
uniform float uT,uDt,uTide,uDx; uniform vec2 uN;
uniform vec4 uSw[6]; uniform float uSp[6];
vec2 suv(vec2 p){return vec2(p.x/W+.5,(p.y-Z0)/L);}
vec2 wpos(vec2 uv){return vec2((uv.x-.5)*W,Z0+uv.y*L);}
float h11(float n){return fract(sin(n*127.1)*43758.5453);}
float h12(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 h22(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h12(i),h12(i+vec2(1,0)),f.x),mix(h12(i+vec2(0,1)),h12(i+vec2(1,1)),f.x),f.y);}
// Sum of the incoming waves in open water: height, slope and flow
float swell(vec2 p,out vec2 g,out vec2 v){float e=0.;g=vec2(0);v=vec2(0);float c0=sqrt(G*(H0+uTide));
 for(int i=0;i<6;i++){vec4 s=uSw[i];float a=uSp[i]+s.y*p.x+s.z*(p.y-Z0),c=s.x*cos(a);e+=c;g-=s.x*sin(a)*s.yz;v+=c*normalize(s.yz+1e-6);}
 v*=c0/(H0+uTide);return e;}
// Smooth cubic lookup from four bilinear taps
vec4 B3(sampler2D s,vec2 uv,vec2 n){vec2 x=uv*n-.5,f=fract(x);x-=f;vec2 f2=f*f,f3=f2*f,w0=(1.-f)*(1.-f)*(1.-f)/6.,w1=(4.-6.*f2+3.*f3)/6.,w3=f3/6.,w2=1.-w0-w1-w3;
 vec2 a=w0+w1,b=w2+w3,p0=(x-.5+w1/a)/n+0./n,p1=(x+1.5+w3/b)/n;p0+=0.;
 return (texture(s,vec2(p0.x,p0.y))*a.x+texture(s,vec2(p1.x,p0.y))*b.x)*a.y+(texture(s,vec2(p0.x,p1.y))*a.x+texture(s,vec2(p1.x,p1.y))*b.x)*b.y;}
`;
const VS_QUAD = `#version 300 es
out vec2 uv;void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;uv=p;gl_Position=vec4(p*2.-1.,0,1);}`;
const SH = {};

// ── Ground: edits, slow slumping, settling to a new beach shape ──
SH.bed = `in vec2 uv;out vec4 o;uniform sampler2D uB,uBase,uRk,uD;uniform vec4 uTool;uniform float uSnap;
void main(){ivec2 c=ivec2(gl_FragCoord.xy),n=ivec2(uN);vec4 b=texelFetch(uB,c,0);vec4 t=texelFetch(uBase,c,0);vec2 p=wpos(uv);
 float rest=mix(b.a,t.r,max(uSnap,1.-exp(-uDt*2.)));float d=b.b*(1.-uSnap);
 if(uTool.w!=0.){float dx=abs(p.x-uTool.x);dx=min(dx,W-dx);float r=length(vec2(dx,p.y-uTool.y))/uTool.z;d+=uTool.w*exp(-r*r*2.5);d=clamp(d,-1.1,1.6);}
 if(d!=0.||uTool.w!=0.){float s=0.,m=0.;for(int i=0;i<4;i++){ivec2 q=c+ivec2(i==0?1:i==1?-1:0,i==2?1:i==3?-1:0);q.x=(q.x+n.x)%n.x;q.y=clamp(q.y,0,n.y-1);float e=texelFetch(uB,q,0).b;s+=e;m=max(m,abs(e-d));}
  vec4 w=texture(uD,uv);float sp=length(w.ba);float wash=smoothstep(.01,.06,w.g);
  d=mix(d,s*.25,clamp(smoothstep(.55*uDx,1.1*uDx,m)*.5+wash*min(sp*sp*.05,.2),0.,.8)*min(uDt*60.,1.));d*=1.-min(wash*sp*sp*.10*uDt,.2);}
 float rk=texelFetch(uRk,c,0).r*T_rocks-20.*(1.-T_rocks);
 o=vec4(rest+d,rk,d,rest);}`;

// ── Ready-to-draw ground: sand, rock, sun shadow, openness ──
SH.bedr = `in vec2 uv;out vec4 o;uniform sampler2D uB;uniform vec3 uSun;
float top(vec2 q){ivec2 n=ivec2(uN),c=ivec2(floor(suv(q)*uN));c.x=(c.x%n.x+n.x)%n.x;c.y=clamp(c.y,0,n.y-1);vec4 b=texelFetch(uB,c,0);return max(b.r,b.g);}
void main(){vec4 b=texelFetch(uB,ivec2(gl_FragCoord.xy),0);vec2 p=wpos(uv);float s=1.,y=b.r+.03;vec2 d=normalize(uSun.xz+1e-5);float k=uSun.y/max(length(uSun.xz),.02);
 if(T_shade>.01)for(int i=1;i<40;i++){float t=float(i)*uDx*(.7+float(i)*.045);float h=top(p+d*t)-(y+k*t);s=min(s,1.-smoothstep(-.02-.05*t,.02+.05*t,h));}
 float ao=0.;for(int i=0;i<8;i++){float a=float(i)*.785;ao+=clamp((top(p+vec2(cos(a),sin(a))*.55)-b.r)*.9,0.,1.);}
 o=vec4(b.r,b.g,s,1.-ao*.11);}`;

// ── Method 1 and 4: shallow-water equations, second order in space, keeps still water perfectly still ──
SH.swe = `in vec2 uv;out vec4 o;uniform sampler2D uS,uB;uniform float uLanes;
struct P{float e,u,v,h;};
P at(ivec2 c){ivec2 n=ivec2(uN);c.x=(c.x+n.x)%n.x;c.y=clamp(c.y,0,n.y-1);vec4 s=texelFetch(uS,c,0),b=texelFetch(uB,c,0);float h=s.x,q=2.*h/(h*h+max(h*h,1e-6));P p;p.h=h;p.u=s.y*q;p.v=s.z*q;p.e=h+max(b.r,b.g);return p;}
float mm(float a,float b){return a*b<=0.?0.:(abs(a)<abs(b)?a:b);}
P sl(P a,P b,P c){P r;float k=b.h<.012?0.:.5;r.e=k*mm(b.e-a.e,c.e-b.e);r.u=k*mm(b.u-a.u,c.u-b.u);r.v=k*mm(b.v-a.v,c.v-b.v);r.h=k*mm(b.h-a.h,c.h-b.h);return r;}
P ad(P a,P s,float k){a.e+=s.e*k;a.u+=s.u*k;a.v+=s.v*k;a.h=max(0.,a.h+s.h*k);return a;}
// HLL flux between left and right, normal speed in u. Returns flux and the depths used.
vec3 hll(P l,P r,out float hl,out float hr){float bl=l.e-l.h,br=r.e-r.h,b=max(bl,br);hl=max(0.,l.e-b);hr=max(0.,r.e-b);
 if(hl<1e-5&&hr<1e-5)return vec3(0);
 float cl=sqrt(G*hl),cr=sqrt(G*hr);float sl=min(l.u-cl,r.u-cr),sr=max(l.u+cl,r.u+cr);
 if(hl<1e-5){sl=r.u-2.*cr;sr=r.u+cr;}if(hr<1e-5){sl=l.u-cl;sr=l.u+2.*cl;}
 vec3 ul=vec3(hl,hl*l.u,hl*l.v),ur=vec3(hr,hr*r.u,hr*r.v),fl=vec3(ul.y,ul.y*l.u+.5*G*hl*hl,ul.y*l.v),fr=vec3(ur.y,ur.y*r.u+.5*G*hr*hr,ur.y*r.v);
 if(sl>=0.)return fl;if(sr<=0.)return fr;return (sr*fl-sl*fr+sl*sr*(ur-ul))/(sr-sl);}
P sw(P a){float t=a.u;a.u=a.v;a.v=t;return a;}
void main(){ivec2 c=ivec2(gl_FragCoord.xy);vec4 s=texelFetch(uS,c,0);
 P m=at(c),z1=at(c+ivec2(0,-1)),z2=at(c+ivec2(0,1));vec3 U=vec3(m.h,m.h*m.u,m.h*m.v),d=vec3(0);float hl,hr,r=uDt/uDx;
 float gx=0.;P x1=m,x2=m;
 {P zz1=at(c+ivec2(0,-2)),zz2=at(c+ivec2(0,2));P a=sl(z1,m,z2),b=sl(zz1,z1,m),e=sl(m,z2,zz2);
  P mL=ad(m,a,-1.),mR=ad(m,a,1.);vec3 f1=hll(sw(ad(z1,b,1.)),sw(mL),hl,hr);d+=vec3(f1.x,f1.z,f1.y+.5*G*(mL.h*mL.h-hr*hr));
  vec3 f2=hll(sw(mR),sw(ad(z2,e,-1.)),hl,hr);d-=vec3(f2.x,f2.z,f2.y+.5*G*(mR.h*mR.h-hl*hl));d.z+=G*.5*(mL.h+mR.h)*((mL.e-mL.h)-(mR.e-mR.h));}
 if(uLanes<.5){x1=at(c+ivec2(-1,0));x2=at(c+ivec2(1,0));P zz1=at(c+ivec2(-2,0)),zz2=at(c+ivec2(2,0));P a=sl(x1,m,x2),b=sl(zz1,x1,m),e=sl(m,x2,zz2);
  P mL=ad(m,a,-1.),mR=ad(m,a,1.);vec3 f1=hll(ad(x1,b,1.),mL,hl,hr);d+=vec3(f1.x,f1.y+.5*G*(mL.h*mL.h-hr*hr),f1.z);
  vec3 f2=hll(mR,ad(x2,e,-1.),hl,hr);d-=vec3(f2.x,f2.y+.5*G*(mR.h*mR.h-hl*hl),f2.z);d.y+=G*.5*(mL.h+mR.h)*((mL.e-mL.h)-(mR.e-mR.h));}
 U+=r*d;U.x=max(U.x,0.);
 vec2 p=wpos(uv);float h=U.x;vec2 vel=h>1e-4?U.yz/h:vec2(0);
 float sp=length(vel);vel/=1.+uDt*G*.0005*sp/pow(max(h,.004),1.3333);vel*=min(1.,7./max(sp,1e-3));
 // Breaking: the flow is squeezing together, or the front is too steep
 float squeeze=-((z2.v-z1.v)+(x2.u-x1.u))/(2.*uDx),steep=length(vec2(x2.h>.01&&x1.h>.01?x2.e-x1.e:0.,z2.h>.01&&z1.h>.01?z2.e-z1.e:0.))/(2.*uDx);
 float k=smoothstep(.7,2.6,squeeze)*smoothstep(.015,.10,h)+smoothstep(.22,.5,steep)*smoothstep(.05,.2,h);
 k=max(min(k,1.),s.w*exp(-uDt*3.6));
 // Sand drinks a little of the thinnest water; the sea edge feeds in the swell and swallows what comes back
 float ground=m.e-m.h;h=max(0.,h-uDt*.0022*smoothstep(uTide,uTide+.15,ground)*(1.-smoothstep(.02,.06,h)));
 float a=clamp(1.-(p.y-Z0)/5.,0.,1.);if(a>0.){vec2 g,v;float e=swell(p,g,v);float w=1.-exp(-uDt*9.*a*a);h=mix(h,max(0.,uTide+e-ground),w);vel=mix(vel,v,w);k*=1.-w;}
 if(h<2e-4)vel=vec2(0);
 o=vec4(h,vel*h,k);}`;

// ── Method 2: virtual pipes ──
SH.pipeq = `in vec2 uv;out vec4 o;uniform sampler2D uS,uB,uQ;
float sf(ivec2 c,out float h){ivec2 n=ivec2(uN);c.x=(c.x+n.x)%n.x;c.y=clamp(c.y,0,n.y-1);vec4 b=texelFetch(uB,c,0);h=texelFetch(uS,c,0).x;return h+max(b.r,b.g);}
void main(){ivec2 c=ivec2(gl_FragCoord.xy);float h,a,b,d,e;float y=sf(c,h);vec4 n=vec4(sf(c+ivec2(-1,0),a),sf(c+ivec2(1,0),b),sf(c+ivec2(0,-1),d),sf(c+ivec2(0,1),e));
 vec4 A=uDx*max(vec4(h),.5*(h+vec4(a,b,d,e)));vec4 q=max(vec4(0),texelFetch(uQ,c,0)*exp(-uDt*.25)+uDt*G*A*(y-n)/uDx);
 if(c.y==0)q.z=0.;if(c.y==int(uN.y)-1)q.w=0.;float sum=q.x+q.y+q.z+q.w;q*=min(1.,h*uDx*uDx/max(sum*uDt,1e-7));o=q;}`;
SH.pipeh = `in vec2 uv;out vec4 o;uniform sampler2D uS,uB,uQ;
vec4 Q(ivec2 c){ivec2 n=ivec2(uN);c.x=(c.x+n.x)%n.x;if(c.y<0||c.y>=n.y)return vec4(0);return texelFetch(uQ,c,0);}
void main(){ivec2 c=ivec2(gl_FragCoord.xy);vec4 s=texelFetch(uS,c,0),q=Q(c);float l=Q(c+ivec2(-1,0)).y,r=Q(c+ivec2(1,0)).x,b=Q(c+ivec2(0,-1)).w,t=Q(c+ivec2(0,1)).z;
 float h=max(0.,s.x+uDt*(l+r+b+t-q.x-q.y-q.z-q.w)/(uDx*uDx));vec2 v=.5*vec2(l-q.x+q.y-r,b-q.z+q.w-t)/(uDx*max(.5*(h+s.x),.01));v=clamp(v,-5.,5.);
 vec2 p=wpos(uv);vec4 bd=texelFetch(uB,c,0);float g0=max(bd.r,bd.g);float a=clamp(1.-(p.y-Z0)/5.,0.,1.);if(a>0.){vec2 g,vv;float e=swell(p,g,vv);h=mix(h,max(0.,uTide+e-g0),1.-exp(-uDt*9.*a*a));}
 float rise=(h-s.x)/max(uDt,1e-5);float k=max(smoothstep(.35,1.1,rise)*smoothstep(.01,.1,h)*step(Z0+6.,p.y),s.w*exp(-uDt*2.6));o=vec4(h,v*h,k);}`;

// ── Method 3: wave equation ──
SH.wave = `in vec2 uv;out vec4 o;uniform sampler2D uQ,uB;
float g0(ivec2 c){vec4 b=texelFetch(uB,c,0);return max(b.r,b.g);}
void main(){ivec2 c=ivec2(gl_FragCoord.xy),n=ivec2(uN);vec4 q=texelFetch(uQ,c,0);float s=0.;for(int i=0;i<4;i++){ivec2 k=c+ivec2(i==0?1:i==1?-1:0,i==2?1:i==3?-1:0);k.x=(k.x+n.x)%n.x;k.y=clamp(k.y,0,n.y-1);s+=texelFetch(uQ,k,0).x;}
 float h=max(0.,uTide-g0(c));float c2=G*max(h,.06);float v=q.y+uDt*c2*(s-4.*q.x)/(uDx*uDx);v*=exp(-uDt*(.05+1.6*(1.-smoothstep(.0,.5,h))));float e=q.x+uDt*v;e=mix(e,s*.25*.985,smoothstep(.02,-.1,uTide-g0(c)));
 vec2 p=wpos(uv);float a=clamp(1.-(p.y-Z0)/5.,0.,1.);if(a>0.){vec2 g,vv;float w=1.-exp(-uDt*9.*a*a);e=mix(e,swell(p,g,vv),w);v*=1.-w;}
 o=vec4(clamp(e,-1.5,1.5),v,0,0);}`;

// ── Methods written as formulas, plus the ones that hand over a ready height ──
SH.ana = `in vec2 uv;out vec4 o;uniform sampler2D uB,uSd,uQ,uSp1,uHist;uniform sampler2DArray uRec;uniform float uM,uRecA,uRecB,uRecF,uHistT,uPer,uAmp;
// Summed waves that follow a precomputed travel time, so they slow and bend with depth
float shoal(vec2 p,vec4 sd,float h0,out float brk,out vec2 v){float e=0.;brk=0.;float gr=pow(H0/max(h0,.12),.25);
 for(int i=0;i<6;i++){vec4 s=uSw[i];float a=uSp[i]+s.y*p.x+s.w*sd.g;a+=.55*(1.-clamp(h0/H0,0.,1.))*sin(a);float c=(exp(1.1*cos(a))-1.326)/1.68;e+=s.x*gr*c;}
 float lim=.42*max(h0,0.)+.05;brk=smoothstep(.75,1.25,e/lim)*smoothstep(1.7,.7,h0);e=lim*tanh(e/lim);v=vec2(0,e*sqrt(G/max(h0,.1)));return e;}
void main(){vec2 p=wpos(uv);vec4 b=texelFetch(uB,ivec2(gl_FragCoord.xy),0),sd=texture(uSd,uv);float bed=max(b.r,b.g),h0=uTide-bed,h=0.,k=0.;vec2 v=vec2(0);
 float d=p.y-sd.a+(vn(p*1.3)-.5)*.25;
 if(uM<2.5){vec4 q=texture(uQ,uv);h=max(0.,uTide+q.x-bed);v=vec2(0,q.x*sqrt(G/max(h0,.15)))*step(.01,h);k=smoothstep(.5,1.6,q.y)*smoothstep(1.,.3,h0)*step(.01,h);}
 else if(uM<4.5){ // particle slice, delayed along the shore
  float sh=sd.a;float zz=p.y-sh*(1.-smoothstep(-8.,-20.,p.y));float del=1.6+1.1*sin(p.x*PI*2./W+.6)+.45*sin(p.x*PI*6./W);
  vec4 q=texture(uHist,vec2((zz+28.)/38.,fract(uHistT-del*60./256.)));float e=q.x;h=max(0.,e-bed);if(q.w<.5)h=0.;v=vec2(0,q.y);k=q.z*step(.01,h);}
 else if(uM<5.5){vec4 q=texture(uSp1,uv);h=max(0.,uTide+q.r-bed);v=q.ba/max(abs(q.r)+.05,.05)*min(1.,h*20.);k=clamp(q.g,0.,1.)*step(.005,h);}
 else if(uM<6.5){vec4 A=texture(uRec,vec3(uv,uRecA)),B=texture(uRec,vec3(uv,mod(uRecA+1.,48.))),C=texture(uRec,vec3(uv,uRecB)),E=texture(uRec,vec3(uv,uRecB+1.));
  vec4 q=mix(A,B,uRecF);if(uRecB>=0.){float w=smoothstep(0.,8.,uRecA+uRecF);q=mix(mix(C,E,uRecF),q,w);}h=q.x;v=q.yz/max(q.x,.004)*step(.002,q.x);k=q.w;}
 else if(uM<8.5){vec2 vv;float e=shoal(p,sd,h0,k,vv);h=max(0.,uTide+e*smoothstep(-.25,.1,h0)-bed);v=vv*step(.01,h);
  if(uM<7.5){ // ballistic swash
   float gs=1.05,tu=0.;float om=uSw[0].w,ph=-(uSp[0]+uSw[0].y*p.x+om*sd.b)/(2.*PI);float n=floor(ph);
   for(int j=0;j<3;j++){float id=n-float(j),t=(ph-id)*2.*PI/om;float r=h11(id*.37+3.),lobe=vn(vec2(p.x*.32,id*7.))*.7+vn(vec2(p.x*1.1,id*3.))*.3;
    float u0=(1.35+1.5*sqrt(uAmp))*(.72+.4*r)*(.72+.56*lobe);tu=u0/gs;float top=u0*u0/(2.*gs);float zf=t<tu?u0*t-.5*gs*t*t:top-.5*gs*.42*(t-tu)*(t-tu);
    float x=zf-d;if(x>0.&&d>-2.5&&b.g<b.r+.01){float hh=(.03*smoothstep(0.,.12,x)+.11*smoothstep(0.,3.,x))*smoothstep(-2.5,-1.,d);float up=t<tu?1.-t/tu:-min(1.,(t-tu)/tu*.42);
     if(hh>h){h=hh;v=vec2(0,u0*up);k=max(k,smoothstep(.9,.0,x)*max(up,0.)*1.1);}}}}}
 else if(uM<9.5){float per=uPer*.8,lam=4.6;float f=fract(sd.r/lam-uT/per+.06*sin(p.x*.6)),id=floor(sd.r/lam-uT/per);
  float env=smoothstep(-17.,-4.,sd.r)*(1.-smoothstep(-.2,1.3,sd.r));float sh=smoothstep(0.,.72,f)*(1.-smoothstep(.86,1.,f));float brk=smoothstep(.55,.85,f)*(1.-smoothstep(.93,1.,f));
  float e=env*uAmp*.7*(sh-.45);h=max(0.,uTide+e-bed);v=vec2(0,1.6*env*(sh-.35))*step(.01,h);k=brk*env*smoothstep(.25,.6,vn(vec2(p.x*.25,id*5.)+.3)+.25)*step(.01,h);}
 else if(uM<10.5){float e=(.05+uAmp*.28)*sin(uT*2.*PI/uPer);h=max(0.,uTide+e-bed);k=step(.004,h)*smoothstep(.32,.0,h)*(.55+.45*sin(h*46.-uT*2.2+vn(p*.9)*5.));v=vec2(0,.35*cos(uT*2.*PI/uPer));}
 else{float s=sin(uT*2.*PI/uPer);float run=.7+(.7+1.8*uAmp)*(.5+.5*s);float x=run-(p.y-sd.a);h=max(0.,h0);if(x>0.&&b.g<b.r+.01)h=max(h,.02*smoothstep(0.,.08,x));k=smoothstep(1.1,.0,x)*step(0.,x)+.25*step(0.,x)*smoothstep(4.,1.,x);v=vec2(0);}
 o=vec4(h,v*h,min(k,1.));}`;
SH.poke = `in vec2 uv;out vec4 o;uniform sampler2D uS;uniform vec4 uTool;void main(){vec4 s=texelFetch(uS,ivec2(gl_FragCoord.xy),0);vec2 p=wpos(uv),d=p-uTool.xy;d.x-=W*round(d.x/W);float r=length(d)/uTool.z,g=exp(-r*r*2.);
 s.x+=uTool.w*g;s.yz+=normalize(d+1e-4)*g*r*uTool.w*9.*(s.x+.02);s.w=max(s.w,g*.9*step(.02,s.x));o=s;}`;
SH.pokeq = `in vec2 uv;out vec4 o;uniform sampler2D uQ;uniform vec4 uTool;void main(){vec4 s=texelFetch(uQ,ivec2(gl_FragCoord.xy),0);vec2 p=wpos(uv),d=p-uTool.xy;d.x-=W*round(d.x/W);float r=length(d)/uTool.z;s.x+=uTool.w*exp(-r*r*2.);o=s;}`;
SH.qin = `in vec2 uv;out vec4 o;uniform sampler2D uS,uB;void main(){ivec2 c=ivec2(gl_FragCoord.xy);vec4 s=texelFetch(uS,c,0),b=texelFetch(uB,c,0);o=vec4(s.x>.02?clamp(s.x+max(b.r,b.g)-uTide,-.8,.8)*.7:0.,0,0,0);}`;
SH.copy = `in vec2 uv;out vec4 o;uniform sampler2D uS;void main(){o=texture(uS,uv);}`;
SH.rec = `in vec2 uv;out vec4 o;uniform sampler2D uS;void main(){ivec2 c=ivec2(gl_FragCoord.xy)*2;o=.25*(texelFetch(uS,c,0)+texelFetch(uS,c+ivec2(1,0),0)+texelFetch(uS,c+ivec2(0,1),0)+texelFetch(uS,c+ivec2(1,1),0));}`;

// ── State to a smooth surface for drawing ──
SH.disp = `in vec2 uv;out vec4 o;uniform sampler2D uS,uB;uniform float uLanes;
vec4 S(ivec2 c){ivec2 n=ivec2(uN);c.x=(c.x+n.x)%n.x;c.y=clamp(c.y,0,n.y-1);vec4 s=texelFetch(uS,c,0),b=texelFetch(uB,c,0);float r=step(b.r+.01,b.g);return vec4(s.x+max(b.r,b.g),s.x,s.yz/max(s.x,.004)*step(.0015,s.x))*(1.-0.*r);}
float rk(ivec2 c){ivec2 n=ivec2(uN);c.x=(c.x+n.x)%n.x;c.y=clamp(c.y,0,n.y-1);vec4 b=texelFetch(uB,c,0);return step(b.r+.01,b.g);}
void main(){ivec2 c=ivec2(gl_FragCoord.xy);vec4 m=S(c);float sand=texelFetch(uB,c,0).r;vec4 a=vec4(0);float w=0.;bool rock=rk(c)>.5;
 int R=rock?3:1;for(int j=-R;j<=R;j+=(rock?1:1))for(int i=-R;i<=R;i++){vec4 s=S(c+ivec2(i,j));if(s.y>.003&&(rk(c+ivec2(i,j))<.5||!rock)){float k=rock?1.:(i==0?2.:1.)*(j==0?2.:1.);a+=s*k;w+=k;}}
 if(rock){if(w>0.){a/=w;o=vec4(a.x,max(0.,a.x-sand),a.zw*.3);}else o=vec4(sand,0,0,0);return;}
 if(uLanes>.5&&m.y>.003){for(int i=-2;i<=2;i++){vec4 s=S(c+ivec2(i,0));if(s.y>.003){a+=s*3.;w+=3.;}}}
 if(m.y>.003&&w>0.){a/=w;float t=smoothstep(.01,.08,m.y)*.75;o=vec4(mix(m.x,a.x,t),0,mix(m.zw,a.zw,t));o.y=max(0.,o.x-sand);}else o=vec4(sand+m.y,m.y,m.zw);}`;

// ── Foam, bubbles, stirred-up sand ──
// How hard water is driving into a rock here, in metres a second, and which way the rock faces
const IMPACT = `float rkh(vec2 q){vec4 b=texture(uBr,suv(q));return clamp(b.g-b.r,0.,1.);}
float impact(vec2 q,out vec2 n){n=-vec2(rkh(q+vec2(.45,0))-rkh(q-vec2(.45,0)),rkh(q+vec2(0,.45))-rkh(q-vec2(0,.45)));float l=length(n);if(l<.03){n=vec2(0,-1);return 0.;}n/=l;vec4 a=texture(uD,suv(q+n*.35)),b=texture(uD,suv(q+n*.8));
 return max(max(0.,-dot(a.ba,n))*smoothstep(.015,.16,a.g),max(0.,-dot(b.ba,n))*smoothstep(.015,.16,b.g)*.85)*smoothstep(.02,.2,l);}
`;
SH.foam = `in vec2 uv;out vec4 o;uniform sampler2D uF,uD,uS,uB,uBr;
${IMPACT}void main(){vec4 d=texture(uD,uv);vec2 p=wpos(uv);vec2 q=p-d.ba*uDt;vec4 f=texture(uF,suv(q));float k=texelFetch(uS,ivec2(gl_FragCoord.xy),0).w;float h=d.g,sp=length(d.ba);float wet=smoothstep(.002,.008,h);
 float thin=1.-smoothstep(.02,.15,h);
 f.r=f.r*exp(-uDt/mix(2.6,4.2,thin))+k*uDt*1.9*(1.-.45*thin);f.r=min(f.r,1.1)*wet;
 f.g=min(1.,f.g*exp(-uDt/1.7)+k*uDt*2.2*smoothstep(.1,.5,h))*wet;
 float lift=smoothstep(.6,2.2,sp)*smoothstep(1.1,.1,h)*smoothstep(.01,.05,h);f.b=min(1.,f.b*exp(-uDt/3.)+(lift*.55+k*.35*smoothstep(1.6,.3,h))*uDt)*wet;
 if(T_splash>.01&&wet>0.){vec2 n;float I=impact(p,n)*T_splash;f.r=min(1.1,f.r+smoothstep(.35,1.8,I)*uDt*5.);f.g=min(1.,f.g+smoothstep(.4,1.8,I)*uDt*3.5);}
 f.a=k;float a=smoothstep(Z0+1.,Z0+5.,p.y);f.rgb*=mix(exp(-uDt*2.),1.,a);o=f;}`;
SH.adv = `in vec2 uv;out vec4 o;uniform sampler2D uA,uD;uniform vec2 uRe;
void main(){vec4 d=texture(uD,uv);vec2 p=wpos(uv),m=d.ba*uDt;vec4 a=texture(uA,suv(p-m));a+=m.xyxy;a=clamp(a,-24.,24.);if(uRe.x>.5)a.xy=vec2(0);if(uRe.y>.5)a.zw=vec2(0);if(d.g<.004)a*=exp(-uDt*.4);o=a;}`;
// ── What the sand remembers ──
SH.wet = `in vec2 uv;out vec4 o;uniform sampler2D uWt,uD,uF,uB;uniform float uDry;
void main(){vec4 w=texelFetch(uWt,ivec2(gl_FragCoord.xy),0),d=texture(uD,uv),f=texture(uF,uv);float h=d.g,sp=length(d.ba);float in_=smoothstep(.003,.009,h);vec2 p=wpos(uv);float lvl=texelFetch(uB,ivec2(gl_FragCoord.xy),0).r-uTide;
 float low=1.-smoothstep(.02,.28,lvl);
 w.r=max(w.r*exp(-uDt*uDry/mix(38.,400.,low)),max(in_,low*.85));
 w.g=max(w.g-uDt*uDry/mix(4.2,9.,low),in_);
 w.b=mix(w.b*exp(-uDt/7.),f.r*.95,in_);
 vec2 e=vec2(0,1.5/uN.y);float hn=texture(uD,uv+e).g;float edge=smoothstep(.004,.012,h)*(1.-smoothstep(.004,.02,hn))*(1.-smoothstep(.06,.4,sp))*step(.1,lvl);
 w.a=max(w.a*exp(-uDt/70.)*mix(1.,exp(-uDt*5.),smoothstep(.018,.045,h)),edge);
 o=w;}`;
// ── Fine sand layer for steps ──
SH.fine = `in vec2 uv;out vec4 o;uniform sampler2D uDtx,uD;uniform vec4 uStamp[4],uDR;
void main(){vec4 a=texelFetch(uDtx,ivec2(gl_FragCoord.xy),0);vec2 p=uDR.xy+uv*uDR.zw;vec4 d=texture(uD,suv(p));float wash=smoothstep(.004,.03,d.g),sp=length(d.ba);
 a.r*=exp(-uDt*(wash*(.5+1.3*sp)+.004));a.g*=exp(-uDt*.75);
 for(int i=0;i<4;i++){vec4 s=uStamp[i];if(s.w==0.)continue;vec2 q=p-s.xy;float c=cos(s.z),n=sin(s.z);q=vec2(c*q.x-n*q.y,n*q.x+c*q.y);q.x*=sign(s.w);if(abs(q.x)>.6||abs(q.y)>.6)continue;
  float heel=length((q-vec2(0,.115))*vec2(1.,.9))-.052,ball=length((q-vec2(-.012,-.07))*vec2(.92,1.))-.066,mid=max(abs(q.x-.018)-.036,abs(q.y-.02)-.10);float f=min(min(heel,ball),mid);
  for(int t=0;t<5;t++){float ft=float(t);vec2 tp=vec2(-.052+ft*.027,-.158+ft*ft*.0052);f=min(f,length(q-tp)-(.0215-ft*.0026));}
  float dep=smoothstep(.014,-.02,f)*(.030+.012*smoothstep(.06,.13,abs(q.y-.02)));float rim=exp(-pow((f-.022)/.014,2.))*.009;
  a.r=mix(a.r,-dep,smoothstep(.012,-.006,f))+rim*(1.-wash);a.g=max(a.g,smoothstep(.17,.03,f)*(1.-wash));}
 o=a;}`;

// ── Particles: spray, foam flecks, driftwood ──
SH.spr = `in vec2 uv;layout(location=0) out vec4 o;layout(location=1) out vec4 o2;uniform sampler2D uP,uV,uD,uF;
void main(){ivec2 c=ivec2(gl_FragCoord.xy);vec4 p=texelFetch(uP,c,0),v=texelFetch(uV,c,0);float id=float(c.x)+float(c.y)*96.;
 if(p.w>0.){float mist=step(1.5,v.w);v.y-=uDt*mix(9.81,.5,mist);v.xyz*=exp(-uDt*mix(.35,1.6,mist));v.z+=uDt*mist*.5;p.xyz+=v.xyz*uDt;p.w-=uDt/mix(1.1,2.6,mist);float y=texture(uD,suv(p.xz)).r;if(p.y<y-.02)p.w=0.;}
 else{vec2 r=h22(vec2(id*1.37,fract(uT*.731)*917.)),r2=h22(vec2(fract(uT*.517)*811.,id*2.11));vec2 q=wpos(vec2(r.x,mix(.2,.86,r.y)));vec4 d=texture(uD,suv(q)),f=texture(uF,suv(q));float sp=length(d.ba);
  float k=f.a*smoothstep(.12,.45,d.g)*smoothstep(1.,2.4,sp)*T_spray;float mist=step(.72,r2.x)*T_mist;
  if(T_mist>.5&&T_spray<.5&&f.a<1.5){k=f.a*smoothstep(.12,.45,d.g)*smoothstep(1.,2.4,sp)*.5;mist=1.;}
  if(r2.y<k*.85){vec2 a=h22(r2*713.+id);float hit=step(1.5,f.a);float up=mix(.7+2.4*a.x*a.x+.5*sp,1.5+1.5*sp*(.35+a.x),hit);p=vec4(q.x,d.r+.03,q.y,1.);
   v=vec4(d.b*mix(1.15,-.2,hit)+(a.y-.5)*1.3,up*mix(1.,.7,mist),d.a*mix(1.12,.1,hit)+(h11(id+uT)-.5)*1.1,mist*2.+mix(h11(id*3.1)*.9,.35+.55*h11(id*3.1),hit));}
  else p.w=0.;}
 o=p;o2=v;}`;
// Splash thrown up by rocks. Kinds: 0 drop, 1 torn sheet of water, 2 mist
SH.jet = `in vec2 uv;layout(location=0) out vec4 o;layout(location=1) out vec4 o2;uniform sampler2D uP,uV,uD,uBr;uniform vec4 uRocks[11];
${IMPACT}
void main(){ivec2 c=ivec2(gl_FragCoord.xy);vec4 p=texelFetch(uP,c,0),v=texelFetch(uV,c,0);float id=float(c.x)+float(c.y)*128.;
 if(p.w>0.){float K=floor(v.w);v.y-=uDt*(K>1.5?1.1:9.81);v.xyz*=exp(-uDt*(K<.5?.25:K<1.5?.8:2.1));if(K>1.5)v.xz+=uDt*vec2(.25,.6);p.xyz+=v.xyz*uDt;p.w-=uDt/(K<.5?1.5:K<1.5?.95:2.4);
  vec4 b=texture(uBr,suv(p.xz));float y=texture(uD,suv(p.xz)).r;
  if(b.g>b.r&&b.g>y&&p.y<b.g&&K<1.5){vec2 g=vec2(texture(uBr,suv(p.xz+vec2(.2,0))).g-texture(uBr,suv(p.xz-vec2(.2,0))).g,texture(uBr,suv(p.xz+vec2(0,.2))).g-texture(uBr,suv(p.xz-vec2(0,.2))).g)/.4;g=clamp(g,-2.,2.);p.y=b.g+.01;v.xz=v.xz*.55-g*.55;v.y=abs(v.y)*.12;p.w-=.12;}
  else if(p.y<y-.01&&v.y<0.)p.w=0.;}
 else{vec2 r=h22(vec2(id*1.31,fract(uT*.713)*877.)),r2=h22(vec2(fract(uT*.577)*911.,id*1.77)),r3=h22(vec2(id*.37+fract(uT*.331)*613.,id*.91));p.w=0.;
  int ri=int(r2.x*10.999);vec4 rk=uRocks[ri];float an=r.x*6.2832;vec2 q=rk.xy+vec2(cos(an),sin(an))*rk.zw*(.72+.55*r.y);q.x-=W*round(q.x/W);vec2 n;float I=impact(q,n);vec4 d=texture(uD,suv(q));
  if(I>.4&&d.g>.01&&rkh(q)<.35){float j=vn(vec2(an*4.5+float(ri)*9.,uT*2.2)),big=min(rk.z,1.6)/1.2;
   if(r2.y<smoothstep(.4,2.,I)*(.16+.70*j*j)*T_splash){float E=min(I,2.8)*(.55+.9*j),K=r3.x<.50?0.:r3.x<.90?1.:2.;if(K>1.5&&T_mist<.5)K=0.;
    float up=E*(K<.5?.9+1.75*r3.y*r3.y:K<1.5?.8+1.25*r3.y:.6+.7*r3.y)*mix(.8,1.12,min(big,1.));vec2 t=vec2(-n.y,n.x);vec2 xz=n*E*(.12+.42*r.y)+t*(r.y-.5)*E*.75+d.ba*.22;
    p=vec4(q.x,d.r+.03+r3.y*.05,q.y,1.);v=vec4(xz.x,up,xz.y,K+.02+.95*h11(id*3.1+uT));p.xyz+=v.xyz*uDt*r.x;}}}
 o=p;o2=v;}`;
// Where rocks are wet, and how much white water is running off them
SH.rwet = `in vec2 uv;out vec4 o;uniform sampler2D uRw,uD,uBr;
${IMPACT}
void main(){ivec2 c=ivec2(gl_FragCoord.xy),N=ivec2(uN);vec4 s=texelFetch(uRw,c,0);vec2 m=vec2(-9,0);for(int i=0;i<4;i++){ivec2 q=c+ivec2(i==0?1:i==1?-1:0,i==2?1:i==3?-1:0);q.x=(q.x+N.x)%N.x;q.y=clamp(q.y,0,N.y-1);m=max(m,texelFetch(uRw,q,0).rg);}
 vec2 p=wpos(uv),n;vec4 d=texture(uD,uv);float I=impact(p,n)*T_splash;float L=d.g>.015?d.r+.05+min(I*I*.32,1.5)*(.65+.6*vn(p*3.)):-5.;
 L=max(max(s.r-uDt*.11,L),m.x-uDx*.9);float f=max(s.g*exp(-uDt/2.4),smoothstep(.35,1.4,I));f=max(f,m.y*(1.-uDt*.8)-uDx*.75);o=vec4(max(L,-5.),f,0,1);}`;
SH.flt = `in vec2 uv;out vec4 o;uniform sampler2D uG,uD,uF,uBr;uniform vec4 uDrop;uniform float uInit;
void main(){ivec2 c=ivec2(gl_FragCoord.xy);vec4 p=texelFetch(uG,c,0);float id=float(c.x)+float(c.y)*96.;bool wood=id<160.;
 if(uInit>.5){vec2 r=h22(vec2(id,7.));p=wood?vec4((r.x-.5)*W,mix(-1.5,4.6,r.y),r.x*6.28,1.):vec4(0,0,0,0);}
 if(wood){vec4 d=texture(uD,suv(p.xy));float fl=smoothstep(.012,.07,d.g);p.xy+=d.ba*fl*.85*uDt;p.z+=(d.b-d.a*.4)*fl*uDt*(h11(id)-.5)*2.;
  if(uDrop.w>0.&&abs(id-uDrop.z)<2.5)p=vec4(uDrop.xy+(h22(vec2(id,uT))-.5)*.9,h11(uT+id)*6.28,1.);
  if(p.y<-13.){vec2 r=h22(vec2(id,uT));p=vec4((r.x-.5)*W,1.+r.y*2.5,r.x*6.28,1.);}}
 else{vec4 d=texture(uD,suv(p.xy));p.xy+=d.ba*uDt;p.w-=uDt/(2.5+4.*h11(id));if(d.g<.004)p.w-=uDt*.35;
  if(p.w<=0.){vec2 r=h22(vec2(id,fract(uT*.37)*733.));vec2 q=wpos(vec2(r.x,mix(.35,.9,r.y)));vec4 f=texture(uF,suv(q));float hh=texture(uD,suv(q)).g;p=(f.r*.8+f.a>.25+.6*h11(id+uT)&&hh>.01)?vec4(q,h11(id*1.7),1.):vec4(0,0,0,0);}}
 p.x-=W*round(p.x/W);o=p;}`;
SH.meter = `in vec2 uv;out vec4 o;uniform sampler2D uF,uD;void main(){float k=0.,s=0.;for(int j=0;j<8;j++)for(int i=0;i<8;i++){vec2 q=vec2((floor(gl_FragCoord.x)+(float(i)+.5)/8.)/8.,.3+.55*(float(j)+.5)/8.);k+=texture(uF,q).a;vec4 d=texture(uD,q);s+=length(d.ba)*smoothstep(.0,.03,d.g)*smoothstep(.5,.1,d.g);}o=vec4(k/16.,s/50.,0,1);}`;

// ── Textures made once ──
SH.texA = `in vec2 uv;out vec4 o; // lace, small bubbles, soft noise, caustic net
vec2 wor(vec2 p,float n,float s){vec2 i=floor(p),f=fract(p);float a=9.,b=9.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y),q=mod(i+g,n);vec2 r=g+.12+.76*h22(q+s)-f;float d=dot(r,r);if(d<a){b=a;a=d;}else if(d<b)b=d;}return sqrt(vec2(a,b));}
float pn(vec2 p,float n){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h12(mod(i,n)),h12(mod(i+vec2(1,0),n)),f.x),mix(h12(mod(i+vec2(0,1),n)),h12(mod(i+vec2(1,1),n)),f.x),f.y);}
float fb(vec2 u,float n){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*pn(u*n,n);n*=2.;a*=.5;}return s/.97;}
void main(){vec2 u=uv;vec2 wp=u+.035*(vec2(fb(u,4.),fb(u+.37,4.))-.5)*2.;vec2 a=wor(wp*7.,7.,1.),b=wor(wp*17.,17.,5.),c=wor(u*46.,46.,9.),d=wor(u*92.,92.,3.);
 float w1=1.-smoothstep(0.,.42,a.y-a.x),w2=1.-smoothstep(0.,.40,b.y-b.x),n=fb(u,6.);float lace=max(w1*.95,w2*.72)*(.62+.6*n)+.14*n;
 float bub=smoothstep(.5,.12,c.x)*.6+smoothstep(.45,.1,d.x)*.5;vec2 cw=u+.05*(vec2(fb(u+.11,5.),fb(u+.63,5.))-.5)*2.;vec2 k=wor(cw*8.,8.,21.);float cau=pow(1.-smoothstep(0.,.55,k.y-k.x),2.4);
 o=vec4(clamp(lace,0.,1.),clamp(bub,0.,1.),n,cau);}`;
SH.texR = `in vec2 uv;out vec4 o; // ripple slopes and height, sand grain
void main(){vec2 g=vec2(0);float h=0.;for(int i=0;i<44;i++){float f=float(i);vec2 r=h22(vec2(f,3.));float a=r.x*6.28,m=2.+floor(pow(r.y,1.5)*26.);vec2 k=floor(vec2(cos(a),sin(a)*1.3)*m+.5);float l=max(length(k),1.),A=1./pow(l,1.25);float p=dot(k,uv)*2.*PI+f*2.4;h+=A*sin(p);g+=A*cos(p)*k;}
 float n=0.;vec2 q=uv*256.;n=h12(floor(q))*.6+h12(floor(q*.5)+9.)*.4;o=vec4(g*.045+.5,h*.12+.5,n);}`;
SH.sky = `in vec2 uv;out vec4 o;uniform vec3 uSun,uSunC;uniform float uGrey;
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<6;i++){s+=a*vn(p);p=p*2.03+17.;a*=.5;}return s;}
void main(){float az=(uv.x-.5)*2.*PI,y=uv.y*uv.y;vec3 d=normalize(vec3(sin(az)*sqrt(1.-y*y),y,-cos(az)*sqrt(1.-y*y)));float el=uSun.y;float day=smoothstep(-.02,.45,el);
 vec3 zen=mix(vec3(.10,.17,.36),vec3(.10,.36,.86),day),hor=mix(vec3(.80,.52,.36),vec3(.60,.86,1.06),day);zen=mix(zen,vec3(.40,.45,.50),uGrey);hor=mix(hor,vec3(.66,.69,.71),uGrey);
 vec3 c=mix(hor,zen,pow(d.y,.38));float s=max(dot(d,uSun),0.);c+=uSunC*(.05*pow(s,6.)+.10*pow(s,48.)+.35*pow(s,700.))*(1.-.7*uGrey);
 vec2 q=d.xz/(d.y+.12);float n=fbm(q*.75+3.),n2=fbm(q*.75+3.+uSun.xz*.10);float cl=smoothstep(mix(.54,.36,uGrey),.80,n)*smoothstep(.015,.16,d.y);float lit=clamp(.62+(n-n2)*3.2,0.,1.2);
 vec3 cc=mix(mix(vec3(.50,.57,.66),vec3(1.05,1.02,.98),lit),mix(vec3(.45,.42,.46),vec3(1.25,.86,.62),lit),1.-day);cc=mix(cc,vec3(.62,.65,.68)*(.7+.4*lit),uGrey);c=mix(c,cc,cl*.88);
 float hz=.018+.050*smoothstep(1.35,2.,az+.25*sin(az*3.))*(.55+.9*fbm(vec2(az*6.,2.)));if(az>1.05){float r=smoothstep(1.05,1.5,az)*smoothstep(3.14,2.2,az);float mt=r*(.030+.085*fbm(vec2(az*4.5,1.)));c=mix(c,mix(vec3(.20,.31,.33),hor,.58),smoothstep(mt+.0025,mt-.0025,d.y));}
 o=vec4(c,1);}`;
const GL_LIGHT = `uniform vec3 uSun,uSunC,uAmb,uEye;uniform sampler2D uSky;uniform float uView;
vec3 sky(vec3 d,float r){float az=atan(d.x,-d.z)/(2.*PI)+.5;return textureLod(uSky,vec2(az,sqrt(clamp(d.y,0.,1.))),r).rgb;}
vec3 tone(vec3 c){c*=.60;c=c*(2.51*c+.03)/(c*(2.43*c+.59)+.14);return pow(clamp(c,0.,1.),vec3(1./2.2));}
vec3 haze(vec3 c,vec3 p){vec3 d=p-uEye;float l=length(d);d/=l;return mix(c,sky(vec3(d.x,.012,d.z),1.),1.-exp(-pow(l*.0021,1.35)));}
vec3 ramp(float t){t=clamp(t,0.,1.);return clamp(vec3(-.5+2.6*t,.10+1.9*t-1.1*t*t,.42+1.6*t-2.6*t*t+1.4*t*t*t),0.,1.);}
`;

// ── The beach and the water are one surface ──
SH.surfV = `layout(location=0) in vec2 a;layout(location=1) in vec3 aL;uniform sampler2D uD,uF,uBr;uniform mat4 uVP;uniform float uTile;out vec3 vP;out vec2 vS;out float vK,vC;out vec2 vL;
void main(){vC=0.;vec2 p=vec2(a.x*W,a.y);vec2 uv=suv(p);float in_=smoothstep(Z0+1.,Z0+5.,p.y);vec4 d=B3(uD,uv,uN);float fade=smoothstep(170.,70.,-p.y);vec2 g,v;float e=uTide+swell(p,g,v)*fade;float y=mix(e,d.r,in_);float land=smoothstep(Z0+L-3.,Z0+L-.6,p.y);y=mix(y,aL.x,land);
 vec4 f=texture(uF,uv);vec4 rb=texture(uBr,uv);for(int i=0;i<4;i++){vec4 q=texture(uBr,uv+vec2(i==0?.7:i==1?-.7:0.,i==2?1.1:i==3?.5:0.)/vec2(W,L));if(q.g-q.r>rb.g-rb.r)rb=q;}float k=f.a*in_*(1.-land)*smoothstep(.02,.4,d.g)*(1.-smoothstep(-.1,.1,rb.g-rb.r));vec3 P=vec3(p.x+uTile*W,y,p.y);
 if(k>0.02){vec2 ex=vec2(0,1.2/uN.y);float back=B3(uD,uv+ex*4.,uN).r;float rise=max(0.,y-back);
  float lump=vn(vec2(p.x*2.6,p.y*2.6-uT*1.5))+.5*vn(vec2(p.x*6.,p.y*6.+uT*2.));P.y+=T_roller*k*(lump-.55)*min(.55*d.g,.20);
  float ahead=max(0.,y-B3(uD,uv+ex*3.,uN).r),c=T_curl*smoothstep(.15,.6,k)*smoothstep(.12,.34,ahead)*smoothstep(.35,.7,d.g);vC=c;P.z+=c*(.40+ahead*1.7);P.y+=c*ahead*.12;}
 vK=k;vS=p;vP=P;vL=aL.yz;gl_Position=uVP*vec4(P,1);}`;
SH.surf = `in vec3 vP;in vec2 vS;in float vK,vC;in vec2 vL;out vec4 o;
uniform sampler2D uD,uF,uWt,uA,uBr,uDtx,uTexA,uTexR,uSd;uniform vec3 uSand,uAbs,uScat;uniform vec2 uPh;uniform vec4 uDR;uniform float uFine,uDry;
#define R2(q) (texture(uTexR,q).xy*2.-1.)
void main(){vec2 p=vS,uv=suv(p);vec3 V=normalize(uEye-vP);float dist=length(uEye-vP);
 float sea=1.-smoothstep(Z0+1.,Z0+5.,p.y),land=smoothstep(Z0+L-3.,Z0+L-.6,p.y);vec2 e=1./uN;
 vec4 d=B3(uD,uv,uN),f=texture(uF,uv),w=B3(uWt,uv,uN);f.r=B3(uF,uv,uN).r;w*=1.-land;
 vec2 g0,v0;float sw=0.;if(sea>0.){sw=swell(p,g0,v0);d=mix(d,vec4(uTide+sw,H0+sw,v0),sea);f*=1.-sea;}d.g*=1.-land;
 float h=d.g;vec2 vel=d.ba;float sp=length(vel);
 // Broken-up water edge
 float en=texture(uTexA,p*.37).b-.5;float thr=.0065+.007*en;float wm=smoothstep(thr,thr+.0045,h);
 // Slopes of the ground
 vec2 gb=vec2(texture(uBr,uv+vec2(e.x,0)).r-texture(uBr,uv-vec2(e.x,0)).r,texture(uBr,uv+vec2(0,e.y)).r-texture(uBr,uv-vec2(0,e.y)).r)/(2.*uDx);gb=mix(gb,vL,max(land,0.));gb*=1.-sea;
 vec4 br=texture(uBr,uv);float shw=mix(1.,br.b,T_shade*(1.-land)*(1.-sea)),ao=mix(br.a,1.,max(land,sea));
 vec3 Lg=uSun;
 // ── Water surface slope
 vec2 ge=vec2(0);if(wm>0.){if(sea<1.){ge=vec2(B3(uD,uv+vec2(e.x,0),uN).r-B3(uD,uv-vec2(e.x,0),uN).r,B3(uD,uv+vec2(0,e.y),uN).r-B3(uD,uv-vec2(0,e.y),uN).r)/(2.*uDx);}ge=mix(ge,g0,sea);
  float ch=T_chop*smoothstep(.01,.25,h);float cf=1./(1.+dist*dist*.0009);vec4 A=T_adv>.5?texture(uA,uv)*(1.-sea):vec4(0);vec2 q1=p-A.xy,q2=p-A.zw;
  vec2 c1=mix(R2(q1*.21+vec2(.013,.021)*uT),R2(q2*.21+vec2(.013,.021)*uT+.4),uPh.x)+.8*R2(p*.47+vec2(-.03,.024)*uT)+.7*R2(p*.083+vec2(.008,.012)*uT);ge+=c1*ch*.34*mix(.45,1.,cf);
  if(vK>.02)ge+=T_roller*vK*(vec2(vn(p*5.+uT),vn(p*5.+9.-uT))-.5)*1.6;}
 ge*=min(1.,1.6/max(length(ge),1e-3));
 vec3 N=normalize(vec3(-ge.x,1.,-ge.y));
 // ── Look down to the sand along a bent ray
 vec2 bp=p;float depth=h;vec3 Rf=refract(-V,N,.75);vec2 slope=Rf.xz/max(-Rf.y,.25);
 if(T_bend>.01&&h>.02&&sea<1.){float dd=h;for(int i=0;i<2;i++){bp=p+slope*dd*T_bend;float bh=texture(uBr,suv(bp)).r;dd=clamp(d.r-bh,0.,H0+1.);}depth=mix(h,dd,T_bend);bp=p+slope*depth*T_bend;br=texture(uBr,suv(bp));shw=mix(1.,br.b,T_shade);}
 // ── Sand
 float near=1./(1.+dist*dist*.004),under0=smoothstep(.0,.03,h);vec4 tr=texture(uTexR,bp*1.7),ta=texture(uTexA,bp*.06);float grain=tr.a-.5;
 vec3 sand=uSand*(1.+grain*.34*near)*(.90+.22*ta.b);sand*=1.-.10*texture(uTexA,bp*.31).g*near;float dryv=1.-smoothstep(.1,.6,w.r*T_wet);vec2 lum=vec2(texture(uTexA,bp*.055+vec2(.004,0)).b-texture(uTexA,bp*.055-vec2(.004,0)).b,texture(uTexA,bp*.055+vec2(0,.004)).b-texture(uTexA,bp*.055-vec2(0,.004)).b);
 vec2 gs=gb+lum*dryv*(1.-under0)*1.5+(R2(bp*.9)*.05+R2(bp*.27)*.05*dryv+ (vec2(texture(uTexR,bp*3.1+.004).a,texture(uTexR,bp*3.1+vec2(.0,.004)).a)-tr.a)*.10*near)*(1.-.75*w.r*T_wet);
 // Ripples on the seabed
 float rz=smoothstep(.12,.5,depth)*(1.-smoothstep(1.5,2.3,depth))*(1.-sea);if(T_ripple>.01&&rz>0.){float wob=texture(uTexA,bp*.045).b*9.;float ph=bp.y*21.+wob+1.3*sin(bp.x*.9);gs.y+=T_ripple*rz*cos(ph)*.34;sand*=1.+T_ripple*rz*.11*sin(ph+.6);}
 // Steps
 float halo=0.;vec2 fu=(bp-uDR.xy)/uDR.zw;if(uFine>.5&&all(greaterThan(fu,vec2(0)))&&all(lessThan(fu,vec2(1)))){vec2 fe=vec2(.0125);vec4 a0=texture(uDtx,fu);float hx=texture(uDtx,fu+vec2(fe.x/uDR.z,0)).r-texture(uDtx,fu-vec2(fe.x/uDR.z,0)).r,hy=texture(uDtx,fu+vec2(0,fe.y/uDR.w)).r-texture(uDtx,fu-vec2(0,fe.y/uDR.w)).r;gs+=vec2(hx,hy)/(2.*fe.x)*.8*T_prints;halo=a0.g*T_halo;ao*=1.+clamp(a0.r*9.,-.45,.1)*T_prints;}
 float wetv=w.r*T_wet;float ragged=smoothstep(.18,.62,wetv+(ta.b-.5)*.35);float damp=max(ragged,wm)*(1.-halo*.85);
 float slopeOK=smoothstep(.03,.07,gb.y)*smoothstep(.55,.95,w.r)*(1.-smoothstep(.03,.09,h));if(T_rhomb>.01&&slopeOK>0.){vec2 wq=vec2(texture(uTexA,bp*.13).b,texture(uTexA,bp*.13+.5).b)-.5;vec2 q=(bp+wq*.55)*vec2(8.6,3.5);float r1=abs(fract(q.x+q.y)-.5)*2.,r2=abs(fract(q.x-q.y)-.5)*2.;float brk=smoothstep(.36,.62,texture(uTexA,bp*.21+.3).b);float r=max(smoothstep(.55,1.,r1)*brk,smoothstep(.55,1.,r2)*(1.-brk*.7));float am=T_rhomb*slopeOK*smoothstep(.46,.60,texture(uTexA,bp*.045+.2).b)*near;sand*=1.-.10*r*am;gs+=vec2(r1-r2,-(r1+r2-1.))*.09*am;}
 vec3 soaked=pow(sand,vec3(1.38))*vec3(.70,.69,.70);sand=mix(sand,mix(sand*.86,soaked,T_dark),damp);sand*=1.+halo*.12;
 // Grit lines at the top of each wash
 if(T_marks>.01){float mk=smoothstep(.16,.55,w.a*(.45+1.*texture(uTexA,bp*.9).b));float gr=smoothstep(.35,.62,texture(uTexR,bp*2.3).a*.7+texture(uTexA,bp*1.7).g*.5);sand=mix(sand,uSand*vec3(.34,.29,.25),mk*gr*.78*T_marks*(1.-wm));}
 vec3 Ns=normalize(vec3(-gs.x,1.,-gs.y));float ndl=max(dot(Ns,Lg),0.);
 // ── Sunlight reaching the sand
 float under=wm*smoothstep(.0,.05,depth);float cau=1.;if(T_caus>.01&&under>0.){vec2 cp=bp+Lg.xz/max(Lg.y,.3)*depth*.6;float c1=texture(uTexA,cp*.16+vec2(.017,.011)*uT+ge*.02).a,c2=texture(uTexA,cp*.19-vec2(.013,.019)*uT+.37).a;float cc=min(c1,c2)*5.+.5*(c1+c2)*.55;float am=smoothstep(.02,.35,depth)*(1.-smoothstep(1.6,3.,depth)*.7);float patch_=smoothstep(.30,.68,texture(uTexA,cp*.037+vec2(.004,-.003)*uT).b);cau=mix(1.,mix(.92,.74,patch_)+cc*mix(.28,1.05,patch_),T_caus*am);}
 // ── Foam coverage
 vec4 A=T_adv>.5?texture(uA,uv)*(1.-sea):vec4(0);vec2 q1=p-A.xy,q2=p-A.zw+vec2(3.1,7.7);float ph=T_adv>.5?uPh.x:0.;
 vec4 l1=mix(texture(uTexA,q1*.21),texture(uTexA,q2*.21),ph);float pat=l1.r;
 float st=T_streak*smoothstep(.25,1.1,-vel.y)*smoothstep(.35,.06,h);if(st>.01){float s1=mix(texture(uTexA,q1*vec2(.52,.07)).r,texture(uTexA,q2*vec2(.52,.07)).r,ph);pat=mix(pat,s1*1.15,st);}
 float dens=min(1.1,f.r+vC*.75)*T_foam*wm;float up=smoothstep(-.1,.5,vel.y);
 if(T_line>.01){float lip=(1.-smoothstep(.018,.052,h))*(.30+.80*up)*(1.-land);dens=max(dens,T_line*wm*lip*(.55+.7*texture(uTexA,p*.33).b));}
 float cov=T_lace>.5?smoothstep(1.02-dens,1.02-dens+.20+.25*dens,pat*.86+l1.g*.16)*smoothstep(0.,.10,dens):smoothstep(.0,1.,dens)*.92;
 float str=0.;if(T_strand>.01){float sd=w.b*T_strand*T_foam*(1.-wm)*(1.-land);float sp2=texture(uTexA,p*.23).r*.9+texture(uTexA,p*.61).g*.22;str=smoothstep(1.-sd,1.18-sd,sp2)*smoothstep(.03,.12,sd);cov=max(cov,str*.92);}
 // Foam shadow on the sand below
 if(T_fshad>.01&&under>0.&&dens>.02){vec2 o2=(bp-p)+Lg.xz/max(Lg.y,.35)*depth*.75;float s=mix(texture(uTexA,(q1+o2)*.21,1.5).r,texture(uTexA,(q2+o2)*.21,1.5).r,ph);float dn=texture(uF,suv(p+o2)).r;cau*=1.-.62*T_fshad*smoothstep(1.-dn,1.35-dn,s*.95);}
 vec3 lit=sand*(uSunC*ndl*shw*cau+uAmb*ao);
 // ── Through the water
 float cs=1./max(-Rf.y,.35),path=depth*(cs+.6);vec3 col=lit;float silt=f.b*T_silt;
 float seaD=sea*smoothstep(0.,1.,1.);path=mix(path,H0*(cs+.6)+min(40.,max(0.,-(p.y-Z0))*.6),seaD);
 if(wm>0.){vec3 ab=uAbs*T_tint;vec3 tr_=exp(-ab*path-silt*vec3(.5,.9,1.6)*min(path,1.2)*1.3);vec3 light=uSunC*max(Lg.y,.08)*mix(1.,shw,.5)+uAmb*1.1;
  vec3 sc=uScat*light*(1.-exp(-path*.42))*T_tint*1.15;sc=mix(sc,uSand*light*.42,clamp(silt*1.1*(1.-exp(-path*2.2)),0.,.8));
  if(T_bubble>.01){float b=f.g*T_bubble*smoothstep(.03,.4,h)*(.75+.5*l1.b);sc+=vec3(.34,.62,.62)*light*b*.34;tr_*=1.-.72*min(b,1.);}
  // Light through the thin top of a wave
  if(T_glow>.01){float tall=.8*smoothstep(.05,.8,d.r-uTide),back=pow(max(dot(-V,normalize(vec3(Lg.x,-.15,Lg.z))),0.),2.5);float face=smoothstep(.08,.6,length(ge));sc+=T_glow*uScat*vec3(1.1,2.1,1.5)*uSunC*(tall*(.12+.95*back)*(.35+.9*face));}
  vec3 wc=lit*tr_+sc;
  // Reflection
  float fr=.02+.98*pow(1.-max(dot(N,V),0.),5.);fr*=mix(.85,1.,smoothstep(.0,.05,h));vec3 R=reflect(-V,N);R.y=abs(R.y);vec3 rc=sky(R,1.2+min(dist*.012,2.));
  if(T_rrefl>.01&&sea<1.&&dist<45.){float t=.18;for(int i=0;i<16;i++){vec3 q=vP+R*t;vec4 b=textureLod(uBr,suv(q.xz),0.);if(b.g>q.y&&b.g>b.r+.03){rc=mix(rc,vec3(.13,.12,.11)*(uAmb+uSunC*.35*b.b),T_rrefl*.95);break;}t*=1.27;}}
  wc=mix(wc,rc,fr*T_refl);
  if(T_glit>.01){vec2 sg=ge+(R2(p*1.9+uT*.07)+R2(p*2.7-uT*.05))*.16*T_chop;vec3 Ng=normalize(vec3(-sg.x,1.,-sg.y));vec3 H=normalize(V+Lg);float nh=max(dot(Ng,H),0.);float sharp=mix(900.,240.,clamp(dist*.012,0.,1.));wc+=T_glit*uSunC*shw*pow(nh,sharp)*(sharp*.012)*(.04+fr)*2.6*smoothstep(.004,.03,h);}
  // Rounded front
  if(T_rim>.01){float bead=smoothstep(thr,thr+.008,h)*(1.-smoothstep(.014,.034,h))*(1.-sea);wc+=T_rim*bead*(.05*uAmb+.10*uSunC*max(Lg.y,.2))*near;}
  col=mix(col,wc,wm);}
 if(T_rim>.01&&land<1.){float dk=smoothstep(.0012,thr,h)*(1.-wm);col*=1.-.38*T_rim*dk;}
 // ── Film left on the sand
 float film=w.g*T_film*(1.-wm)*(1.-halo);if(T_soak>.5)film=smoothstep(.10,.36,w.g-(texture(uTexA,p*.13).b*.55+texture(uTexA,p*.53).b*.3-.12))*T_film*(1.-wm)*(1.-halo);
 float sheen=max(film,damp*(1.-wm)*.16);if(sheen>.01){vec3 Nf=normalize(vec3(-gb.x,1.,-gb.y)+vec3(-gs.x,0,-gs.y)*mix(.35,.05,film));float fr=.025+.975*pow(1.-max(dot(Nf,V),0.),4.6);vec3 R=reflect(-V,Nf);R.y=abs(R.y);vec3 rc=sky(R,mix(4.5,.6,film));
  if(T_rrefl>.01&&film>.2&&dist<45.){float t=.18;for(int i=0;i<16;i++){vec3 q=vP+R*t;vec4 b=textureLod(uBr,suv(q.xz),0.);if(b.g>q.y&&b.g>b.r+.03){rc=mix(rc,vec3(.13,.12,.11)*(uAmb+uSunC*.35*b.b),T_rrefl*.9);break;}t*=1.27;}}
  vec3 H=normalize(V+Lg);col=mix(col,rc,fr*sheen);col+=uSunC*shw*pow(max(dot(Nf,H),0.),mix(40.,420.,film))*mix(.05,1.6,film)*sheen*(.05+fr);}
 // Air holes
 if(T_holes>.01&&w.g>.05&&w.g<.98&&wm<.5&&dist<14.){vec2 q=p*11.,i=floor(q);vec2 r=h22(i);if(r.x>.90){float t=fract(uT*(.5+r.y)+r.x*9.);float rr=length(fract(q)-.3-.4*r)*2.6;float rad=.22+.5*t*step(t,.7);float ring=smoothstep(.12,.0,abs(rr-rad))*step(t,.7);float hole=smoothstep(.16,.05,rr);col=mix(col,col*.35,hole*.9*T_holes);col+=ring*.20*(uAmb+uSunC*.4)*T_holes*near;}}
 // ── Foam on top
 if(cov>.003){float em=0.;if(T_thick>.01){vec2 so=Lg.xz*.035;float a1=mix(texture(uTexA,(q1+so)*.21).r,texture(uTexA,(q2+so)*.21).r,ph)*.8+texture(uTexA,(p+so)*.61,1.2).g*.10,a0=pat*.8+texture(uTexA,p*.61,1.2).g*.10;em=(a0-a1)*T_thick;}
  vec3 Nn=normalize(vec3(-ge.x*.8,1.,-ge.y*.8));float nd=max(dot(Nn,Lg),0.)*.72+.28*max(Lg.y,.15);vec3 fc=vec3(.93,.95,.95)*(uSunC*nd*shw*.62*(1.+em*2.4)+uAmb*(.80+em*.9));float body=mix(.94,.88+.18*l1.g,near*T_thick);fc*=body;
  col=mix(col,fc,clamp(cov,0.,1.)*mix(.95,.86,wm));}
 if(uView>.5){vec3 g=vec3(dot(col,vec3(.3,.6,.1)))*.35+.05;float v=uView<1.5?h/2.4:uView<2.5?sp/3.:uView<3.5?f.r:w.r;float m=uView<3.5?wm:1.;o=vec4(mix(pow(g,vec3(.45)),ramp(v),m*.86*(1.-land)),1);return;}
 col=haze(col,vP);o=vec4(tone(col),1);}`;
SH.bgV = `uniform vec3 uR,uU,uFw;out vec3 d;void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*4.-1.;d=uFw+uR*p.x+uU*p.y;gl_Position=vec4(p,.99999,1);}`;
SH.bg = `in vec3 d;out vec4 o;void main(){vec3 r=normalize(d);vec3 c=sky(vec3(r.x,max(r.y,0.),r.z),0.);float s=dot(r,uSun);c+=uSunC*6.*smoothstep(.99990,.99997,s)*smoothstep(-.005,.01,r.y);if(uView>.5)c=vec3(dot(c,vec3(.33)))*.3;o=vec4(tone(c),1);}`;
SH.rockV = `layout(location=0) in vec3 a;layout(location=1) in vec3 aN;uniform mat4 uVP;uniform vec4 uXf;uniform vec3 uSc;uniform float uTile;out vec3 vP,vN,vO;
void main(){float c=cos(uXf.w),s=sin(uXf.w);vec3 q=a*uSc;vP=vec3(c*q.x+s*q.z,q.y,-s*q.x+c*q.z)+uXf.xyz;vec3 n=aN/uSc;vN=normalize(vec3(c*n.x+s*n.z,n.y,-s*n.x+c*n.z));vO=a;vP.x+=uTile*W;gl_Position=uVP*vec4(vP,1);}`;
SH.rockTop = `in vec3 vP,vN,vO;out vec4 o;void main(){o=vec4(vP.y,0,0,1);}`;
SH.rock = `in vec3 vP,vN,vO;out vec4 o;uniform sampler2D uTexA,uTexR,uWt,uD,uBr,uRw;
void main(){vec3 n0=normalize(vN);vec3 n=normalize(vN),V=normalize(uEye-vP);vec3 w=abs(n);w/=w.x+w.y+w.z;
#define TP(s,k) (texture(s,vP.zy*k)*w.x+texture(s,vP.xz*k)*w.y+texture(s,vP.xy*k)*w.z)
 vec4 a=TP(uTexA,.33),b=TP(uTexA,1.1);float g=TP(uTexR,.9).a;vec3 q=vP*2.2;n=normalize(n+(vec3(a.b,b.b,a.g)-.5)*.75);
 vec3 c=mix(vec3(.20,.185,.17),vec3(.36,.33,.29),a.b)*(.70+.5*b.b)*(.85+.3*g);c*=1.-.35*smoothstep(.75,.95,a.r);
 vec4 d=texture(uD,suv(vP.xz));float lvl=vP.y-uTide;float splash=.42+.35*a.b;float wt=smoothstep(splash+.12,splash-.12,lvl);vec4 rw=texture(uRw,suv(vP.xz+n0.xz*.18));float over=vP.y-rw.r+(a.b-.5)*.30;wt=max(wt,smoothstep(.07,-.07,over)*T_splash);float alg=smoothstep(.36,.0,lvl)*smoothstep(-.6,-.1,lvl)*smoothstep(.35,.65,a.b+n.y*.15);
 c=mix(c,vec3(.10,.13,.045),alg*.7);float barn=smoothstep(.5,.9,b.g)*smoothstep(.62,.25,abs(lvl-.32))*smoothstep(.45,.6,a.b);c=mix(c,vec3(.52,.50,.45),barn*.55);c=mix(c,pow(c,vec3(1.25))*.62,wt);
 float sd=mix(1.,texture(uBr,suv(vP.xz+uSun.xz*.5)).b,.0);vec3 col=c*(uSunC*max(dot(n,uSun),0.)*.95+uAmb*(.55+.45*n.y));
 float fr=.03+.97*pow(1.-max(dot(n,V),0.),5.);vec3 nw=normalize(mix(n,n0,.45*wt));vec3 R=reflect(-V,nw);col+=wt*(sky(vec3(R.x,abs(R.y),R.z),4.)*fr*.55+uSunC*pow(max(dot(n,normalize(V+uSun)),0.),60.)*.55);
 float foamline=smoothstep(.09,.0,vP.y-d.r)*smoothstep(-.1,.0,vP.y-d.r)*smoothstep(.02,.1,d.g);col=mix(col,vec3(.9,.94,.94)*(uSunC*.5+uAmb*.8),foamline*T_foam*smoothstep(.35,.65,a.b*.8+b.b*.3)*.85);
 if(T_splash>.01&&rw.g>.02){vec2 sw=w.xz/max(w.x+w.z,.01);float dn=vP.y*.30+uT*.42;float st=texture(uTexA,vec2(vP.z*1.15,dn)).r*sw.x+texture(uTexA,vec2(vP.x*1.15,dn+.37)).r*sw.y;float tp=texture(uTexA,vP.xz*.55-n0.xz*uT*.12).r;st=mix(st,tp,smoothstep(.55,.9,n0.y))+.12*b.g;float am=rw.g*smoothstep(.12,-.30,over)*T_splash;float cv=smoothstep(.90-am,1.20-am,st);col=mix(col,vec3(.90,.94,.95)*(uSunC*(.18+.5*max(dot(n0,uSun),0.))+uAmb*.85)*(.68+.42*b.b+.12*st),cv*.82);}
 if(uView>.5){o=vec4(vec3(.22)+.1*n.y,1);return;}o=vec4(tone(haze(col,vP)),1);}`;
SH.woodV = `layout(location=0) in vec3 a;layout(location=1) in vec3 aN;uniform mat4 uVP;uniform sampler2D uG,uD;uniform float uTile,uKind;out vec3 vP,vN;out float vI;
void main(){int id=gl_InstanceID*4+int(uKind);vec4 g=texelFetch(uG,ivec2(id%96,id/96),0);vec4 d=texture(uD,suv(g.xy));float r=h11(float(id)*.71);float s=mix(.45,1.25,r*r)*(uKind<.5?.8:uKind<2.5?.75:.9);if(id>100)s=0.;
 vec3 q=a*s,n=aN;float c=cos(g.z),k=sin(g.z);q=vec3(c*q.x+k*q.z,q.y,-k*q.x+c*q.z);n=vec3(c*n.x+k*n.z,n.y,-k*n.x+c*n.z);vP=vec3(g.x+uTile*W,d.r+.008,g.y)+q*T_drift;vN=n;vI=r;gl_Position=uVP*vec4(vP,1);if(T_drift<.02||g.w<.5)gl_Position=vec4(2,2,2,0);}`;
SH.wood = `in vec3 vP,vN;in float vI;out vec4 o;uniform float uKind;uniform sampler2D uTexA;void main(){vec3 n=normalize(vN),V=normalize(uEye-vP);if(dot(n,V)<0.)n=-n;vec3 c=uKind<.5?mix(vec3(.30,.20,.13),vec3(.46,.38,.30),vI):uKind<1.5?mix(vec3(.86,.72,.62),vec3(.90,.86,.80),vI):uKind<2.5?mix(vec3(.18,.17,.06),vec3(.26,.20,.07),vI):mix(vec3(.62,.36,.27),vec3(.80,.62,.50),vI);
 c*=.8+.35*texture(uTexA,vP.xz*2.7+vP.y).b;vec3 col=c*(uSunC*max(dot(n,uSun),0.)+uAmb*(.6+.4*n.y));col+=uSunC*pow(max(dot(n,normalize(V+uSun)),0.),40.)*.25;if(uView>.5)col=vec3(.2);o=vec4(tone(haze(col,vP)),1);}`;
SH.fleckV = `uniform mat4 uVP;uniform sampler2D uG,uD;uniform float uTile,uPx;out float vA;out vec3 vP;out float vR;
void main(){int id=gl_VertexID+160;vec4 g=texelFetch(uG,ivec2(id%96,id/96),0);vec4 d=texture(uD,suv(g.xy));vP=vec3(g.x+uTile*W,d.r+.012,g.y);gl_Position=uVP*vec4(vP,1);float s=mix(.012,.042,g.z*g.z)*smoothstep(0.,.35,g.w);gl_PointSize=min(s*uPx/gl_Position.w,30.);vA=T_fleck*smoothstep(0.,.25,g.w)*smoothstep(.0,.004,d.g+g.w*.01)*min(1.,gl_PointSize);vR=g.z;if(g.w<=0.||vA<.01||gl_Position.w>40.)gl_Position=vec4(2,2,2,0);}`;
SH.fleck = `in float vA,vR;in vec3 vP;out vec4 o;void main(){vec2 q=gl_PointCoord*2.-1.;q.y*=1.5;float r=length(q)+.25*sin(atan(q.y,q.x)*3.+vR*40.);if(r>1.)discard;vec3 c=vec3(.93,.95,.95)*(uSunC*max(uSun.y,.2)*.68*(1.-q.y*.25)+uAmb*.85);if(uView>.5)c=vec3(.5);float a=vA*smoothstep(1.,.6,r)*.9;o=vec4(tone(c)*a,a);}`;
SH.sprV = `uniform mat4 uVP;uniform sampler2D uP,uV;uniform float uTile,uPx;out float vA,vM;out vec3 vP;
void main(){ivec2 c=ivec2(gl_VertexID%96,gl_VertexID/96);vec4 p=texelFetch(uP,c,0),v=texelFetch(uV,c,0);vP=p.xyz+vec3(uTile*W,0,0);gl_Position=uVP*vec4(vP,1);vM=step(1.5,v.w);float r=fract(v.w);float s=mix(mix(.016,.06,r*r*r),mix(.45,1.5,1.-p.w),vM);float px=s*uPx/gl_Position.w;gl_PointSize=clamp(px,1.,190.);float l=p.w;vA=mix(min(px,1.)*smoothstep(0.,.2,l)*.95,.05*smoothstep(0.,.5,l)*smoothstep(1.,.8,l),vM);if(l<=0.||gl_Position.w<.4)gl_Position=vec4(2,2,2,0);}`;
SH.spray = `in float vA,vM;in vec3 vP;out vec4 o;void main(){vec2 q=gl_PointCoord*2.-1.;float r=dot(q,q);if(r>1.)discard;vec3 V=normalize(vP-uEye);float fw=pow(max(dot(V,uSun),0.),6.);vec3 c=vec3(.95,.97,.98)*(uSunC*(.42+fw*.7)+uAmb*.85);if(uView>.5)c=vec3(.4);float a=vA*mix(smoothstep(1.,.3,r),exp(-r*3.2)*(1.-r),vM);o=vec4(tone(c)*a,a);}`;
SH.jetV = `uniform mat4 uVP;uniform sampler2D uP,uV;uniform float uTile,uPx,uAs,uTan;out vec2 vQ;out float vA,vK,vR,vL;out vec3 vP;
void main(){ivec2 c=ivec2(gl_InstanceID%128,gl_InstanceID/128);vec4 p=texelFetch(uP,c,0),v=texelFetch(uV,c,0);vP=p.xyz+vec3(uTile*W,0,0);vec4 a=uVP*vec4(vP,1);vQ=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;vK=floor(v.w);vR=fract(v.w);vL=p.w;vA=0.;
 if(p.w<=0.||a.w<.35){gl_Position=vec4(2,2,2,0);return;}
 vec4 b=uVP*vec4(vP+v.xyz*.02,1);vec2 as=vec2(uAs,1),d=(b.xy/b.w-a.xy/a.w)*as;float l=length(d);d=l>1e-5?d/l:vec2(0,1);
 float w=vK<.5?mix(.007,.024,vR*vR):vK<1.5?mix(.022,.085,vR*vR)*mix(2.1,.8,p.w):mix(.30,.75,vR)*mix(1.8,.7,p.w);float px=w*uPx/a.w;float thin=min(px/1.1,1.);w=max(w,1.1*a.w/uPx);
 float len=w+(vK<.5?length(v.xyz)*.013:vK<1.5?length(v.xyz)*.030:0.);if(vK>1.5)d=vec2(0,1);vec2 k=vec2(-d.y,d.x);len=mix(w,len,clamp(l*a.w*uTan/max(length(v.xyz)*.02,1e-3),0.,1.));a.xy+=(k*vQ.x*w+d*vQ.y*len)/uTan/as;gl_Position=a;vA=(vK<.5?.9*thin*smoothstep(0.,.15,p.w):vK<1.5?smoothstep(0.,.3,p.w)*smoothstep(1.,.93,p.w):.075*smoothstep(0.,.5,p.w)*smoothstep(1.,.85,p.w));}`;
SH.jetF = `in vec2 vQ;in float vA,vK,vR,vL;in vec3 vP;out vec4 o;uniform sampler2D uTexA;void main(){float r=dot(vQ,vQ);if(r>1.)discard;float a=vA,sh=1.;
 if(vK<.5)a*=smoothstep(1.,.35,r);else if(vK<1.5){vec4 t=texture(uTexA,vQ*vec2(.10,.05)+vec2(vR*7.3,vR*3.7)),u=texture(uTexA,vQ*vec2(.30,.13)+vec2(vR*2.1,vR*9.1));float body=(1.-r)*.80+t.r*.75+u.g*.55-.42;float th=mix(1.0,.30,smoothstep(0.,1.,vL));a*=smoothstep(th,th+.45,body)*.62;sh=.55+.55*t.b+.30*u.g+.12*vQ.x;}
 else a*=exp(-r*3.)*(1.-r);
 vec3 V=normalize(vP-uEye);float fw=pow(max(dot(V,uSun),0.),5.);vec3 c=vec3(.94,.97,.98)*(uSunC*(.40+fw*.65)*sh+uAmb*.85);if(uView>.5)c=vec3(.4);o=vec4(tone(c)*a,a);}`;
SH.wpV = `layout(location=0) in vec4 a;layout(location=1) in vec4 b;out vec4 v;uniform float uShift;void main(){v=b;vec2 q=suv(a.xy+vec2(uShift,0))*2.-1.;gl_Position=vec4(q,0,1);gl_PointSize=2.2*a.z/uDx;}`;
SH.wp = `in vec4 v;out vec4 o;void main(){vec2 q=gl_PointCoord*2.-1.;float r=length(q);if(r>1.)discard;vec2 d=vec2(sin(v.z),cos(v.z));float a=dot(q,d);float s=a>0.?1.6:.85;vec2 w=vec2(a*s,dot(q,vec2(-d.y,d.x)));float k=min(1.,length(w));float b=(.5+.5*cos(PI*k))*(1.-smoothstep(.8,1.,r));o=vec4(b*v.x,v.y*b*smoothstep(-.1,.35,a),d*v.w*b*v.x);}`;
