# Справочный: рендер в Blender; нужна сцена (путь в SCENE_PY), её в репозитории нет
import os
F_=os.environ.get('ASSETS','../../proba/a')+'/'
SM=24;PC=60;OUT='of.png'
exec(open(os.environ['SCENE_PY']).read());CC.hide_render=True
from PIL import Image,ImageDraw,ImageFont
G=Matrix.Translation((90,0,0))
box(0,0,-1.6,9,4,.1,navy,0);box(0,-.1,1,9,.1,6,wood,0);box(-4.4,0,1,.1,4,6,plaster,0)
# стеллаж
for x in(-2.9,-1.7,-.5): box(x,0,-1.38,.035,2.7,.34,wood,.004)
for y in(.35,.95,1.55,2.15,2.68): box(-1.7,y,-1.38,2.42,.03,.34,wood,.004);box(-1.7,y-.012,-1.24,2.3,.008,.012,led if y>.9 else black,0)
import random;rd=random.Random(3)
for y in(.965,1.565,2.165):
    for x0 in(-2.86,-1.64):
        x=x0+.03
        for k in range(rd.randint(6,9)): w=rd.uniform(.05,.075);h=rd.uniform(.3,.37);box(x+w/2,y,-1.4,w-.004,h,.25,rd.choice([SIDE[0],SIDE[1],SIDE[1],SIDE[2],SIDE[3]]),.004);x+=w
        cyl(x+.17,y,-1.36,.05,.16,rd.choice([orange,white,chrome]))
im=Image.new('RGB',(900,460),'#0c1220');d=ImageDraw.Draw(im);f=ImageFont.truetype(F_+'r9.ttf',300);d.text((450-d.textlength('DNS',font=f)/2,40),'DNS',font=f,fill='#ff8a1e');im.save('dns.png')
quad(1.35,2.0,-1.54,1.7,.87,PIC('знак','dns.png',em=2.2));box(1.35,1.5,-1.53,1.9,.018,.03,orl,0)
im=Image.new('RGB',(420,560),'#f4efe2');d=ImageDraw.Draw(im);d.rectangle((14,14,406,546),outline='#c98a2b',width=8);f=ImageFont.truetype(F_+'r9.ttf',62);d.text((210-d.textlength('Грамота',font=f)/2,90),'Грамота',font=f,fill='#8a4b10');[d.line((70,y,350,y),fill='#b9ad95',width=5) for y in range(210,470,36)];im.save('gr.png')
for x in(2.75,3.3): box(x,1.62,-1.53,.44,.58,.03,black,.006);quad(x,1.91,-1.512,.39,.53,PIC('грамота%s'%x,'gr.png',r=.4))
def ar(x,y,z,w,d,e,rx,ry=0,c=(1,.9,.78)):
    l=bpy.data.lights.new('к','AREA');l.shape='RECTANGLE';l.size=w;l.size_y=d;l.energy=e;l.color=c;o=bpy.data.objects.new('к',l);o.matrix_world=G@Matrix.Translation((x,-z,y))@Euler((rx,0,ry)).to_matrix().to_4x4();S.collection.objects.link(o)
ar(0,3.4,.8,3,1,70,.4);ar(-3.9,2,.8,1.6,1.6,60,0,-1.2,(.6,.75,1))
S.camera=cam('k',90.1,1.62,2.9,90.1,1.6,-1.5,30);R.resolution_x,R.resolution_y=1920,1080;S.cycles.samples=SM;R.resolution_percentage=PC;R.filepath=OUT;bpy.ops.render.render(write_still=True)
