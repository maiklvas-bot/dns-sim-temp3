import numpy as np,cv2
c=cv2.imread('w11/body_color.png');n=cv2.imread('w11/body_normal.png');S=2048/800
def R(x0,y0,x1,y1):return slice(int(y0*S),int(y1*S)),slice(int(x0*S),int(x1*S))
m=np.zeros(c.shape[:2],np.uint8);m[R(414,448,474,545)]=255       # карман
m[R(376,478,404,690)]=255                                     # планка и пуговицы ниже третьей
c=cv2.inpaint(c,m,9,cv2.INPAINT_TELEA);bl=cv2.GaussianBlur(n,(0,0),22);k=cv2.GaussianBlur(m,(0,0),6)[...,None]/255.;n=(n*(1-k)+bl*k).astype(np.uint8)
h=c.astype(np.float32);g=h@np.array([.07,.72,.21],np.float32);sh=(h[...,2]<120)&(np.abs(h[...,2]-h[...,0])<45)
z=np.zeros_like(sh);z[R(245,0,560,760)]=1;z[R(0,340,250,486)]=1;z[R(550,340,800,486)]=1;sh=sh&z.astype(bool)
w=cv2.GaussianBlur(sh.astype(np.float32),(0,0),1.6)[...,None];l0=np.median(g[sh]);o=np.clip((g/l0)[...,None]**.8,.35,2)*np.array([25,23,22],np.float32)
cv2.imwrite('w11/body_color.png',(h*(1-w)+o*w).clip(0,255).astype(np.uint8));cv2.imwrite('w11/body_normal.png',n)
