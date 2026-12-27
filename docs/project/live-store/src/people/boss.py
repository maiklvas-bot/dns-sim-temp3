# Справочный: точки заданы под один снимок. Запуск: python3 boss.py <фото до перекраски> <результат.jpg>
import sys,cv2,numpy as np
a=cv2.imread(sys.argv[1]).astype(np.float32)/255;H,W=a.shape[:2];S=4
def poly(p,bl=1.2):
    m=np.zeros((H*S,W*S),np.uint8);cv2.fillPoly(m,[np.int32(np.array(p,float)*S)],255,cv2.LINE_AA);m=cv2.resize(m,(W,H),interpolation=cv2.INTER_AREA).astype(np.float32)/255;return cv2.GaussianBlur(m,(0,0),bl) if bl else m
def curve(p,n=16):
    p=np.array(p,float);q=np.vstack([2*p[0]-p[1],p,2*p[-1]-p[-2]]);o=[]
    for i in range(1,len(q)-2):
        for t in np.linspace(0,1,n,endpoint=False):o.append(.5*((2*q[i])+(q[i+1]-q[i-1])*t+(2*q[i-1]-5*q[i]+4*q[i+1]-q[i+2])*t*t+(3*q[i]-q[i-1]-3*q[i+1]+q[i+2])*t**3))
    return o+[p[-1]]
beard=curve([(381,446),(388,466),(404,484),(424,499),(441,513),(456,519),(474,518),(492,506),(520,491),(546,470),(567,447),(580,420),(586,397)])
cloth=curve([(128,660),(150,600),(166,556),(184,518),(204,500),(262,481),(322,462),(356,453),(381,446)])+beard+curve([(586,397),(612,409),(650,432),(690,448),(745,468),(800,482),(838,498),(862,520),(876,560),(890,610),(912,660)])
M=poly(cloth,1.0);L=cv2.cvtColor(a,cv2.COLOR_BGR2GRAY)
# крупный свет пиджака без лацканов и рубашки
sh=poly([(378,440),(376,660),(545,660),(562,575),(590,400),(500,500)],4);J=np.clip(M-sh,0,1);lp=lambda x,s:cv2.GaussianBlur(x,(0,0),s);base=lp(L*J,34)/(lp(J,34)+1e-3)
rng=np.random.default_rng(3);n=lp(rng.normal(size=(H,W)).astype(np.float32),.8);yy,xx=np.mgrid[:H,:W].astype(np.float32)
f=np.zeros((H,W),np.float32)
for x0,y0,x1,y1,w,k in((250,500,330,640,20,.022),(300,478,372,560,14,.02),(700,470,640,600,20,.022),(780,505,760,640,22,.018),(610,470,600,640,15,-.012),(200,540,215,648,14,-.016),(842,540,850,648,14,-.016)):
    dx,dy=x1-x0,y1-y0;t=np.clip(((xx-x0)*dx+(yy-y0)*dy)/(dx*dx+dy*dy),0,1);d=np.hypot(xx-x0-t*dx,yy-y0-t*dy);f+=k*np.exp(-(d/w)**2)*np.sin(np.pi*np.clip(t,.03,.97))
V=np.clip(.03+.34*base+f+n*.006,.018,.3);C=V[...,None]*np.array([1.12,1.02,.97],np.float32)
rim=np.clip(lp(M,6)*2-1,0,1);edge=(1-rim)*(xx>590)*M;C=C+edge[...,None]*np.array([.02,.045,.10],np.float32)
o=a*(1-M[...,None])+C*M[...,None]
def add(p,v,line=.10):
    global o
    m=poly(p,.8);s=poly([(x+3,y+7) for x,y in p],5)*M;o=o*(1-(.6*s*(1-m))[...,None]);g=(v+.10*np.clip(L-.35,0,.6)+n*.006);o=o*(1-m[...,None])+(g[...,None]*np.array([1.1,1.02,.98],np.float32))*m[...,None]
    e=np.zeros((H*S,W*S),np.uint8);q=np.array(p,float);c=q.mean(0);q=c+(q-c)*.93;cv2.polylines(e,[np.int32(q*S)],True,255,5,cv2.LINE_AA);e=cv2.resize(e,(W,H),interpolation=cv2.INTER_AREA).astype(np.float32)/255;o=o+(e*line*m)[...,None]*.35
pl=[(446,524),(482,524),(486,660),(442,660)];add(pl,.062)
add(curve([(383,455),(379,500),(388,578)])+curve([(388,578),(424,546),(458,524)])+[(441,513),(424,499),(404,484),(388,466)],.075)
add([(470,523)]+curve([(470,523),(512,550),(556,580)])+curve([(556,580),(576,520),(588,425)])+[(580,420),(567,447),(546,470),(520,491),(492,506)],.07)
for y in(566,616):
    cv2.circle(o,(464*16,y*16),int(5*16),(.17,.16,.155),-1,cv2.LINE_AA,4);cv2.circle(o,(464*16,y*16),int(5*16),(.03,.03,.03),1,cv2.LINE_AA,4)
# борода поверх воротника: край не режем
b=poly([(p[0],p[1]) for p in beard]+[(586,300),(381,300)],0);b=np.clip(lp(b,3.2)*1.5-.05,0,1);dark=np.clip(1-(L-.45)/.25,0,1);b=b*dark;o=o*(1-b[...,None])+a*b[...,None]
O=(np.clip(o,0,1)*255).astype(np.uint8);cv2.imwrite(sys.argv[2],O,[cv2.IMWRITE_JPEG_QUALITY,90])
