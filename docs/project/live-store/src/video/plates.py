# Справочный: рендер в Blender; нужна сцена (путь в SCENE_PY), её в репозитории нет
import os
F_=os.environ.get('ASSETS','../../proba/a')+'/'
# два крупных плана для ролика «Новые стандарты выкладки»
import sys,time
exec(open(os.environ['SCENE_PY']).read());CC.hide_render=True
from PIL import Image,ImageDraw,ImageFont
F=F_+'r9.ttf';F4=F_+'r7.ttf'
def ptag(k,name,p):
    im=Image.new('RGB',(520,322),'#ffffff');d=ImageDraw.Draw(im);d.rectangle((0,0,520,70),fill='#f26a00');d.text((26,10),name,font=ImageFont.truetype(F4,44),fill='#fff');s=p+' ₽';f=ImageFont.truetype(F,112);d.text((260-d.textlength(s,font=f)/2,126),s,font=f,fill='#14161c');im.save(f'pt{k}.png');return PIC(f'Ц{k}',f'pt{k}.png',r=.5)
G=Matrix.Translation((60,0,0))
# стол с подсветкой далеко от зала, свой свет
box(0,0,-2.2,14,5,.1,plaster,0);box(0,-.1,0,14,.1,9,floor,0)
box(0,0,0,4.6,.86,1.1,white,.012);box(0,.86,0,4.6,.03,1.1,felt,.004);box(0,.1,.555,4.5,.014,.01,orl,0)
box(0,.89,-.45,4.6,.95,.04,dark,.004);box(0,1.8,-.42,4.5,.02,.03,led,0)
P9=['7 999','9 999','12 999','19 999','24 999','31 999','54 999','79 999','119 999'];X9=[(-4+j)*.27+(.07*((j//3)-1)) for j in range(9)]
Tg=[ptag(k,'Смартфон',p) for k,p in enumerate(P9)]
def tg(x,y,z,m,w=.17,rx=-.6): box(x,y,z-.004,w+.012,w*.62+.012,.008,whitem,.002,0,rx);quad(x,y+w*.31+.006,z+.004,w,w*.62,m,0,rx)
for j,x in enumerate(X9):
    cyl(x,.89,-.02,.034,.05,black);box(x,.93,0,.078,.163,.0085,black,.0036,0,-.28);quad(x,1.0135,.0055,.0715,.156,PH[j%5],0,-.28);tg(x,.892,.235,Tg[j],.15,-.75)
    if MODE:
        v=[(6,2),(18,1),(6,0),(18,14),(6,13),(18,7),(6,12),(18,19),(6,2)][j]
        for q in(-.066,.066): pack(x+q,1.3,-.33,.115,.165,.05,v[0] if q<0 else v[1])
box(0,1.28,-.33,4.4,.018,.16,whitem,.002) if MODE else None
def ar(x,y,z,w,d,e,rx):
    l=bpy.data.lights.new('к','AREA');l.shape='RECTANGLE';l.size=w;l.size_y=d;l.energy=e;l.color=(1,.95,.88);o=bpy.data.objects.new('к',l);o.matrix_world=G@Matrix.Translation((x,-z,y))@Euler((rx,0,0)).to_matrix().to_4x4();S.collection.objects.link(o)
ar(0,3.4,1.6,5,1.2,170,.45);ar(0,3,-1.2,5,.5,60,-.3)
o=cam('k',60,1.6,2.7,60,1.16,-.1,35.5);S.camera=o;R.resolution_x,R.resolution_y=1920,1080;S.cycles.samples=SM;R.resolution_percentage=PC
R.filepath=OUT;t=time.time();bpy.ops.render.render(write_still=True);print('готово',round(time.time()-t))
