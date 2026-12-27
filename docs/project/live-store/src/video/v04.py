# Справочный: сборка ролика. Нужны модель из sot*.py с light.hdr, озвучка и фон из of.py / plates.py
import os
import json,sys,base64,threading,functools,http.server,subprocess,numpy as np,cv2,soundfile as sf
from PIL import Image,ImageDraw,ImageFont
from playwright.sync_api import sync_playwright
F=os.environ.get('ASSETS','../../proba/a')+'/';W=json.load(open('chk.json'))['v04']['w'];a,sr=sf.read('out/v04.wav');FPS=30;PRE=.35;D=len(a)/sr+PRE+.6;N=int(D*FPS)
def at(s,n=0): return [w for w in W if w[0].lower().startswith(s)][n][1]+PRE
t1=at('перв')-.15;t2=at('втор')-.15;t3=at('стандарт',1)-.15 if len([w for w in W if w[0].lower().startswith('стандарт')])>1 else at('стандарт')-.15
print('смены планов',t1,t2,t3,D)
V={}
for c,v in {'а':'10_aa','я':'10_aa','э':'11_E','е':'11_E','и':'12_I','ы':'12_I','й':'12_I','о':'13_O','ё':'13_O','у':'14_U','ю':'14_U','м':'01_PP','б':'01_PP','п':'01_PP','ф':'02_FF','в':'02_FF','т':'04_DD','д':'04_DD','н':'08_nn','л':'08_nn','к':'05_KK','г':'05_KK','х':'05_KK','ш':'06_CH','щ':'06_CH','ж':'06_CH','ч':'06_CH','с':'07_SS','з':'07_SS','ц':'07_SS','р':'09_RR'}.items():V[c]='AA_VI_'+v
names=sorted(set(V.values()));H=240;K=np.zeros((int(D*H)+H,len(names)),np.float32)
for w,s,e in W:
    l=[c for c in w.lower() if c in V]
    if not l: continue
    d=np.array([2. if c in 'аяэеиыоёую' else 1 for c in l]);b=np.r_[0,np.cumsum(d)/d.sum()]*(e-s)+s+PRE
    for c,x,y in zip(l,b,b[1:]):K[int(x*H):max(int(y*H),int(x*H)+1),names.index(V[c])]=.8 if c in 'аяэеиыоёую' else (.85 if V[c][-2:] in('PP','FF') else .45)
g=np.exp(-.5*(np.arange(-24,25)/9.)**2);g/=g.sum()
for i in range(K.shape[1]):K[:,i]=np.convolve(K[:,i],g,'same')
rng=np.random.default_rng(4);bl=np.cumsum(rng.uniform(2.1,4.6,20))
def q(n):
    t=n/FPS;m={k:float(x) for k,x in zip(names,K[int(t*H)]) if x>.01};b=max(0,1-min(abs(t-x) for x in bl)/.09)
    if b:m['AK_09_EyeBlinkLeft']=m['AK_10_EyeBlinkRight']=b
    m['AK_03_BrowInnerUp']=.18+.15*np.sin(t*1.3);m['AK_44_MouthSmileLeft']=m['AK_45_MouthSmileRight']=.12
    big=t<t1 or t>=t3;return dict(t=t%11,w={'talk':.75,'idle':.25},m=m,c=[.05,1.62,2.55] if big else [0,1.63,1.55],l=[0,1.43,0] if big else [0,1.6,0],ry=-.12 if big else .1)
f=lambda s,k=9:ImageFont.truetype(f'{F}r{k}.ttf',s)
def card(d,x,y,w,h,r=22,c=(14,20,36,214)): d.rounded_rectangle((x,y,x+w,y+h),r,fill=c,outline=(255,255,255,52),width=2)
def ov(fn):
    i=Image.new('RGBA',(2560,1440),(0,0,0,0));fn(ImageDraw.Draw(i));i=np.asarray(i.resize((1280,720),Image.LANCZOS)).astype(np.float32);return i[...,2::-1],i[...,3:]/255
def tx(d,x,y,s,z,c=(255,255,255,255),k=9): d.text((x,y),s,font=f(z,k),fill=c)
S2=2
def o1(d): card(d,96,1010,900,246,44);tx(d,148,1040,'Сотников А. Р.',76);tx(d,148,1140,'Региональный офис',54,(200,210,232,255),7)
def oB(d):
    card(d,96,72,1110,160,44);tx(d,148,104,'Смартфоны: слева направо',76)
def z(i):
    def o(d):
        x=[60,930,1770][i];w=[790,740,760][i];d.rounded_rectangle((x,764,x+w,1056),36,outline=(246,139,31,255),width=8);s=['Доступные','Средние','Дорогие'][i];e=f(64).getlength(s);cx=x+w/2;card(d,cx-e/2-44,1086,e+88,116,36);tx(d,cx-e/2,1106,s,64)
    return o
def oC(d): card(d,96,72,1720,160,44);tx(d,148,104,'Аксессуары рядом со своими устройствами',76)
def zz(i):
    def o(d):
        x=[190,935,1670][i];w=[700,690,700][i];d.rounded_rectangle((x,416,x+w,956),36,outline=(246,139,31,255),width=8)
    return o
def o3(d): card(d,96,820,1180,400,44);tx(d,148,866,'Внедрить сегодня,',92);tx(d,148,980,'до закрытия магазина',92);tx(d,148,1110,'Новые стандарты выкладки',54,(200,210,232,255),7)
O={k:ov(v) for k,v in dict(a=o1,b=oB,z0=z(0),z1=z(1),z2=z(2),c=oC,y0=zz(0),y1=zz(1),y2=zz(2),d=o3).items()}
def put(im,o,k):
    if k<=0:return im
    c,al=o;al=al*min(1,k);return (im*(1-al)+c*al).astype(np.uint8)
rd=lambda p:cv2.resize(cv2.cvtColor(np.asarray(Image.open(p).convert('RGB')),cv2.COLOR_RGB2BGR),(1280,720),interpolation=cv2.INTER_AREA)
P0,P1=rd('pf0.png'),rd('pf1.png');BA=cv2.GaussianBlur(rd(F+'m/bg/acc.webp'),(0,0),4.5);BD=cv2.GaussianBlur(rd(F+'m/bg/ph.webp'),(0,0),4.5)
def zoom(im,s,cx=.5,cy=.5): return cv2.warpAffine(im,np.float32([[s,0,1280*cx*(1-s)],[0,s,720*cy*(1-s)]]),(1280,720),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
R=186;pm=Image.new('L',(R*4,R*4),0);ImageDraw.Draw(pm).rounded_rectangle((0,0,R*4-1,R*4-1),44*4,fill=255);pm=np.asarray(pm.resize((R,R),Image.LANCZOS)).astype(np.float32)[...,None]/255
def frame(n,ch):
    t=n/FPS;ch=ch.astype(np.float32);al=ch[...,3:]/255;c=ch[...,:3]
    if t<t1 or t>=t3:
        d=t>=t3;im=zoom(BD if d else BA,1.06+.012*(t-(t3 if d else 0))).astype(np.float32);x0=455;w=1280-x0;im[:,x0:]=im[:,x0:]*(1-al[:,:w])+c[:,:w]*al[:,:w];im=im.astype(np.uint8);im=put(im,O['d' if d else 'a'],(t-(t3+.4 if d else .5))/.3)
        return im
    s=1+.003*(t-t1)
    if t<t2: im=P0.copy();im=put(im,O['b'],(t-t1-.3)/.3);u=at('слева');u=[u+.1,u+1.3,u+2.2];[im:=put(im,O[f'z{i}'],(t-u[i])/.25) for i in range(3)]
    else: k=min(1,(t-t2)/.6);im=cv2.addWeighted(P1,k,P0,1-k,0);im=put(im,O['c'],(t-t2-.3)/.3);u=at('рядом');[im:=put(im,O[f'y{i}'],(t-u-.35*i)/.25) for i in range(3)]
    h=720;q=ch[60:60+560,170:170+560];q=cv2.resize(q,(R,R),interpolation=cv2.INTER_AREA);qa=q[...,3:]/255;bg=cv2.resize(BA[100:620,300:820],(R,R)).astype(np.float32);p=bg*(1-qa)+q[...,:3]*qa;y,x=18,1280-R-24;im[y:y+R,x:x+R]=(im[y:y+R,x:x+R]*(1-pm)+p*pm).astype(np.uint8);return im
h=functools.partial(http.server.SimpleHTTPRequestHandler,directory='w');http.server.SimpleHTTPRequestHandler.log_message=lambda*a:None
s=http.server.ThreadingHTTPServer(('127.0.0.1',5098),h);threading.Thread(target=s.serve_forever,daemon=True).start()
st=len(sys.argv)>1
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROME'),args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-proxy-server']);p=b.new_page();p.on('pageerror',lambda x:print('ERR',x));p.goto('http://127.0.0.1:5098/');p.evaluate('init(900,720)')
    def G(n): return cv2.imdecode(np.frombuffer(base64.b64decode(p.evaluate('q=>fr(q)',q(n)).split(',')[1]),np.uint8),cv2.IMREAD_UNCHANGED)
    if st:
        T=[2,t1-1,t1+2,t2-.4,t2+.3,t3-.3,t3+1.5,t3+2.2];o=np.zeros((4*363,2*643,3),np.uint8)
        for i,t in enumerate(T):o[i//2*363:i//2*363+360,i%2*643:i%2*643+640]=cv2.resize(frame(int(t*FPS),G(int(t*FPS))),(640,360),interpolation=cv2.INTER_AREA)
        cv2.imwrite('L.jpg',o)
    else:
        sf.write('v04p.wav',np.r_[np.zeros(int(PRE*sr)),a,np.zeros(int(.6*sr))],sr)
        ff=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s','1280x720','-r','30','-i','-','-i','v04p.wav','-af','loudnorm=I=-18:TP=-2','-ar','44100','-c:v','libx264','-crf','20','-preset','medium','-pix_fmt','yuv420p','-c:a','aac','-b:a','128k','-shortest','-movflags','+faststart','v04.tmp.mp4'],stdin=subprocess.PIPE)
        for n in range(N):ff.stdin.write(frame(n,G(n)).tobytes())
        ff.stdin.close();assert ff.wait()==0;os.rename('v04.tmp.mp4','v04.mp4');print('ролик',N,'кадров',os.path.getsize('v04.mp4')//1024,'КБ')
    b.close()
