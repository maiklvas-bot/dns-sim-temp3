# поведение людей: живёт отдельно, накладывается на страницу. python3 beh.py вход выход
import sys
s=open(sys.argv[1]).read()
def r(a,b,n=1):
    global s
    assert s.count(a)==n,(s.count(a),a[:90]);s=s.replace(a,b)
def cut(a,b,new):
    global s
    assert s.count(a)==1,(s.count(a),a[:80]);i=s.index(a);j=s.index(b,i);s=s[:i]+new+s[j:]
r("crew=k=>LV.st.filter(s=>s.at==k&&!s.off);","crew=k=>LV.st.filter(s=>s.at==k&&!s.off&&!s.hold&&(!s.job||s.job.k=='price'));")
r("plan:[],bub:null,sp:0,u:0};","plan:[],bub:null,sp:0,u:0,who:null};")
r("s.place(p,...s.DEPT[at].staff);p.face=[0,1];L.st.push({n,at,p,busy:null})}","s.place(p,...s.DEPT[at].staff);p.face=at=='out'?[-1,0]:[0,1];L.st.push({n,at,p,busy:null,cx:at=='cash'?0:null,sl:at=='out'?0:null})}")
r("const w=cust('out');w.who='w';","const w=cust('out');S3.kill(w.p);w.p=s.person(0,0,'Female_Adult_09');w.who='w';")
r("L.me.face=[0,1];\n","L.me.face=[0,1];L.mo={me:1,n:'Ты',p:L.me};\n")
r("s.place(w.p,...s.DEPT.out.spots[0]);w.p.face=[1,0];w.st='pick0';","s.place(w.p,6.5,OW[0]);w.p.face=[1,0];w.st='pick0';w.w=0;")
r("""+'<span class="bb"></span><span class="bb"></span>';""","""+'<span class="bb"></span>'.repeat(7);$('#tags').innerHTML+=L.st.map((q,n)=>`<button class="th" data-lv="w:${n}" hidden><span>Не знаю, чем заняться</span><b>Дать дело</b></button>`).join('');""")
r("""<div id="ltoast" class="lg" role="status"></div>""","""<div id="ltoast" class="lg" role="status"></div><div id="lsay" class="lg" role="status"></div>""")
# касса
cut("cs.forEach((s,n)=>{const X=[7.4,9.8]","/* продавцы */","""cs.forEach(s=>{if(s.cx==null){if(!s.p.path.length&&[0,1].some(n=>!L.st.some(q=>q.cx===n)))home(s);return}const X=CXS[s.cx];if(!s.p.path.length&&!s.pay){const c=Q.find(c=>c.qi<=1&&!c.p.path.length&&!c.by);if(c){c.by=s;s.pay=c;s.w=0;s.ps=-1;c.st='pay';S3.walk(c.p,X,2.05,[0,-1]);S3.lean(c.p,0,-.3);c.t=9}}else if(s.pay&&(s.pay.st!='pay')){s.pay=null;S3.hand(s.p);S3.hold(s.p,null)}if(s.pay&&!s.pay.p.path.length){s.w=(s.w||0)+dt;payA(s,s.pay,X);if(s.w>4.4){const c=s.pay;s.w=0;S3.hand(s.p);S3.hold(s.p,null);S3.lean(s.p,0,0);S3.hand(c.p);S3.lean(c.p,0,0);gone(c);c.by=null;s.pay=null}}});
outSim(dt);for(const s of L.st)if(!s.off&&!s.hold){if(s.at=='wh'&&!s.job)whSim(s,dt);if(s.job&&!s.busy)jobSim(s,dt);idleSim(s,dt)}
""")
# продавцы в отделах
cut("for(const s of [...L.st,{me:1,p:L.me,at:L.meAt}]){","/* беда отдела словами */","""for(const s of [...L.st,{me:1,p:L.me,at:L.meAt}]){const S=s.me?L:s,b=s.me?L.mb:s.busy;if(s.off||s.hold||s.at=='out'||(s.job&&s.job.k!='price'))continue;
if(b){if(!L.c.includes(b)||b.st=='bye'){s.me?L.mb=null:s.busy=null;s.p.talk=0;continue}if(!s.p.path.length){s.p.talk=1;b.h=(b.h||0)+dt;if(b.h>7){s.p.talk=0;if(s.me){L.mb=null}else s.busy=null;L.D[b.d].help++;L.nps=Math.min(5,L.nps+.01);if(Math.random()<.65){L.D[b.d].buy++;toCash(b)}else gone(b);b.h=0;if(!s.me)home(s)}}}
else if(SELL.includes(s.at)){const c=L.c.filter(c=>c.d==s.at&&c.st=='need'&&!c.p.path.length&&!L.st.some(q=>q.busy==c)&&L.mb!=c).sort((a,b)=>a.t-b.t)[0];if(c){if(s.me)L.mb=c;else{s.busy=c;stand(s);S3.hand(s.p);say(s,'Здравствуйте! Помогу выбрать',2.2,1)}c.st='help';S3.walk(s.p,c.p.x+.75,c.p.z+.25,[-1,-.2])}}}}
/* ===== люди за работой: кто куда идёт и зачем, выдача, касса, приёмка, дела, простой ===== */
const NA={Настя:'Насте',Олег:'Олегу',Света:'Свете',Артём:'Артёму',Дима:'Диме'},fem=s=>s.n=='Настя'||s.n=='Света',TO={tv:'к телевизорам',pc:'к ноутбукам',big:'к бытовой технике',ph:'к смартфонам',acc:'к аксессуарам',cash:'на кассу',out:'на выдачу',wh:'на приёмку'};
const JB={price:['Сверить ценники','в своём отделе, покупателей не бросит'],stock:['Выставить товар','привезёт коробки со склада'],cells:['Разложить заказы','со склада по ячейкам выдачи']};
/* облако: волнистый край рисуется под размер текста, текст всегда внутри. Растёт в ширину. mode: 0 реплика с хвостиком, 1 мысль с кружками, 2 облако в листе */
function puffP(w,h,seed,n0=2.5){let a=w/2+25,b=h/2+11;while(Math.pow(w/2/a,n0)+Math.pow(h/2/b,n0)>1){a+=5;b+=1}const pt=t=>{const c=Math.cos(t),s=Math.sin(t);return [Math.sign(c)*Math.pow(Math.abs(c),2/n0)*a,Math.sign(s)*Math.pow(Math.abs(s),2/n0)*b]},N=360,L=[0];let p=pt(0);for(let n=1;n<=N;n++){const q=pt(n/N*2*Math.PI);L.push(L[n-1]+Math.hypot(q[0]-p[0],q[1]-p[1]));p=q}
const k=Math.max(9,Math.round(L[N]/(34+Math.min(16,h/6)))),W=[];let r=seed||7;for(let n=0;n<k;n++){r=(r*73+41)%997;W.push(.78+.5*r/997)}const S=W.reduce((x,y)=>x+y,0);let u=0,n=0;const P=W.map(v=>{const g=u/S*L[N];u+=v;while(L[n+1]<g)n++;return pt((n+(g-L[n])/(L[n+1]-L[n]||1))/N*2*Math.PI)});
const C=P.map((p,i)=>Math.hypot(P[(i+1)%k][0]-p[0],P[(i+1)%k][1]-p[1])),m=Math.max(...C)*.36+3,X=a+m,Y=b+m,f=v=>v.toFixed(1);return {W:2*X,H:2*Y,d:'M'+f(P[0][0]+X)+' '+f(P[0][1]+Y)+P.map((_,i)=>{const e=P[(i+1)%k],r=C[i]*.525;return `A${f(r)} ${f(r)} 0 0 1 ${f(e[0]+X)} ${f(e[1]+Y)}`}).join('')+'Z',m}}
function puff(e,html,mode){e.style.width=e.style.height='';e.innerHTML=`<span class="tx">${html}</span>`;const t=e.firstChild,o=puffP(t.offsetWidth,t.offsetHeight,e.textContent.length+3),x=o.W/2,H=o.H,y=H-o.m-5,tl=mode==1?`<circle cx="${x-3}" cy="${H+7}" r="8.5"/><circle cx="${x+5}" cy="${H+25}" r="5"/>`:mode?'':`<path d="M${x-13} ${y}Q${x-7} ${H+3} ${x-3} ${H+17}Q${x+9} ${H+5} ${x+13} ${y}Z"/>`;e.style.width=o.W+'px';e.style.height=o.H+'px';e.insertAdjacentHTML('afterbegin',`<svg class="pf" width="${o.W}" height="${o.H}" aria-hidden="true">${tl}<path d="${o.d}"/></svg>`)}
/* облако в листе: ширина задана листом, поэтому край подгоняется под неё */
function puffS(){const e=$('#lsheet .cloud>div');if(!e||e.querySelector('.pf'))return;const w=e.offsetWidth,h=e.offsetHeight;let d=puffP(w-112,h-68,5,5);e.insertAdjacentHTML('afterbegin',`<svg class="pf" width="${w}" height="${h}" viewBox="0 0 ${d.W} ${d.H}" preserveAspectRatio="none" aria-hidden="true"><circle cx="-1" cy="${d.H/2+4}" r="6.5" vector-effect="non-scaling-stroke"/><path d="${d.d}" vector-effect="non-scaling-stroke"/></svg>`)}
function say(s,t,d=3.6,q=0){s.sy={t,e:LV.t+d,q}}
/* передвижение видно всегда: облачко над человеком и строка сверху */
function tell(s,t){say(s,t,4);const h=$('#lsay');h.innerHTML=`<b>${nmz(s.n)}:</b> ${nmz(t)}`;h.classList.remove('s');h.offsetWidth;h.classList.add('s')}
const stand=s=>{s.idl=0;if(s.idle||s.st){const b=s.idle;s.idle=s.st=0;S3.sit(s.p,false);if(b&&!s.busy&&!s.f&&!s.job&&s.at!='wh'&&!s.hold)s.at=='out'?s.sl=null:home(s)}};
const SEAT={tv:[-8.65,-6.9],pc:[-.4,-5.75],big:[6.9,-6.85],ph:[-6.45,1.2],cash:[8.95,-.45],out:[9.2,6.5]};
function free(s){const b=s.busy;if(b){if(b.st=='help'){b.st='need';b.t=20}s.busy=null}const c=s.pay;if(c){c.st='q';c.qi=-1;c.by=null;S3.hand(c.p);S3.hold(c.p,null);S3.lean(c.p,0,0);s.pay=null}s.job=s.f=s.wk=null;s.ph=s.pt=s.w=0;s.sl=s.cx=null;s.p.talk=0;stand(s);S3.hand(s.p);S3.hold(s.p,null);S3.lean(s.p,0,0)}
/* своё место: касса у свободного аппарата, выдача у своего окна, в отделе рядом с коллегой, а не в нём */
function home(s){const L=LV,k=s.at,D=S3.DEPT[k];if(k=='cash'){if(s.cx==null){const n=[0,1].find(n=>!L.st.some(q=>q!=s&&q.cx===n));s.cx=n??null}S3.walk(s.p,...(s.cx==null?[8.98,-.5]:[CXS[s.cx],0]),[0,1])}else if(k=='out')s.sl=null;else{const n=L.st.filter(q=>q!=s&&q.at==k&&!q.off&&L.st.indexOf(q)<L.st.indexOf(s)).length;S3.walk(s.p,D.staff[0]+n*.95,D.staff[1],[0,1])}}
const goT=(s,k)=>{const L=LV,o=crew(k).filter(q=>q!=s)[0];return k=='out'?L.c.some(c=>c.st=='pick0')?(o?`Иду помочь ${NA[o.n]} найти заказ`:'Иду искать потерянный заказ'):'Иду на выдачу, отдам заказы':k=='cash'?(o?'Иду второй кассой, разгружу очередь':'Иду на кассу'):k=='wh'?'Иду на приёмку':`Иду ${TO[k]}${need(k).length?', там ждут':''}`};
const backT=s=>`Возвращаюсь ${TO[s.at]}${s.at=='out'?LV.c.some(c=>c.st=='pick0')?', ищу заказ дальше':LV.c.some(c=>c.d=='out'&&c.st!='bye')?', там ждут':'':''}`;
/* выдача: покупатель подходит к тому окну, где стоит сотрудник, двое обслуживают по очереди */
function outSim(dt){const L=LV,C=L.c.filter(c=>c.d=='out'&&['go','pick','pick0'].includes(c.st));for(const c of C)c.o??=L.u++;C.sort((a,b)=>(b.st=='pick0')-(a.st=='pick0')||a.o-b.o);const lost=C.find(c=>c.st=='pick0');
if(L.meAt!='out'&&L.mo.sl!=null)free(L.mo);const W=L.st.filter(s=>s.at=='out'&&!s.off&&!s.hold&&!s.job);if(L.meAt=='out')W.push(L.mo);
const go=s=>S3.walk(s.p,...(s.sl<0?[9.5,6.2]:[8.35,OW[s.sl]]),[-1,0]);
for(const s of W)if(s.sl==null){const f=[0,1,2].filter(n=>!W.some(q=>q.sl===n)),v=f.find(n=>C.some(c=>c.w===n&&(c.st!='pick0'||s.n=='Артём')));s.sl=v??f[0]??-1;go(s)}
const on=w=>C.some(c=>c.w===w),Wa=W.filter(s=>!(s.f&&s.f.k>=20)),op=Wa.length?Wa.map(s=>s.sl).filter(n=>n>=0):[0];if(lost&&op.length<2&&W.length)op.push([0,1].find(n=>n!==lost.w));
let q=0;for(const c of C){if(c.w==null){const w=op.find(w=>!on(w));if(w!=null){c.w=w;c.qw=null;S3.walk(c.p,6.5,OW[w],[1,0]);if(c.st=='pick')c.st='go'}else{if(c.qw!==q){c.qw=q;S3.walk(c.p,5.3-Math.floor(q/3)*.8,7.3-q%3*.95,[1,0])}q++}}}
for(const s of [...W].sort((a,b)=>(a.ls||0)-(b.ls||0))){if(s.busy&&!C.includes(s.busy)){s.busy=null;s.ph=0;S3.hold(s.p,null);S3.hand(s.p);go(s)}
if(s.f){findA(s,dt,lost,W,go);continue}
if(!s.busy){const h=W.find(q=>q!=s);if(lost&&!lost.p.path.length&&(s.n!='Артём'||s.kn)&&!W.some(q=>q.f&&q.f.k<10)){if(s.p.path.length&&Math.abs(s.p.x-8.35)>1.6)continue;stand(s);s.f={k:0,t:0};say(s,h?`Я ${fem(s)?'пришла':s.me?'здесь, помогу':'пришёл помочь'}${fem(s)?' помочь':''} ${NA[h.n]||''} найти заказ`:'Сейчас найду ваш заказ',9);continue}
const c=C.filter(c=>c.st=='pick'&&c.w!=null&&!c.p.path.length&&!W.some(q=>q.busy==c)&&(c.w===s.sl||!W.some(q=>q!=s&&q.sl===c.w&&!q.busy&&!q.f))).sort((a,b)=>(b.w===s.sl)-(a.w===s.sl))[0];
if(c){s.busy=c;s.ph=0;s.pt=0;stand(s);if(c.w!==s.sl){const o=W.find(q=>q!=s&&q.sl===c.w);if(o){o.sl=s.sl;if(!o.f&&!o.busy)go(o)}s.sl=c.w;go(s)}}
else if(h&&!s.me&&!s.p.path.length&&W.some(q=>q!=s&&(q.busy||q.f&&q.f.k<10))&&!W.some(q=>q.f&&q.f.k>=20)&&(s.rn=(s.rn||0)+dt)>1){s.rn=0;stand(s);s.f={k:20,t:0};tell(s,'Сбегаю на склад за следующим заказом');S3.walk(s.p,14.7,3.7,[1,0])}
else if(lost&&s.n=='Артём'){if(lost.w!==s.sl&&!W.some(q=>q!=s&&q.sl===lost.w)){s.sl=lost.w;go(s)}else if(!s.p.path.length&&(s.lt=(s.lt||0)+dt)>6&&!W.some(q=>q.f)){s.lt=0;s.f={k:10,t:0};say(s,'Не вижу ваш заказ. Проверю ещё раз',3);S3.walk(s.p,11.5,5.2+Math.random()*2.4,[1,0])}}}
if(s.busy)serveA(s,dt,go)}}
function serveA(s,dt,go){if(s.p.path.length)return;const c=s.busy,z=s.sz;s.pt+=dt;
if(!s.ph){if(!s.gr){s.gr=1;s.p.face=[-1,0];s.p.talk=1;say(s,'Здравствуйте! Сейчас принесу ваш заказ',1.8)}if(s.pt>1.6){s.gr=0;s.p.talk=0;s.sz=5+Math.random()*2.7;s.ph=1;s.pt=0;S3.walk(s.p,11.5,s.sz,[1,0])}}
else if(s.ph==1){S3.hand(s.p,'R',[12.1,1.35,z]);if(s.pt>.8){S3.hand(s.p);S3.hold(s.p,'box');s.ph=2;s.pt=0;go(s)}}
else{if(!s.gr){s.gr=1;s.p.talk=1;say(s,'Вот ваш заказ, проверьте',2)}if(s.pt>1.4){s.gr=0;s.p.talk=0;S3.hold(s.p,null);S3.hold(c.p,'box');gone(c);s.busy=null;s.ph=0;s.ls=LV.t}}}
/* поиск потерянного заказа: помощник проверяет соседние ячейки и находит. Один Артём не находит */
function findA(s,dt,lost,W,go){const f=s.f;if(f.k>=20){if(s.p.path.length)return;f.t+=dt;if(f.k==20){S3.hand(s.p,'R',[s.p.x+.55,1,s.p.z]);if(f.t>.9){f.k=21;f.t=0;S3.hand(s.p);S3.hold(s.p,'box');say(s,'Несу заказ на выдачу',4);S3.walk(s.p,11.5,5.6+Math.random()*2,[1,0])}}else if(f.t>.9){S3.hold(s.p,null);say(s,'Заказ в ячейке, можно выдавать',2.6);s.f=null;go(s)}return}if(f.k>=10){if(s.p.path.length)return;f.t+=dt;S3.hand(s.p,'R',[12.1,1.6,s.p.z]);if(f.t>1.3){S3.hand(s.p);s.f=null;go(s)}return}
if(!lost){s.f=null;S3.hand(s.p);S3.hold(s.p,null);go(s);return}if(s.p.path.length)return;f.t+=dt;const nx=k=>{f.k=k;f.t=0};
if(f.k==0&&f.t>1.6){nx(1);S3.walk(s.p,11.5,5.2,[1,0]);say(s,'Проверю соседние ячейки',3)}else if(f.k==1){S3.hand(s.p,'R',[12.1,1.65,5]);if(f.t>1.2){nx(2);S3.hand(s.p);S3.walk(s.p,11.5,7.4,[1,0])}}
else if(f.k==2){S3.hand(s.p,'R',[12.1,1.2,7.5]);if(f.t>1.2){nx(3);S3.hand(s.p);S3.hold(s.p,'box');say(s,`${fem(s)?'Нашла':'Нашёл'}! Лежал не в той ячейке`,3.4);const o=W.find(q=>q!=s&&q.sl===lost.w);if(o){o.sl=s.sl;go(o)}s.sl=lost.w;go(s)}}
else if(f.k==3){if(!f.g){f.g=1;s.p.talk=1;say(s,'Извините за ожидание. Вот ваш заказ',2.4)}if(f.t>1.6){s.p.talk=0;S3.hold(s.p,null);S3.hold(lost.p,'box');s.f=null;LV.fnd=s.n;lady(.1);for(const p of LV.prom)if(p.who=='artem2')p.done=1}}}
/* расчёт на кассе: пробить, принять карту или купюру, отдать чек */
function payA(s,c,X){const w=s.w,st=w<.9?0:w<1.9?1:w<3?2:w<3.8?3:4,cd=(c.kd??=Math.random()<.6?'card':'note')=='card',R=(x,y,z)=>S3.hand(s.p,'R',[X+x,y,z]),Lh=(x,y,z)=>S3.hand(s.p,'L',[X+x,y,z]),P=(x,y,z)=>S3.hand(c.p,'R',[X+x,y,z]);
if(s.ps!==st){s.ps=st;if(!st){S3.lean(s.p,0,.24);say(s,cd?'Картой? Прикладывайте':'Наличными? Давайте',2,1)}
if(st==1){S3.hold(c.p,cd?'card':'note');if(cd)S3.hold(s.p,'pos','L')}
if(st==2&&!cd){S3.hold(c.p,null);S3.hold(s.p,'note','L')}
if(st==3){S3.hold(s.p,null);S3.hold(c.p,null);S3.hold(s.p,'slip','L')}
if(st==4){S3.hold(s.p,null);S3.hold(c.p,'slip');say(s,'Спасибо за покупку',1.4,1)}}
if(!st){R(-.3,1.1+.03*Math.sin(w*22),.62);Lh(.22,1.1,.72)}
else if(cd&&st<3){S3.hand(s.p,'R');Lh(.2,1.18,.74);const t=w>1.7&&w<2.5;P(.2,t?1.24:1.32,t?.98:1.2)}
else if(st==1){S3.hand(s.p,'R');P(.2,1.16,1.1);if(w>1.3)Lh(.2,1.16,.86)}
else if(st==2){S3.hand(c.p);Lh(-.05,w>2.3?1.05:1.16,w>2.3?.55:.7);if(w>2.75)S3.hold(s.p,null,'L')}
else if(st==3){Lh(.2,1.16,.86);if(w>3.2)P(.2,1.16,1.1)}else{S3.hand(s.p);S3.hand(c.p)}}
/* приёмка: носит коробки от поставки к стеллажам */
function whSim(s,dt){const T=[[14.7,3.7],[15.4,-1.6],[15.9,3.2],[15.2,-4]],w=s.wk??={n:0,t:0};if(s.p.path.length)return;w.t+=dt;if(w.t>1.1){w.t=0;S3.hold(s.p,w.n%2?null:'box');w.n++;S3.walk(s.p,...T[w.n%4],w.n%2?[1,0]:[0,1])}}
/* дела для свободного сотрудника */
function setJob(s,k){free(s);s.job={k,n:0,t:0};tell(s,{price:'Иду сверять ценники',stock:'Иду на склад за товаром для витрины',cells:'Иду раскладывать заказы по ячейкам'}[k])}
function jobSim(s,dt){const j=s.job,p=s.p,D=S3.DEPT[SELL.includes(s.at)?s.at:'acc'];if(p.path.length)return;if(!j.go){j.go=1;j.t=0;if(j.k=='price'){const q=D.spots[j.n%D.spots.length];S3.walk(p,q[0],q[1],D.look)}else if(j.n%2){const q=j.k=='cells'?[11.5,5.4+j.n*.5]:D.spots[(j.n+1)%D.spots.length];S3.walk(p,...q,j.k=='cells'?[1,0]:D.look)}else S3.walk(p,14.7,3.7,[1,0]);return}
j.t+=dt;const f=p.face||[0,1];if(!p.props.size)S3.hand(p,'R',[p.x+f[0]*.55,1.2,p.z+f[1]*.55]);if(j.t>(j.k=='price'?2:1)){S3.hand(p);if(j.k!='price')S3.hold(p,j.n%2?null:'box');j.n++;j.go=0;if(j.n>=4){const e=fem(s)?'а':'';s.job=null;tell(s,{price:`Ценники сверил${e}, всё сходится`,stock:`Товар выставил${e}`,cells:`Заказы разложил${e} по ячейкам`}[j.k]);home(s)}}}
/* простой: семь секунд без покупателей и дела, и человек садится */
function idleSim(s,dt){const L=LV,k=s.at,w=SELL.includes(k)?need(k).length:k=='cash'?que().length:k=='out'?L.c.some(c=>c.d=='out'&&c.st!='bye'):1;if(s.busy||s.pay||s.f||s.job||w)return stand(s);if(s.p.path.length)return;s.idl=(s.idl||0)+dt;if(s.idl>7&&!s.idle){const q=SEAT[k];if(q&&Math.hypot(s.p.x-q[0],s.p.z-q[1])>.5&&!s.st){s.st=1;const n=L.st.filter(o=>o!=s&&o.at==k&&o.idle).length;S3.walk(s.p,q[0]+(k=='out'?0:n*1.1),q[1]-(k=='out'?n*1.1:0),k=='out'?[-1,0]:[0,1]);return}s.idle=1;S3.sit(s.p,true)}}
""")
r("const SELL=['tv','pc','big','ph','acc'],","const SELL=['tv','pc','big','ph','acc'],OW=[6.9,5.8,7.65],CXS=[7.78,10.18],")
# беды отделов: простой это тоже проблема
r("q?[0,`В очереди ${q}, справляются`]:[0,'Очереди нет']}","q?[0,`В очереди ${q}, справляются`]:cr.some(s=>s.idle)?[1,idT(cr)]:[0,'Очереди нет']}")
r("q>1?[1,`Ждут ${q}`]:[0,'Спокойно']}\nif(k=='wh')","q>1?[1,`Ждут ${q}`]:cr.some(s=>s.idle)?[1,idT(cr)]:[0,'Спокойно']}\nif(k=='wh')")
r("w?[1,`Ждут ${w}`]:[0,'Спокойно']}","w?[1,`Ждут ${w}`]:cr.some(s=>s.idle)?[1,idT(cr)]:[0,'Спокойно']}\nconst idT=cr=>`${cr.find(s=>s.idle).n} без дела`;")
r("LV.c.some(c=>c.st=='pick0')?[2,'Не могут найти заказ']","LV.c.some(c=>c.st=='pick0')?LV.st.some(s=>s.f&&s.f.k<10&&s.n!='Артём')?[1,'Ищут потерянный заказ']:[2,'Не могут найти заказ']")
r("k=='out'?(L.c.some(c=>c.st=='pick0')?'Женщина","k=='out'?(L.c.some(c=>c.st=='pick0')?l<2?'Ищу заказ в соседних ячейках. Женщина пока ждёт.':'Женщина")
# облачка и метки
cut("/* Дима на выдаче: говорит","function tags(){","")
r("e.style.transform=`translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`}","e.style.transform=`translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;if(!L.dep)RC.push([x,y,W,H])}")
r("const lb=130+","const RC=[],lb=130+")
i=s.index("const N=$('#nms').children;[...L.st.map(s=>s.p),L.me]");j=s.index("\n",i)
s=s[:i]+"""const N=$('#nms').children,TH=$('#tags').querySelectorAll('.th'),PP=[...L.st,L.mo];/* человека закрыла стена или стеллаж: имя и облачко не просвечивают */
PP.forEach((q,n)=>{q.hd=S3.GL&&!!L.dep&&S3.hidden(q.p);at(N[n],q.p.x,2.02-.4*q.p.sw,q.p.z);N[n].style.opacity=q.off||q.hd?0:1});
/* облачка не ложатся друг на друга и на метки: лишнее уходит выше */
const lay=(e,p,y0,gap)=>{const [u,v]=S3.proj(p.x,y0,p.z);if(u<-.02||u>1.02||v<0||v>1.05)return 0;const W=e.offsetWidth,H=e.offsetHeight;let x=Math.max(28,Math.min((L.open||L.dep?1256:1892)-W,u*1920-W/2)),y=v*1080-H-gap;if(y<lb)x=Math.max(404,x);for(let n=0;n<7;n++){const h=RC.find(r=>x<r[0]+r[2]+6&&x+W+6>r[0]&&y<r[1]+r[3]+6&&y+H+6>r[1]);if(!h)break;y=h[1]-H-9}y=Math.max(L.dep?L.cur?156:110:26,y);RC.push([x,y,W,H]);e.style.transform=`translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;return 1};
PP.forEach((q,n)=>{const e=N[6+n],y=q.sy,on=y&&L.t<y.e&&!q.idle&&!q.hd&&(!y.q||L.dep);if(on&&e._t!=y.t){e._t=y.t;puff(e,nmz(y.t),0)}e.classList.toggle('s',!!(on&&lay(e,q.p,2.02,40)));const t=TH[n];if(t){const w=q.idle&&!q.off&&!q.hd&&(!L.dep||L.dep==q.at)&&L.who!=n;t.hidden=!w;if(w&&!t._t){t._t=1;puff(t,t.innerHTML,1)}if(w)t.style.visibility=lay(t,q.p,1.62,56)?'':'hidden'}});
const b=N[N.length-1];if(L.bub){if(b._t!=L.bub.s){b._t=L.bub.s;puff(b,L.bub.s,0)}b.classList.toggle('s',!!((!L.dep||!S3.hidden(L.bub.c.p))&&lay(b,L.bub.c.p,2.1,18)))}else b.classList.remove('s')}"""+s[j:]
# лист отдела и лист сотрудника
r("function cloud(k,l){if(!l)return '';","function cloud(k,l){const id=crew(k).find(q=>q.idle);if(id&&l<2)return cl(id,'Покупателей нет, не знаю, чем заняться. Куда меня отправить?');if(!l)return '';")
i=s.index("return `<div class=\"cloud\">");j=s.index("</div></div></div>`}",i)+len("</div></div></div>`}")
b=s[i:j]
s=s[:i]+"return cl(s,t)}\nfunction cl(s,t){"+b.replace("${PLC[s.at]}","${s.job?'занят'+(fem(s)?'а':'')+' делом':PLC[s.at]}")+s[j:]
r("function sheetD(){const L=LV,k=L.dep,","function sheetD(){if(LV.who!=null)return sheetW();const L=LV,k=L.dep,")
r("<b>${s}</b></div><div class=\"dn\">${nums.map(","<b>${s}</b></div>${cr.filter(q=>q.idle).map(q=>`<button class=\"b\" data-lv=\"w:${L.st.indexOf(q)}\">Найти ${NA[q.n]} дело</button>`).join('')}<div class=\"dn\">${nums.map(")
r("${q.off?'на обеде':q.at==k?'уже здесь':'сейчас '+PLC[q.at]}","${stT(q,k)}")
r("function putMan(v){","""const stT=(q,k)=>q.off?'на обеде':q.at==k?'уже здесь':q.job?`занят${fem(q)?'а':''}: ${JB[q.job.k][0].toLowerCase()}`:(q.idle?'без дела, ':'сейчас ')+PLC[q.at];
function sheetW(){const L=LV,s=L.st[L.who],K=Object.keys(S3.DEPT).filter(k=>k!=s.at).map(k=>[k,...prob(k)]).sort((a,b)=>b[1]-a[1]);setH('#lsheet',`<div class="row"><h2 class="sp">${nmz(s.n)}</h2><button class="ib" data-lv="all" aria-label="Ко всему залу">${i('x')}</button></div>${cl(s,s.idle?'Покупателей нет, не знаю, чем заняться. Куда меня отправить?':s.job?`Сейчас занят${fem(s)?'а':''}: ${JB[s.job.k][0].toLowerCase()}. Могу бросить, если нужно.`:'Работаю. Нужно куда-то перейти?')}<h3>Дать дело</h3><div class="cw">${Object.keys(JB).filter(k=>k!='price'||SELL.includes(s.at)).map(k=>`<button data-lv="wj:${k}" ${s.off?'disabled':''}><b>${JB[k][0]}</b><small>${JB[k][1]}</small></button>`).join('')}</div><h3>Отправить в отдел</h3><div class="cw">${K.map(([k,l,t])=>`<button data-lv="ws:${k}" ${s.off?'disabled':''}><b><i class="d${l}"></i>${S3.DEPT[k].n}</b><small>${t}</small></button>`).join('')}</div>`)}
function putMan(v){""")
i=s.index("const move1=(s,k)=>{");j=s.index("\n",i)
s=s[:i]+"const move1=(s,k)=>{free(s);s.at=k;const t=goT(s,k);home(s);tell(s,t)};"+s[j:]
r("const p=crew(o).length?'':`. ${S3.DEPT[o].n}: теперь никого`;toast(`${s.n} идёт сюда${p}`)","if(!crew(o).length)toast(`${S3.DEPT[o].n}: теперь никого`)")
r("L.meAt=k;L.mb=null;S3.walk(L.me,","L.meAt=k;L.mb=null;L.mo.sl=null;S3.walk(L.me,")
r("const meGo=k=>{LV.meAt=k;LV.mb=null;","const meGo=k=>{LV.meAt=k;LV.mb=null;LV.mo.sl=null;")
# подошёл и вернулся: с пояснением
r("if(b=='artem')near(by('Артём'));if(b=='nastya')near(by('Настя'));","if(b=='artem'){const q=by('Артём');free(q);near(q);tell(q,k=='artem2'?'Иду к тебе: клиентка уходит':'Иду к тебе: не могу найти заказ')}if(b=='nastya'){const q=by('Настя');free(q);near(q);tell(q,'Иду к тебе, есть вопрос')}")
r("function come(k){const L=LV,","function come(k){if(k.startsWith('artem')&&!LV.c.some(c=>c.st=='pick0')){for(const p of LV.prom)if(p.who==k)p.done=1;return promL()}const L=LV,")
i=s.index("for(const s of L.st)if(s.p.hold){");j=s.index("\n",i)
s=s[:i]+"for(const s of L.st)if(s.hold){s.hold=0;if(!s.off){home(s);tell(s,backT(s))}}"+s[j:]
r("const r=o?RES[id]:","const gn=c.b=='artem'&&!L.c.some(q=>q.st=='pick0');const r=gn?[`Заказ уже ${L.fnd=='Настя'||L.fnd=='Света'?'нашла':'нашёл'} ${L.fnd||'коллега'}. Женщина забрала.`,()=>{}]:o?RES[id]:")
r("s.busy=null;s.off=1;S3.walk(s.p,14,4)}","free(s);s.off=1;S3.walk(s.p,14,4);tell(s,'Ушла на обед, вернусь через час')}")
r("{UI[q]=h;$(q).innerHTML=h}};","{const f=$(q).contains(document.activeElement)&&document.activeElement.dataset.lv;UI[q]=h;$(q).innerHTML=h;if(f){const b=$(q).querySelector(`[data-lv=\"${f}\"]`);b&&b.focus({preventScroll:true})}if(q=='#lsheet')puffS()}};")
# нажатия
r("L.idle=0;L.dep=v;","L.idle=0;L.who=null;L.dep=v;")
r("else if(k=='all'){L.dep=null;","""else if(k=='w'){L.idle=0;L.who=+v;L.dep=L.st[v].at;$('#lsheet').hidden=false;UI['#lsheet']='';ui();cam3();taskL()}else if(k=='ws'||k=='wj'){const s=L.st[L.who];L.who=null;if(k=='ws'){move1(s,v);L.dep=v}else setJob(s,v);UI['#lsheet']='';ui();cam3();if(!L.run)toast('Смена на паузе. Пойдёт, когда продолжишь')}else if(k=='all'){L.who=null;L.dep=null;""")
r("!['z','all','put'].includes(k)","!['z','all','put','w','ws','wj'].includes(k)")
r("else if(k=='o'){L.dep=null;","else if(k=='o'){L.who=null;L.dep=null;")
r("/* у каждого сотрудника свой цвет имени","""/* облачко мыслей, строка о передвижении */
.th,#nms .bb{display:grid;place-items:center;background:none;padding:0;color:#171A22;font-weight:400;line-height:1.28;text-align:center;text-shadow:none;border-radius:0;filter:drop-shadow(0 8px 10px rgba(0,5,20,.38))}
.th .tx,#nms .bb .tx{position:relative;display:block;background:none;width:max-content;max-width:330px;text-shadow:none;color:#171A22;font-weight:400;left:auto;top:auto;transform:none}#nms .bb .tx{font-size:16px}
.pf{position:absolute;left:0;top:0;overflow:visible}.pf path,.pf circle{fill:#fff;stroke:#1A1D26;stroke-width:2.4;stroke-linejoin:round}
.th{position:absolute;left:0;top:0;pointer-events:auto;font-size:17px;white-space:nowrap}.th[hidden]{display:none}.th .tx>*{display:block}.th b{color:#A34700}.th:hover .pf path,.th:hover .pf circle{fill:#FFF3E3}
.cloud>div{background:none!important;box-shadow:none!important;padding:32px 44px 32px 60px!important;filter:drop-shadow(0 8px 10px rgba(0,5,20,.3))}.cloud>div::before{display:none!important}.cloud>div>small,.cloud>div>p{position:relative}
#lsay{position:absolute;left:50%;top:26px;transform:translateX(-50%);z-index:2;max-width:760px;padding:13px 24px;border-radius:22px;opacity:0;pointer-events:none;font-size:18px}#lsay.s{animation:tst 4.6s}#app.shs #lsay{left:43%}#app.pulled.zd #ltoast{top:92px}:root:not(.l) #lsay{background:linear-gradient(135deg,rgba(255,255,255,.17),rgba(255,255,255,.03) 42%,rgba(255,255,255,.08)),rgba(12,19,42,.56)}
.cw button{display:flex;flex-direction:column;justify-content:flex-start}
.cw b i.d0,.cw b i.d1,.cw b i.d2{display:inline-block;margin-right:9px;vertical-align:1px}
/* у каждого сотрудника свой цвет имени""")
r("s=cr[0]||L.st.find","s=cr.find(q=>q.f&&q.f.k<10)||cr[0]||L.st.find")

# ===== вводная: восемь коротких роликов с озвучкой =====
r("""${i('play')}Смотреть вводную</button></div>${route()}""","""${i('play')}Смотреть вводную</button></div>${route()}""")
s=s.replace("""<button class="b" style="position:absolute;left:24px;bottom:24px">${i('play')}Смотреть вводную""","""<button class="b" data-intro="1" style="position:absolute;left:24px;bottom:24px">${i('play')}Смотреть вводную""")
r("""<button class="t" data-go="start">${i('book-open')}Инструкция</button>""","""<button class="t" data-intro="0">${i('book-open')}Инструкция</button>""")
r("""<button class="g" data-lv="go0" disabled>Без звука</button></div>""","""<button class="g" data-lv="go0" disabled>Без звука</button></div><button class="t" data-intro="7" style="justify-self:start">${i('play')}Как работает зал, 20 секунд</button>""")
r("addEventListener('keydown',e=>{if(!LV||","""const IV=[['Вход','ввести код',10],['Перед сменой','роль и время',15],['Два монитора','магазин и дашборд',22],['Дашборд','задачи, решения, показатели',16],['Звонок','ответить, отложить, решить',27],['Письма и чаты','сроки и «Отложить»',15],['Видео','звонок директора',17],['Магазин','отделы и люди',20],['Пауза и итог','перерыв и результат',19]];let IN=null,SEEN={};
function intro(n){let h=$('#intro');if(!h){h=document.createElement('div');h.id='intro';h.className='lveil';h.innerHTML=`<div class="lg ibx" role="dialog" aria-modal="true" aria-label="Вводная"><div class="ils"><h2>Вводная</h2><p>Девять коротких роликов. Можно смотреть по порядку или выбрать нужный.</p><div class="ilb"></div></div><div class="iv"><video playsinline preload="auto"></video><div class="row"><button class="g" data-iv="prev">Назад</button><button class="g" data-iv="play"></button><button class="g" data-iv="again">${i('rotate-ccw')}Сначала</button><span class="sp" id="ivn"></span><button class="b" data-iv="next">Дальше</button></div></div><button class="ib ix" data-iv="close" aria-label="Закрыть вводную">${i('x')}</button></div>`;A.append(h);
const v=h.querySelector('video');IN={h,v,n:0,back:document.activeElement,run:LV&&LV.run};if(LV&&LV.run)$('[data-lv=pause]').click();v.onended=()=>{SEEN[IN.n]=1;IN.n<IV.length-1?intro(IN.n+1):ivL()};v.onplay=v.onpause=ivL;v.onerror=()=>{$('#ivn').textContent='Ролик не загрузился. Проверь связь и нажми «Сначала»'};v.onclick=()=>v.paused?v.play():v.pause()}
IN.n=n;const v=IN.v;v.src=`a/intro/${n+1}.mp4`;v.play().catch(()=>{});ivL();h.querySelector('[data-iv=next]').focus({preventScroll:true})}
function ivL(){if(!IN)return;const {h,v,n}=IN;h.querySelector('.ilb').innerHTML=IV.map((x,q)=>`<button class="${q==n?'on':''}" data-iv="${q}" ${q==n?'aria-current="true"':''}><s>${SEEN[q]&&q!=n?i('check'):q+1}</s><span><b>${x[0]}</b><small>${x[1]}, ${x[2]} с</small></span></button>`).join('');h.querySelector('[data-iv=play]').innerHTML=v.paused?i('play')+'Смотреть':i('pause')+'Пауза';h.querySelector('[data-iv=prev]').disabled=!n;h.querySelector('[data-iv=next]').textContent=n==IV.length-1?'Понятно':'Дальше';$('#ivn').textContent=''}
function introX(){if(!IN)return;const o=IN;IN=null;o.v.pause();o.v.removeAttribute('src');o.h.remove();if(o.run&&LV&&!LV.run)$('[data-lv=pause]').click();o.back&&o.back.isConnected&&o.back.focus()}
A.addEventListener('click',e=>{const a=e.target.closest('[data-intro]');if(a){e.stopImmediatePropagation();return intro(+a.dataset.intro)}const b=e.target.closest('[data-iv]');if(e.target.id=='intro'){e.stopImmediatePropagation();return introX()}if(!b||!IN)return;e.stopImmediatePropagation();const k=b.dataset.iv,v=IN.v;if(k=='close')introX();else if(k=='play')v.paused?v.play():v.pause();else if(k=='again'){v.src=v.src;v.play().catch(()=>{})}else if(k=='prev')intro(IN.n-1);else if(k=='next'){SEEN[IN.n]=1;IN.n==IV.length-1?introX():intro(IN.n+1)}else intro(+k)},true);
addEventListener('keydown',e=>{if(!IN)return;if(!$('#intro')){IN=null;return}if(e.key=='Escape'){e.stopImmediatePropagation();e.preventDefault();introX()}else if(e.key=='Tab'){const f=[...IN.h.querySelectorAll('button:not([disabled])')],a=f.indexOf(document.activeElement);e.preventDefault();f[(a+(e.shiftKey?-1:1)+f.length)%f.length].focus()}else if(/^[1-5]$/.test(e.key))e.stopImmediatePropagation()},true);
addEventListener('hashchange',introX);
addEventListener('keydown',e=>{if(!LV||""")
r("/* облачко мыслей, строка о передвижении */","""/* вводная */
#intro{z-index:20;background:rgba(4,8,22,.55)}.ibx{position:relative;width:1660px;padding:34px;border-radius:40px;display:grid;grid-template-columns:400px 1fr;gap:34px;-webkit-backdrop-filter:blur(30px) saturate(1.6) brightness(calc(var(--gb)*.8));backdrop-filter:blur(30px) saturate(1.6) brightness(calc(var(--gb)*.8))}.ils{display:grid;gap:14px;align-content:start}.ils h2{font-size:34px}.ils p{line-height:1.4}.ilb{display:grid;gap:8px}.ilb button{display:grid;grid-template-columns:40px 1fr;gap:14px;align-items:center;text-align:left;padding:10px 14px;border-radius:20px;color:var(--ink);background:var(--tile);box-shadow:inset 0 1px 0 rgba(255,255,255,.3);transition:background .2s}.ilb button:hover{background:var(--tileh)}.ilb button.on{background:rgba(255,147,48,.34);box-shadow:inset 0 0 0 2px #FFB25E}.ilb s{text-decoration:none;width:40px;height:40px;border-radius:13px;background:var(--tile);display:grid;place-items:center;font-weight:700}.ilb b,.ilb small{display:block;line-height:1.25}.iv{display:grid;gap:18px;align-content:start;padding-top:58px}.iv video{width:100%;aspect-ratio:1280/816;border-radius:26px;background:#101421;display:block;cursor:pointer;box-shadow:0 0 0 1px rgba(255,255,255,.2)}.iv .row .g{min-width:0}.ix{position:absolute;right:30px;top:26px}
/* облачко мыслей, строка о передвижении */""")
# голос недовольного покупателя
r("if(!s.ring)step();else ring();cam3();card()}","if(!s.ring)step();else ring();cam3();card();voice(k)}\nconst VO={client:'angry'};function voice(k){if(!VO[k]||!LV.sound)return;setTimeout(()=>{if(!LV||!LV.cur||LV.cur.k!=k)return;if(LA.hall)LA.hall.volume=.08;snd(VO[k],1);const a=LA[VO[k]];if(a)a.onended=()=>{if(LV&&LA.hall)LA.hall.volume=vol()}},450)}")
r("const r=gn?","for(const v of Object.values(VO))hush(v);const r=gn?")
r("LV.cur&&LV.cur.k=='boss'&&LV.cur.on?.1:","LV.cur&&(LV.cur.k=='boss'&&LV.cur.on||VO[LV.cur.k]&&LA[VO[LV.cur.k]]&&!LA[VO[LV.cur.k]].paused)?.08:")
r("""<div class="wt"><p><b>${nmz(p[0])}</b>, ${s.ring?'на связи':p[1]}</p>""","""<div class="wt"><p><b>${nmz(p[0])}</b>, ${s.ring?'на связи':p[1]}${VO[c.k]?` <button class="g say" data-say="${c.k}">${i('volume-2')}Повторить</button>`:''}</p>""")
r("A.addEventListener('click',e=>{const a=e.target.closest('[data-intro]');","A.addEventListener('click',e=>{const y=e.target.closest('[data-say]');if(y&&LV){const o=LV.sound;LV.sound=1;snd(VO[y.dataset.say],1);LV.sound=o;return}const a=e.target.closest('[data-intro]');")
r("/* вводная */\n","/* вводная */\nbutton.say{height:38px!important;padding:0 14px!important;font-size:15px!important;margin-left:12px;display:inline-flex!important}\n")

# ===== стол с двумя мониторами =====
r("""<button class="b" data-go="wait" style="height:60px;padding:0 38px;font-size:19px">Начать смену</button>""","""<button class="b" data-go="desk" style="height:60px;padding:0 38px;font-size:19px">Начать смену</button>""")
# сигналы разведены: письма, чат и звонок директора только на дашборде, в зале только те, кто подошёл
r("P(3,()=>task('mail'));","")
r("P(82,()=>task('chat'));P(100,()=>come('boss'));P(138,()=>come('nastya'));","P(108,()=>come('nastya'));")
r("['Клиентская оценка',L.nps.toFixed(2).replace('.',','),L.nps<3.2?2:0],['Настроение коллектива',L.team.toFixed(1).replace('.',','),L.team<6.5?1:0]]","['Ждут заказ',L.c.filter(c=>c.st=='pick'||c.st=='pick0').length,L.c.some(c=>c.st=='pick0')?2:0]]")
r("<h1>Это твой магазин</h1>" if "<h1>Это твой магазин</h1>" in s else "<h1>Три минуты в зале</h1><p>Ты заместитель управляющего. Придёт письмо с жалобой, на него нужно ответить. Зал при этом не остановится.</p>","<h1>Это твой магазин</h1><p>Здесь видно, что происходит прямо сейчас: очередь, отделы, сотрудники, покупатели.</p>")
r('<button class="g" data-go="call">К обычной смене</button>','')
r("""<div class="row btm" style="border-top:1px solid var(--p2);padding-top:14px"><span class="tr1"><small>Покупатели в зале</small><b class="n" style="font-size:21px">${af?3:8}</b></span><span class="sp"></span><span class="tr1" style="text-align:right">""","""<div class="row btm" style="border-top:1px solid var(--p2);padding-top:14px">${MON?'':`<span class="tr1"><small>Покупатели в зале</small><b class="n" style="font-size:21px">${af?3:8}</b></span><span class="sp"></span>`}<span class="tr1" ${MON?'':'style="text-align:right"'}>""")
r('<h2 class="sp">Магазин сейчас</h2>','<h2 class="sp">${MON?"Показатели":"Магазин сейчас"}</h2>')
r("[k];return `<section class=\"pn\"><div class=\"row\" style=\"margin-bottom:${t[0]?10:18}px\">","[k],t0=0;if(window.DT&&window.DT[k])t.splice(0,3,...window.DT[k]);return `<section class=\"pn\"><div class=\"row\" style=\"margin-bottom:${t[0]?10:18}px\">")
r("""на ответ <b class="n ${t[2]}" style="font-size:22px">""","""на ответ <b id="adl" class="n ${t[2]}" style="font-size:22px">""")
r("""<div class="ln" style="margin-bottom:8px"><i style="width:${t[1]}%;background""","""<div class="ln" style="margin-bottom:8px"><i id="adb" style="width:${t[1]}%;background""")
r("Math.max(.6,SCALE*devicePixelRatio)","Math.max(DM.k?.3:.6,(DM.k||SCALE)*devicePixelRatio)")
r("vol=()=>LV?(","vol=()=>LV?(DM.back?.45:1)*(")
r("else if(d.th){th=th=='l'?'d':'l';draw()}","else if(d.th){th=th=='l'?'d':'l';draw();MON&&DMs({cmd:'th',th})}")
r("liveStop();if(k=='live')liveMount();","liveStop();if(k=='live')liveMount();if(!MON)k=='desk'?DE||deskOn():deskOff();")
r("addEventListener('message',e=>{if(e.data&&e.data.th)",open('desk.js').read()+"addEventListener('message',e=>{if(e.data&&e.data.th)")
r("/* вводная */\n","/* вводная */\nbutton.say{}\n"+open('desk.css').read())
r("""<span><b class="n">${L.back.length?b+' с':'нет'}</b><small>до возврата к делу</small></span>""",'')
i0=s.index("if(location.hash.slice(1)===h)draw()");GO=s.rfind("go=",0,i0);b0=s.index("{",s.index("=>",GO))
s=s[:b0+1]+"if(MON)return monGo(h);"+s[b0+1:]
# Артём теперь в форме зала: портрет берём из зала, как у остальных, а не со складского фото
r("""s.n=='Артём'?'<img class="av" src="a/artem.jpg" alt="">':""","")
r("прибежал с выдачи','a/artem.jpg'","прибежал с выдачи',''")
# ===== голоса и видеообращение =====
r("const VO={client:'angry'};","const VO={client:'angry',artem:'v-artem',artem2:'v-artem2',nastya:'v-nastya'};")
i1=s.index('<div style="position:relative;margin-bottom:14px"><img class="ph" src="a/boss.jpg"');i2=s.index('<h2 style="margin-bottom:10px">${C.video.t}',i1)
s=s[:i1]+'<div class="vsl" data-vsl></div>'+s[i2:]
SB="""`<button class="g sq" data-voc="KK" aria-label="Повтор звука" data-tip="Повтор звука|Послушать ещё раз">${i('volume-2')}</button>`"""
for a,k in ((s[s.index("`<button class=\"g sq\" aria-label=\"Повтор звука\" data-tip"):],'call'),):
    old=a[:a.index("</button>`")+10];r(old,SB.replace('KK',k))
r("""`<button class="g sq" aria-label="Повтор звука">${i('volume-2')}</button>`""",SB.replace('KK','peak'))
r('<div class="say">${C.peak.s}</div>','<div class="say vq">«Денис Сергеевич, люди злятся, один уже уходит!»</div><p>${C.peak.s}</p>')
r('<div class="say">${C.call.s}</div>','<div class="say vq">«Денис Сергеевич, Иванов заболел, звонил десять минут назад. Малышев и Горева ещё не пришли, телефоны не берут. Что делаем?»</div><p>${C.call.s}</p>')
r("const toM=(n,d)=>",open('voc.js').read()+"const toM=(n,d)=>")
r("/* вводная */\n","/* вводная */\n"+open('voc.css').read())
r("DK.plan0=DK.plan[0][1];","DK.plan0=DK.plan[0][1];")
# ===== 27.12, вечер: честные сигналы и свободные сотрудники =====
# ждёт тот, кто стоит в отделе больше двух секунд. Подошедший лично в отделе не числится, идущий к кассе ещё не очередь
r("const que=()=>LV.c.filter(c=>c.st=='q'||c.st=='pay'),need=k=>LV.c.filter(c=>(c.st=='need')&&(!k||c.d==k))","const que=()=>LV.c.filter(c=>c.st=='pay'||c.st=='q'&&c.inq),need=k=>LV.c.filter(c=>c.st=='need'&&!c.me&&(c.nw||0)>2&&(!k||c.d==k))")
r("const at=!c.p.path.length;c.t-=dt;","const at=!c.p.path.length;c.t-=dt;if(c.st=='q'){if(at&&c.qi>=0){const m=Math.min(6,c.qi),q=S3.DEPT.cash.spots[m];if(Math.hypot(q[0]-(c.qi>6?(c.qi-6)*.7:0)-c.p.x,q[1]-c.p.z)<1.2)c.inq=1}}else if(c.st!='pay')c.inq=0;if(c.st=='need'&&at)c.nw=(c.nw||0)+dt;else c.nw=0;")
r("L.cl.st='need';L.cl.t=40;L.cl.i=-1;","L.cl.st='need';L.cl.me=1;L.cl.t=40;L.cl.i=-1;")
r("c.st=='need'&&!c.p.path.length&&!L.st.some(q=>q.busy==c)","c.st=='need'&&!c.me&&!c.p.path.length&&!L.st.some(q=>q.busy==c)")
# после ответа человек возвращается в свой отдел, а не стоит посреди зала
r("const c=LV.cl;if(c&&SELL.includes(c.d)){LV.meAt=c.d}","const c=LV.cl;if(c&&SELL.includes(c.d)&&c.st!='bye'){back(c);meGo(c.d)}")
r("const c=LV.cl;if(c&&by('Настя').at!=c.d)move1(by('Настя'),c.d)","const c=LV.cl;if(c&&c.st!='bye'&&SELL.includes(c.d)){back(c);if(by('Настя').at!=c.d)move1(by('Настя'),c.d)}")
r("const meGo=k=>","""const back=c=>{c.me=0;c.nw=0;c.t=30;const n=spot(c.d);c.i=n;S3.walk(c.p,...(S3.DEPT[c.d].spots[Math.max(0,n)]),S3.DEPT[c.d].look)};
/* в письме или звонке сказано про очередь, значит у кассы она есть на самом деле */
function surge(n){const L=LV;let k=n-L.c.filter(c=>c.st=='q'||c.st=='pay').length;for(const c of L.c.filter(c=>c.st=='look'&&!c.me)){if(k<=0)break;toCash(c);k--}while(k-->0){const c=cust('acc');S3.place(c.p,S3.DOOR[0]+Math.random()-.5,S3.DOOR[1]);toCash(c)}}
const meGo=k=>""")
r("P(108,()=>come('nastya'));","P(108,()=>come('nastya'));if(MON==1)L.sg=[[1,5],[57,11]]")
# простой: сам идёт в случайный отдел, иногда присаживается. Касса и выдача возвращаются, когда к ним пришли
i0=s.index("function idleSim(s,dt){");i1=s.index("\n",i0)
s=s[:i0]+"""const RV={tv:'к телевизорам',pc:'к ноутбукам',big:'к бытовой технике',ph:'к смартфонам',acc:'к аксессуарам'};
function roam(s){const L=LV,own=s.at=='cash'||s.at=='out'||s.mine,K=SELL.filter(k=>k!=(s.rv||s.at)&&!L.st.some(q=>q!=s&&(q.rv||q.at)==k)),k=K[Math.random()*K.length|0];if(!k)return;stand0(s);if(!own){s.at=k;s.rv=null}else s.rv=k;const D=S3.DEPT[k],q=Math.random()<.5?D.staff:D.spots[Math.random()*D.spots.length|0];S3.walk(s.p,q[0],q[1],q==D.staff?[0,1]:D.look);say(s,['Пройдусь ','Загляну ','Схожу '][Math.random()*3|0]+RV[k],2.4)}
const stand0=s=>{s.idl=0;s.sit=0;if(s.idle||s.st){s.idle=s.st=0;S3.sit(s.p,false)}};
function idleSim(s,dt){const L=LV,k=s.at,w=SELL.includes(k)?L.c.some(c=>c.d==k&&c.st=='need'&&!c.me):k=='cash'?L.c.some(c=>c.st=='q'||c.st=='pay'):k=='out'?L.c.some(c=>c.d=='out'&&c.st!='bye'):1;
if(s.busy||s.pay||s.f||s.job||w){if(s.rv){s.rv=null;stand0(s);s.sl=null;if(k!='out'&&!(SELL.includes(k)&&(s.busy||s.f||s.job)))home(s);return}return stand(s)}
if(s.p.path.length)return;if(s.st&&!s.idle){s.st=0;s.idle=1;s.idl=0;s.nx=6;S3.sit(s.p,true);return}s.idl=(s.idl||0)+dt;if(s.idle){if(s.idl>s.nx)roam(s);return}
if(s.idl<(s.nx||4))return;s.nx=4+Math.random()*5;if(s.rv&&Math.random()<.45){s.rv=null;s.idl=0;if(k=='out')s.sl=null;else home(s);return}
if(!s.rv&&Math.random()<.2&&SEAT[k]&&!L.st.some(o=>o!=s&&o.at==k&&(o.idle||o.st))){s.st=1;s.idl=0;S3.walk(s.p,...SEAT[k],k=='out'?[-1,0]:[0,1]);return}roam(s)}"""+s[i1:]
r("function free(s){","function free(s){s.rv=null;")
r('<small>${e[3]}${e[4]==','<small class="${e.st==\'miss\'?\'bad\':\'\'}">${e[3]}${e[4]==')
# сотрудник рядом и свободен: это не беда, метка зелёная
r("cr.some(s=>s.idle)?[1,idT(cr)]:[0,'Очереди нет']","[0,'Очереди нет']")
r("cr.some(s=>s.idle)?[1,idT(cr)]:[0,'Спокойно']}\nif(k=='wh')","[0,'Спокойно']}\nif(k=='wh')")
r("w?[1,`Ждут ${w}`]:cr.some(s=>s.idle)?[1,idT(cr)]:[0,'Спокойно']}","w?[1,`Ждут ${w}`]:[0,'Спокойно']}")
# 27.12, ряды на одной линии
r("""<div class="g3" style="grid-template-columns:repeat(4,1fr);gap:10px">${[['Космонавт'""","""<div class="g3 lv" style="--lv:2;grid-template-columns:repeat(4,1fr);gap:10px">${[['Космонавт'""")
r("""<div class="g3" style="grid-template-columns:repeat(3,1fr);flex:none">${[['Недели 1–4""","""<div class="g3 lv" style="--lv:7;grid-template-columns:repeat(3,1fr);flex:none">${[['Недели 1–4""")
r("""<div class="md" style="padding:20px;gap:10px"><b>${w[0]}</b><small>Изучить</small>${w[1].map(x=>`<span>${x}</span>`).join('')}<small>Сделать</small>${w[2].map(x=>`<span>${x}</span>`).join('')}<small>""","""<div class="md" style="padding:20px;row-gap:10px"><b>${w[0]}</b><small>Изучить</small><div class="gr">${w[1].map(x=>`<span>${x}</span>`).join('')}</div><small>Сделать</small><div class="gr">${w[2].map(x=>`<span>${x}</span>`).join('')}</div><small>""")
r("""решений на дашборде</small>""","""решено задач</small>""")
r("""<button class="g sp" style="padding:0 10px;flex:1.5">${i('copy')}Скопировать</button><button class="g sp" style="padding:0">""","""<button class="g" style="padding:0 12px;flex:1 1 auto;gap:8px">${i('copy')}Скопировать</button><button class="g" style="padding:0 12px;flex:1 1 auto;gap:8px">""")
r("""<button class="t" data-go="home">Назад</button></div></div><div class="row"><small>Оценщик""","""<button class="t" style="height:56px" data-go="home">Назад</button></div></div><div class="row"><small>Оценщик""")
r("""<span class="row" style="gap:10px"><b class="n" style="font-weight:900;font-size:28px">""","""<span class="row" style="gap:10px"><b class="n" style="font-weight:900;font-size:28px;min-width:0">""")
# поставил игрок: отдел за сотрудником остаётся, с прогулки он возвращается
r("const move1=(s,k)=>{free(s);s.at=k;","const move1=(s,k)=>{free(s);s.cx=s.sl=null;s.at=k;s.mine=1;")
r("if(s.idle||s.st){const b=s.idle;","if(s.idle||s.st){const b=1;")
# очередь к кассе приходит в своё время, даже если открыт разговор
r("for(const c of [...L.c]){const at=!c.p.path.length;","if(L.sg&&L.sg[0]&&L.t>=L.sg[0][0])surge(L.sg.shift()[1]);for(const c of [...L.c]){const at=!c.p.path.length;")
open(sys.argv[2],'w').write(s)
