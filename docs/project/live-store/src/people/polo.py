# Справочный: нужен people.bin до перекраски. Запуск: python3 polo.py <people.bin> <папка результата>
import sys,numpy as np,struct,json,base64,io
from PIL import Image,ImageFilter
P=sys.argv[2]+'/';raw=open(sys.argv[1],'rb').read();n=struct.unpack('<I',raw[:4])[0];ix=json.loads(raw[4:4+n]);body=raw[4+n:]
it={k:body[o:o+l] for k,(o,l) in ix.items()}
im=lambda k:np.asarray(Image.open(io.BytesIO(it[k])).convert('RGB')).astype(np.float32)/255
Y,X=np.mgrid[:1024,:1024]
def shirt(a,ex):
    r,g,b=a[...,0],a[...,1],a[...,2];mx=a.max(-1);m=((b>r*1.12)&(b>=g*1.05)&(mx>.035)&~ex)
    m=Image.fromarray((m*255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1));return np.asarray(m).astype(np.float32)/255*(~ex)
def dye(a,m,c,k=1.0,lo=.42,hi=1.45):
    L=a@np.array([.2126,.7152,.0722],np.float32);l0=np.median(L[m>.6]);q=np.clip((L/l0)**k,lo,hi)[...,None];o=a*(1-m[...,None])+np.clip(np.array(c,np.float32)*q,0,1)*m[...,None];return o
EX={'Female_Adult_01s':(Y>540)&((X<330)|(X>692)),'Male_Adult_08':(Y<460)&((X<303)|(X>721)),'Female_Adult_15':((Y<270)&((X<325)|(X>700)))|((Y>505)&((X<318)|(X>700))),'Male_Adult_16':((Y<455)&((X<308)|(X>714)))|(Y>872)|((Y>600)&((X<318)|(X>708)))}
OR=(.945,.42,.055);BK=(.062,.064,.072);out={}
for k,ex in EX.items():
    a=im(k+'/body_color.webp');m=shirt(a,ex)
    if k=='Male_Adult_16': # был рисунок на груди: оставляем только крупные складки
        r=slice(500,790),slice(400,640);f=np.asarray(Image.fromarray((a*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(16))).astype(np.float32)/255;w=np.asarray(Image.fromarray((((X>425)&(X<612)&(Y>535)&(Y<758))*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(9))).astype(np.float32)[...,None]/255;a=a*(1-w)+f*w
    out[k+('' if k=='Female_Adult_01s' else 'o')]=dye(a,m,OR,.75 if k in('Male_Adult_08','Female_Adult_01s') else .6)
    if k=='Male_Adult_16': out['Male_Adult_16b']=dye(a,m,BK,.7,.5,1.9)
def collar(a,c):
    # воротник и планка поло на футболке без воротника
    i=Image.new('L',(2048,2048),0);from PIL import ImageDraw;d=ImageDraw.Draw(i);cx,cy=1012,970
    d.ellipse((cx-128,cy-112,cx+128,cy+118),fill=255);hole=Image.new('L',(2048,2048),0);ImageDraw.Draw(hole).ellipse((cx-74,cy-52,cx+74,cy+50),fill=255)
    M=np.asarray(i.resize((1024,1024),1)).astype(np.float32)/255*(1-np.asarray(hole.resize((1024,1024),1)).astype(np.float32)/255);e=np.asarray(i.filter(ImageFilter.GaussianBlur(9)).resize((1024,1024),1)).astype(np.float32)/255
    a=a*(1-(.42*e*(1-M)*(e>.02))[...,None]*(np.hypot((X-506)/80,(Y-486)/74)<1.25)[...,None]);a=a*(1-M[...,None])+np.array(c,np.float32)*.93*M[...,None]
    p=((np.abs(X-506)<11)&(Y>540)&(Y<628));a[p]=a[p]*.93;q=((np.abs(np.abs(X-506)-11)<1.2)&(Y>540)&(Y<630))|((np.abs(Y-629)<1.2)&(np.abs(X-506)<12));a[q]=a[q]*.62
    for y in(566,602):a[np.hypot(X-506,Y-y)<3.6]=np.array([.9,.88,.84])*.9
    return a
for k in out:
    if k.startswith('Male_Adult_16'):out[k]=collar(out[k],OR if k[-1]=='o' else BK)
for k,a in out.items():
    b=io.BytesIO();Image.fromarray((np.clip(a,0,1)*255).astype(np.uint8)).save(b,'WEBP',quality=86,method=5);it[k+'/body_color.webp']=b.getvalue();print(k,len(b.getvalue()))
o=Image.new('RGB',(5*380,380))
for i,k in enumerate(out):o.paste(Image.fromarray((np.clip(out[k],0,1)*255).astype(np.uint8)).resize((376,376)),(i*380,0))
o.save(P+'polo-preview.jpg')
ix={};body=b''
for k,x in it.items(): ix[k]=[len(body),len(x)];body+=x+b'\0'*(-len(x)%4)
h=json.dumps(ix,separators=(',',':')).encode();h+=b' '*(-len(h)%4);z=struct.pack('<I',len(h))+h+body;open(P+'people.bin','wb').write(z)
q=3<<18;open(P+'people.json','w').write('[\n'+',\n'.join('"'+base64.b64encode(z[i:i+q]).decode()+'"' for i in range(0,len(z),q))+'\n]');print(len(z))
