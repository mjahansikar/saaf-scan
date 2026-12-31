'use strict';
// Scan engine: finds the paper, flattens it, removes shadows, cleans it. Runs only on this device.
const lum=(r,g,b)=>.299*r+.587*g+.114*b;
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);

/* ---------- 1. find the four corners ---------- */
function gradients(d,w,h){
  const n=w*h,ch=[0,1,2].map(c=>{const a=new Float32Array(n);for(let i=0;i<n;i++)a[i]=d[i*4+c];return blur(blur(a,w,h),w,h)});
  const mag=new Float32Array(n),ang=new Float32Array(n);
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x;let bm=0,bx=0,by=0;
    for(const a of ch){
      const gx=a[i-w+1]+2*a[i+1]+a[i+w+1]-a[i-w-1]-2*a[i-1]-a[i+w-1],gy=a[i+w-1]+2*a[i+w]+a[i+w+1]-a[i-w-1]-2*a[i-w]-a[i-w+1],m=gx*gx+gy*gy;
      if(m>bm){bm=m;bx=gx;by=gy}
    }
    mag[i]=Math.sqrt(bm)/4;ang[i]=Math.atan2(by,bx);
  }
  return{mag,ang,ch};
}
function blur(a,w,h){
  const t=new Float32Array(a.length),o=new Float32Array(a.length);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;t[i]=(a[x?i-1:i]+2*a[i]+a[x<w-1?i+1:i])/4}
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;o[i]=(t[y?i-w:i]+2*t[i]+t[y<h-1?i+w:i])/4}
  return o;
}
function detect(img){
  const{data:d,width:w,height:h}=img,{mag,ang,ch}=gradients(d,w,h),n=w*h;
  const hist=new Uint32Array(256);for(let i=0;i<n;i++)hist[Math.min(255,mag[i]|0)]++;
  let acc=0,thr=255;while(thr>0&&acc<n*.12)acc+=hist[thr--];
  thr=Math.max(4,Math.min(thr,22));
  const NT=180,off=Math.ceil(Math.hypot(w,h)),R=2,NR=Math.ceil(2*off/R)+1,H=new Float32Array(NT*NR);
  const cs=[],sn=[];for(let t=0;t<NT;t++){cs[t]=Math.cos(t*Math.PI/NT);sn[t]=Math.sin(t*Math.PI/NT)}
  for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){
    const i=y*w+x,m=mag[i];if(m<thr)continue;
    const dx=Math.abs(Math.cos(ang[i]))>.38?Math.sign(Math.cos(ang[i])):0,dy=Math.abs(Math.sin(ang[i]))>.38?Math.sign(Math.sin(ang[i])):0;
    if(mag[i+dx+dy*w]>m||mag[i-dx-dy*w]>m)continue;
    const v=.4+Math.min(m,40)/40,a=Math.round(ang[i]*NT/Math.PI)+2*NT;
    for(let k=-2;k<=2;k++){const t=(a+k)%NT;H[t*NR+Math.round((x*cs[t]+y*sn[t]+off)/R)]+=v}
  }
  const cand=[];
  for(let t=0;t<NT;t++)for(let r=1;r<NR-1;r++){const v=H[t*NR+r]+.5*(H[t*NR+r-1]+H[t*NR+r+1]);if(v>Math.min(w,h)*.1)cand.push([v,t,r])}
  cand.sort((a,b)=>b[0]-a[0]);
  const V=[],Z=[];
  for(const[v,t,r]of cand){
    const vert=t<45||t>135,L=vert?V:Z;if(L.length>=30)continue;
    const c=cs[t],s=sn[t],rho=r*R-off;
    // position where the line crosses the middle, and its slope: near duplicates are skipped
    const p=vert?(rho-s*h/2)/c:(rho-c*w/2)/s,th=vert&&t>135?t-180:t;
    if(L.some(l=>Math.abs(l.th-th)<7&&Math.abs(l.p-p)<w*.018))continue;
    L.push({c,s,rho,p,th});
  }
  const e=1.5;
  V.push({c:1,s:0,rho:e,p:e,th:0,b:1},{c:1,s:0,rho:w-e,p:w-e,th:0,b:1});
  Z.push({c:0,s:1,rho:e,p:e,th:90,b:1},{c:0,s:1,rho:h-e,p:h-e,th:90,b:1});
  V.sort((a,b)=>a.p-b.p);Z.sort((a,b)=>a.p-b.p);
  const X=(a,b)=>{const q=a.c*b.s-b.c*a.s;return{x:(a.rho*b.s-b.rho*a.s)/q,y:(a.c*b.rho-b.c*a.rho)/q}};
  const side=(a,b,cx,cy,border)=>{
    let nx=-(b.y-a.y),ny=b.x-a.x;const l=Math.hypot(nx,ny)||1;nx/=l;ny/=l;
    if((cx-a.x)*nx+(cy-a.y)*ny<0){nx=-nx;ny=-ny}
    if(border)return .24;
    let s=0,p=0,g=0,k=0,was=0,flip=0;const N=36;
    for(let j=1;j<N;j++){
      const f=j/N,x=a.x+(b.x-a.x)*f,y=a.y+(b.y-a.y)*f;k++;
      if(x<3||y<3||x>w-4||y>h-4)continue;
      let hit=0;for(let o=-2;o<=2&&!hit;o++){const i=Math.round(y+ny*o)*w+Math.round(x+nx*o);if(mag[i]>=thr*.7&&Math.abs(Math.cos(ang[i])*nx+Math.sin(ang[i])*ny)>.88)hit=1}
      if(!hit)continue;s++;
      const at=o=>Math.max(0,Math.min(h-1,Math.round(y+ny*o)))*w+Math.max(0,Math.min(w-1,Math.round(x+nx*o))),i1=at(5),i0=at(-5);
      let df=0;for(const c of ch){const v=c[i1]-c[i0];if(Math.abs(v)>Math.abs(df))df=v}const z=df>5?1:df<-5?-1:0;if(z>0)p++;else if(z<0)g++;if(z){if(was&&z!==was)flip++;was=z}
    }
    // a coloured header may be darker than the table: one change of side is fine, many mean rows of text
    return s/k*.5+Math.max(0,p+g*.92-Math.max(0,flip-1)*2)/k*.5;
  };
  const keep=(A,vert)=>{
    for(const l of A){
      if(l.b){l.g=1e9;continue}
      let p=0,g=0;const M=vert?h:w;
      for(let t=6;t<M-6;t+=6){const x=vert?(l.rho-l.s*t)/l.c:t,y=vert?t:(l.rho-l.c*t)/l.s;if(x<7||y<7||x>w-8||y>h-8)continue;
        let hit=0;for(let o=-2;o<=2&&!hit;o++){const i=Math.round(y+l.s*o)*w+Math.round(x+l.c*o);if(mag[i]>=thr*.7&&Math.abs(Math.cos(ang[i])*l.c+Math.sin(ang[i])*l.s)>.88)hit=1}
        if(!hit)continue;const v=o=>Math.round(y+l.s*o)*w+Math.round(x+l.c*o),i1=v(5),i0=v(-5);let df=0;for(const c of ch){const z=c[i1]-c[i0];if(Math.abs(z)>Math.abs(df))df=z}if(df>5)p++;else if(df<-5)g++}
      l.g=Math.abs(p-g);
    }
    return A.sort((a,b)=>b.g-a.g).slice(0,15).sort((a,b)=>a.p-b.p);
  };
  const v2=keep(V,true),z2=keep(Z,false);V.splice(0,V.length,...v2);Z.splice(0,Z.length,...z2);
  let best=null;
  for(let i=0;i<V.length;i++)for(let j=i+1;j<V.length;j++){
    if(V[j].p-V[i].p<w*.18||Math.abs(V[i].th-V[j].th)>38)continue;
    for(let k=0;k<Z.length;k++)for(let m=k+1;m<Z.length;m++){
      if(Z[m].p-Z[k].p<h*.12||Math.abs(Z[k].th-Z[m].th)>38)continue;
      const q=[X(V[i],Z[k]),X(V[j],Z[k]),X(V[j],Z[m]),X(V[i],Z[m])];
      if(q.some(p=>!(p.x>-w*.03&&p.y>-h*.03&&p.x<w*1.03&&p.y<h*1.03)))continue;
      let A=0,ok=true;for(let a=0;a<4;a++){const p=q[a],r=q[(a+1)%4],z=q[(a+2)%4];A+=p.x*r.y-r.x*p.y;const u=dist(p,r)*dist(r,z);if(u<1||Math.abs(((r.x-p.x)*(z.x-r.x)+(r.y-p.y)*(z.y-r.y))/u)>.64)ok=false}
      A/=2*n;if(!ok||A<.1)continue;
      const cx=(q[0].x+q[2].x)/2,cy=(q[0].y+q[2].y)/2;
      const sc=[side(q[0],q[1],cx,cy,Z[k].b),side(q[1],q[2],cx,cy,V[j].b),side(q[3],q[2],cx,cy,Z[m].b),side(q[0],q[3],cx,cy,V[i].b)];
      const mn=Math.min(...sc),avg=(sc[0]+sc[1]+sc[2]+sc[3])/4,score=(avg*.7+mn*.3)*Math.pow(A,.3);
      if(!best||score>best.score)best={score,avg,mn,q,nb:(Z[k].b|0)+(Z[m].b|0)+(V[i].b|0)+(V[j].b|0)};
    }
  }
  if(!best||best.avg<.42||best.nb>2)return{found:false,q:[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}],score:best?best.avg:0};
  return{found:true,score:best.avg,q:best.q.map(p=>({x:p.x/w,y:p.y/h}))};
}
// slide each side onto the true paper edge using a sharper copy of the photo
function refine(img,q){
  const{data:d,width:w,height:h}=img,P=q.map(p=>({x:p.x*w,y:p.y*h})),g=(x,y)=>{x=Math.max(0,Math.min(w-1,Math.round(x)));y=Math.max(0,Math.min(h-1,Math.round(y)));const i=(y*w+x)*4;return[d[i],d[i+1],d[i+2]]};
  const cx=(P[0].x+P[2].x)/2,cy=(P[0].y+P[2].y)/2,S=Math.round(Math.max(w,h)*.008),lines=[];
  for(let a=0;a<4;a++){
    const p=P[a],r=P[(a+1)%4];let nx=-(r.y-p.y),ny=r.x-p.x;const l=Math.hypot(nx,ny);nx/=l;ny/=l;if((cx-p.x)*nx+(cy-p.y)*ny<0){nx=-nx;ny=-ny}
    let pts=[];
    for(let j=3;j<=77;j++){
      const f=j/80,x=p.x+(r.x-p.x)*f,y=p.y+(r.y-p.y)*f;if(x<S||y<S||x>w-S||y>h-S)continue;
      let bm=0,bo=0;
      for(let o=-S;o<=S;o++){let m=0;const A=g(x+nx*(o+1),y+ny*(o+1)),A2=g(x+nx*(o+2),y+ny*(o+2)),B=g(x+nx*(o-1),y+ny*(o-1)),B2=g(x+nx*(o-2),y+ny*(o-2));let s=0;for(let c=0;c<3;c++){const v=A[c]+A2[c]-B[c]-B2[c];s+=v;m=Math.max(m,Math.abs(v))}if(s<0)m*=.5;m*=1-.3*Math.abs(o)/S;if(m>bm){bm=m;bo=o}}
      if(bm>14)pts.push([f*l,bo]);
    }
    let k=0,b=0;
    if(pts.length>18){for(let it=0;it<5;it++){
      let sx=0,sy=0,xx=0,xy=0,n=pts.length;for(const[u,v]of pts){sx+=u;sy+=v;xx+=u*u;xy+=u*v}
      const D=n*xx-sx*sx;if(!D)break;k=(n*xy-sx*sy)/D;b=(sy-k*sx)/n;
      const rs=pts.map(([u,v])=>Math.abs(v-k*u-b)).sort((a,b)=>a-b),lim=Math.max(1.2,rs[n>>1]*2);const np=pts.filter(([u,v])=>Math.abs(v-k*u-b)<=lim);if(np.length<14||np.length===n)break;pts=np}
    }
    lines.push([{x:p.x+nx*b,y:p.y+ny*b},{x:r.x+nx*(k*l+b),y:r.y+ny*(k*l+b)}]);
  }
  const X=([a,b],[c,e])=>{const x1=b.x-a.x,y1=b.y-a.y,x2=e.x-c.x,y2=e.y-c.y,D=x1*y2-y1*x2,t=((c.x-a.x)*y2-(c.y-a.y)*x2)/D;return{x:a.x+x1*t,y:a.y+y1*t}};
  const o=[0,1,2,3].map(i=>X(lines[(i+3)%4],lines[i]));
  if(o.some((p,i)=>!(dist(p,P[i])<S*4)))return q;
  return o.map(p=>({x:Math.max(0,Math.min(1,p.x/w)),y:Math.max(0,Math.min(1,p.y/h))}));
}

/* ---------- 2. true shape of the paper, then flatten ---------- */
function shape(P,w,h){ // width / height of the real sheet, corrected for camera tilt
  const m=P.map(p=>[p.x-w/2,p.y-h/2,1]),[m1,m2,m4,m3]=m;
  const plain=(dist(P[0],P[1])+dist(P[3],P[2]))/(dist(P[0],P[3])+dist(P[1],P[2]));
  const c=cross(m1,m4),k2=dot(c,m3)/dot(cross(m2,m4),m3),k3=dot(c,m2)/dot(cross(m3,m4),m2);
  const n2=m2.map((v,i)=>k2*v-m1[i]),n3=m3.map((v,i)=>k3*v-m1[i]),M=Math.max(w,h);
  let f=Math.sqrt(-(n2[0]*n3[0]+n2[1]*n3[1])/(n2[2]*n3[2]));
  if(!(f>M*.55&&f<M*1.7&&Math.abs(n2[2])>.04&&Math.abs(n3[2])>.04))f=M*.78;
  const r=Math.hypot(n2[0]/f,n2[1]/f,n2[2])/Math.hypot(n3[0]/f,n3[1]/f,n3[2]);
  return r>0&&r/plain<1.8&&plain/r<1.8?r:plain;
}
const SHAPES=[Math.SQRT1_2,Math.SQRT2,8.5/11,11/8.5];
function outSize(P,w,h,id,cap){
  let r=shape(P,w,h);
  if(id)r=r>1?1.586:1/1.586;
  else{let b=null;for(const s of SHAPES){const e=Math.abs(Math.log(r/s));if(e<.062&&(!b||e<b.e))b={e,s}}if(b)r=b.s}
  const W0=Math.max(dist(P[0],P[1]),dist(P[3],P[2])),H0=Math.max(dist(P[0],P[3]),dist(P[1],P[2]));
  let W=Math.max(W0,H0*r),H=W/r;const long=Math.max(W,H),k=Math.min(cap,long*1.25)/long;
  return{W:Math.max(8,Math.round(W*k)),H:Math.max(8,Math.round(H*k))};
}
function warp(img,P,W,H){
  const{data:s,width:w,height:h}=img,[a,b,c,d]=P,dx1=b.x-c.x,dx2=d.x-c.x,dx3=a.x-b.x+c.x-d.x,dy1=b.y-c.y,dy2=d.y-c.y,dy3=a.y-b.y+c.y-d.y;
  const D=dx1*dy2-dx2*dy1,g=(dx3*dy2-dx2*dy3)/D,q=(dx1*dy3-dx3*dy1)/D;
  const A=b.x-a.x+g*b.x,B=d.x-a.x+q*d.x,C=a.x,E=b.y-a.y+g*b.y,F=d.y-a.y+q*d.y,G=a.y;
  const o=new Uint8ClampedArray(W*H*4);
  for(let y=0;y<H;y++){
    const v=(y+.5)/H;let j=y*W*4;
    for(let x=0;x<W;x++,j+=4){
      const u=(x+.5)/W,z=g*u+q*v+1;let X=(A*u+B*v+C)/z-.5,Y=(E*u+F*v+G)/z-.5;
      X=X<0?0:X>w-1.001?w-1.001:X;Y=Y<0?0:Y>h-1.001?h-1.001:Y;
      const x0=X|0,y0=Y|0,fx=X-x0,fy=Y-y0,i=(y0*w+x0)*4,k=i+w*4,p=(1-fx)*(1-fy),r=fx*(1-fy),t=(1-fx)*fy,l=fx*fy;
      o[j]=s[i]*p+s[i+4]*r+s[k]*t+s[k+4]*l;o[j+1]=s[i+1]*p+s[i+5]*r+s[k+1]*t+s[k+5]*l;o[j+2]=s[i+2]*p+s[i+6]*r+s[k+2]*t+s[k+6]*l;o[j+3]=255;
    }
  }
  return o;
}

/* ---------- 3. polish ---------- */
function paperMap(d,W,H){ // colour of the bare paper under the light and shadow at each place
  const b=Math.max(6,Math.round(Math.max(W,H)/88)),gw=Math.ceil(W/b),gh=Math.ceil(H/b),n=gw*gh;
  const m=[0,1,2].map(()=>new Float32Array(n)),l=new Float32Array(n),hist=new Uint16Array(256);
  for(let gy=0;gy<gh;gy++)for(let gx=0;gx<gw;gx++){
    hist.fill(0);const x0=gx*b,y0=gy*b,x1=Math.min(W,x0+b),y1=Math.min(H,y0+b);let c=0;
    for(let y=y0;y<y1;y+=2)for(let x=x0;x<x1;x+=2){const i=(y*W+x)*4;hist[lum(d[i],d[i+1],d[i+2])|0]++;c++}
    let t=255,a=0;while(t>0&&a+hist[t]<c*.25)a+=hist[t--];
    let r=0,g=0,bl=0,k=0;
    for(let y=y0;y<y1;y+=2)for(let x=x0;x<x1;x+=2){const i=(y*W+x)*4;if(lum(d[i],d[i+1],d[i+2])>=t){r+=d[i];g+=d[i+1];bl+=d[i+2];k++}}
    const i=gy*gw+gx;k=k||1;m[0][i]=r/k;m[1][i]=g/k;m[2][i]=bl/k;l[i]=lum(r/k,g/k,bl/k);
  }
  // paper tint = median colour of the brighter blocks
  const ord=[...l.keys()].sort((a,b)=>l[b]-l[a]).slice(0,Math.ceil(n*.5)),med=f=>{const a=ord.map(f).sort((x,y)=>x-y);return a[a.length>>1]};
  const tr=med(i=>m[0][i]/(l[i]+1)),tb=med(i=>m[2][i]/(l[i]+1)),top=l[ord[Math.floor(ord.length*.15)]];
  // smooth surface through the paper blocks, to tell a dark picture from a shadow
  let use=new Uint8Array(n);for(const i of ord)use[i]=1;
  const basis=i=>{const x=(i%gw)/gw-.5,y=((i/gw)|0)/gh-.5;return[1,x,y,x*x,x*y,y*y]};let co=null;const fit=new Float32Array(n);
  for(let it=0;it<4;it++){
    const M=Array.from({length:6},()=>new Float64Array(7));
    for(let i=0;i<n;i++)if(use[i]){const p=basis(i);for(let r=0;r<6;r++){for(let c=0;c<6;c++)M[r][c]+=p[r]*p[c];M[r][6]+=p[r]*l[i]}}
    for(let r=0;r<6;r++)M[r][r]+=1e-3;
    for(let c=0;c<6;c++){let p=c;for(let r=c+1;r<6;r++)if(Math.abs(M[r][c])>Math.abs(M[p][c]))p=r;[M[c],M[p]]=[M[p],M[c]];for(let r=0;r<6;r++)if(r!==c){const f=M[r][c]/M[c][c];for(let k=c;k<7;k++)M[r][k]-=f*M[c][k]}}
    co=M.map((r,i)=>r[6]/r[i]);
    for(let i=0;i<n;i++){const p=basis(i);let v=0;for(let k=0;k<6;k++)v+=co[k]*p[k];fit[i]=Math.max(top*.3,Math.min(top*1.1,v));use[i]=l[i]>fit[i]*.72&&l[i]<fit[i]*1.3?1:0}
  }
  const good=new Uint8Array(n);let bad=0;
  for(let i=0;i<n;i++){const L=l[i]+1,cd=Math.abs(m[0][i]/L-tr)+Math.abs(m[2][i]/L-tb);good[i]=l[i]>fit[i]*.42&&cd<.24?1:0;if(!good[i])bad++}
  // text-heavy blocks: lift a block that is darker than most of its neighbours
  const src=m.map(a=>a.slice()),R=1;
  for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){
    const i=y*gw+x;if(!good[i])continue;const nb=[];
    for(let v=-R;v<=R;v++)for(let u=-R;u<=R;u++){const X=x+u,Y=y+v;if(X>=0&&Y>=0&&X<gw&&Y<gh&&good[Y*gw+X])nb.push(Y*gw+X)}
    nb.sort((a,b)=>l[a]-l[b]);const k=nb[Math.floor(nb.length*.6)];if(l[k]>l[i])for(let c=0;c<3;c++)m[c][i]=src[c][k];
  }
  // fill the pictures and coloured panels with the paper light around them
  let left=bad,ok=good.slice();
  if(bad===n)for(let i=0;i<n;i++){ok[i]=1;for(let c=0;c<3;c++)m[c][i]=top}
  else while(left>0){const nx=ok.slice();let ch=0;for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){const i=y*gw+x;if(ok[i])continue;let k=0,s=[0,0,0];for(let v=-1;v<=1;v++)for(let u=-1;u<=1;u++){const X=x+u,Y=y+v,j=Y*gw+X;if(X>=0&&Y>=0&&X<gw&&Y<gh&&ok[j]){k++;for(let c=0;c<3;c++)s[c]+=m[c][j]}}if(k){for(let c=0;c<3;c++)m[c][i]=s[c]/k;nx[i]=1;ch++}}ok=nx;left-=ch;if(!ch)break}
  for(let i=0;i<n;i++)if(!good[i])for(let c=0;c<3;c++)m[c][i]=Math.max(m[c][i],1);
  return{m:m.map(a=>blur(a,gw,gh)),gw,gh,b,busy:bad/n};
}
function polish(d,W,H,mode,dark){ // mode: clean | photo | gray | bw ; dark: 0..100
  const n=W*H;
  if(mode==='photo'){ // colours stay as they are; only light balance and a little sharpness
    const hs=new Uint32Array(256);for(let i=0;i<n;i+=7)hs[lum(d[i*4],d[i*4+1],d[i*4+2])|0]++;
    const N=Math.ceil(n/7);let lo=0,hi=255,a=0;while(lo<90&&(a+=hs[lo])<N*.005)lo++;a=0;while(hi>150&&(a+=hs[hi])<N*.01)hi--;
    lo*=.8;const g=1+(dark-50)/120,T=new Float32Array(256);for(let i=0;i<256;i++)T[i]=255*Math.pow(Math.max(0,Math.min(1,(i-lo)/(hi+3-lo))),g);
    const L=new Float32Array(n);for(let i=0;i<n;i++)L[i]=lum(d[i*4],d[i*4+1],d[i*4+2]);const B=blur(L,W,H);
    for(let i=0;i<n;i++){const s=.5*(L[i]-B[i]);for(let c=0;c<3;c++)d[i*4+c]=T[d[i*4+c]]+s}
    return 0;
  }
  const{m,gw,gh,b,busy}=paperMap(d,W,H),N=new Float32Array(n);
  const row=[new Float32Array(gw),new Float32Array(gw),new Float32Array(gw)];
  for(let y=0;y<H;y++){
    const fy=Math.max(0,Math.min(gh-1,(y+.5)/b-.5)),y0=Math.min(gh-1,fy|0),y1=Math.min(gh-1,y0+1),t=fy-y0;
    for(let c=0;c<3;c++)for(let x=0;x<gw;x++)row[c][x]=m[c][y0*gw+x]*(1-t)+m[c][y1*gw+x]*t;
    for(let x=0;x<W;x++){
      const fx=Math.max(0,Math.min(gw-1,(x+.5)/b-.5)),x0=fx|0,x1=x0<gw-1?x0+1:x0,u=fx-x0,i=(y*W+x)*4;
      for(let c=0;c<3;c++)d[i+c]=Math.min(255,d[i+c]*236/(row[c][x0]*(1-u)+row[c][x1]*u+.5));
      N[y*W+x]=lum(d[i],d[i+1],d[i+2]);
    }
  }
  const B=blur(blur(N,W,H),W,H);
  const hs=new Uint32Array(256);for(let i=0;i<n;i+=5)hs[N[i]|0]++;let bp=0,a=0;const NN=n/5;while(bp<110&&(a+=hs[bp])<NN*.004)bp++;
  const S=1+(dark-50)/50*.62; // strength
  // white point: paper noise and show-through go to clean white, faint pencil stays
  const wp=mode==='bw'?0:(dark<50?214-(50-dark)*.5:214+(dark-50)*.14),bk=Math.min(bp*.9,wp-90),T=new Float32Array(1024);
  for(let i=0;i<1024;i++){
    const v=i/4;let o;
    if(mode==='bw'){const c=168+(dark-50)*.75,z=Math.max(0,Math.min(1,(v-c+20)/40));o=z*z*(3-2*z)}
    else{const z=Math.max(0,Math.min(1,(v-bk)/(wp-bk)));o=Math.pow(z,1.25*S);if(o>.9)o=.9+.1*Math.sin(Math.min(1,(o-.9)/.1)*Math.PI/2)}
    T[i]=o*255;
  }
  for(let i=0;i<n;i++){
    const L=N[i],s=Math.max(0,Math.min(1023,(L+(mode==='bw'?1:.9)*(L-B[i]))*4|0)),o=T[s],j=i*4;
    if(mode!=='clean'){d[j]=d[j+1]=d[j+2]=o;continue}
    const cr=d[j]-L,cg=d[j+1]-L,cb=d[j+2]-L,c=Math.max(Math.abs(cr),Math.abs(cg),Math.abs(cb));
    const k=c<9?0:c<20?(c-9)/11*1.12:1.12,t=c<26?0:Math.min(.8,(c-26)/40),z=o*(1-t)+Math.min(255,L*1.04)*t; // solid colours keep their own brightness
    d[j]=z+cr*k;d[j+1]=z+cg*k;d[j+2]=z+cb*k;
  }
  // thin white frame hides any sliver of table at the edge
  const e=Math.max(2,Math.round(Math.max(W,H)*.0022));
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){if(x>=e&&x<W-e&&y>=e&&y<H-e){x=W-e-1;continue}const j=(y*W+x)*4;d[j]=d[j+1]=d[j+2]=255}
  return busy;
}
function sharpness(d,W,H){ // edge steepness: how much of an edge's rise happens within 2 pixels
  const s=Math.max(1,Math.round(Math.max(W,H)/2400));let v=[];
  const at=(x,y)=>{const i=(y*W+x)*4;return lum(d[i],d[i+1],d[i+2])};
  for(let y=Math.round(H*.06);y<H*.94;y+=7)for(let x=Math.round(W*.06);x<W*.94-8*s;x+=3){const a=at(x,y),r=at(x+8*s,y);if(Math.abs(a-r)<35)continue;let m=0;for(let k=0;k<8;k+=1)m=Math.max(m,Math.abs(at(x+(k+1)*s,y)-at(x+k*s,y)));v.push(m/Math.abs(a-r))}
  if(v.length<150)return 1;v.sort((a,b)=>a-b);return v[v.length>>1];
}
function scale(bm,max){const k=Math.min(1,max/Math.max(bm.width,bm.height)),w=Math.round(bm.width*k),h=Math.round(bm.height*k),c=new OffscreenCanvas(w,h),x=c.getContext('2d',{willReadFrequently:true});x.imageSmoothingQuality='high';x.drawImage(bm,0,0,w,h);return x.getImageData(0,0,w,h)}
async function jpeg(src,w,h,W,H,q){const c=new OffscreenCanvas(w,h);c.getContext('2d').putImageData(new ImageData(src,w,h),0,0);if(W===w)return c.convertToBlob({type:'image/jpeg',quality:q});const t=new OffscreenCanvas(W,H),x=t.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(c,0,0,W,H);return t.convertToBlob({type:'image/jpeg',quality:q})}
let last=null;
async function decode(key,blob){if(last&&last.key===key)return last.bm;const bm=await createImageBitmap(blob);if(last)last.bm.close();last={key,bm};return bm}
async function find(bm){const r=detect(scale(bm,560));if(r.found)r.q=refine(scale(bm,1700),r.q);return r}
async function render(bm,o){
  const img=scale(bm,4000),w=img.width,h=img.height;let P=o.quad.map(p=>({x:p.x*w,y:p.y*h}));
  if(!o.full){const cx=P.reduce((s,p)=>s+p.x,0)/4,cy=P.reduce((s,p)=>s+p.y,0)/4;P=P.map(p=>({x:p.x+(cx-p.x)*.003,y:p.y+(cy-p.y)*.003}))}
  const r=((o.rot||0)%4+4)%4;P=[0,1,2,3].map(i=>P[(i-r+4)%4]);
  // shape is worked out in the photo's own frame, then turned
  const Q=[0,1,2,3].map(i=>P[(i+r)%4]);let{W,H}=outSize(Q,w,h,o.id,o.cap||3508);if(r%2)[W,H]=[H,W];
  const d=warp(img,P,W,H),sharp=sharpness(d,W,H);
  let mode=o.mode;if(mode==='auto')mode=o.id||paperMap(d,W,H).busy>.42?'photo':'clean';
  polish(d,W,H,mode,o.dark==null?50:o.dark);
  const k=Math.min(1,420/Math.max(W,H));
  return{W,H,mode,sharp,out:await jpeg(d,W,H,W,H,.92),thumb:await jpeg(d,W,H,Math.round(W*k),Math.round(H*k),.85)};
}
self.onmessage=async e=>{const m=e.data;try{const bm=await decode(m.key,m.blob);self.postMessage({id:m.id,r:m.op==='find'?await find(bm):await render(bm,m.o)})}catch(x){self.postMessage({id:m.id,err:String(x&&x.message||x)})}};
