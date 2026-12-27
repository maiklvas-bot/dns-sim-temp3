# Справочный: выгрузка модели Rocketbox из Blender; нужен внешний chars2.py (путь в CHARS2), его в репозитории нет
import os,sys,re
s=open(os.environ['CHARS2']).read().split("if sys.argv[1]=='clips'")[0]
exec(s.replace("/Export/{name}.fbx","/Export/{name}_facial.fbx"))
N='Male_Adult_11';S,arm,me=load(N)
kb=me.data.shape_keys.key_blocks
keep=[k.name for k in kb if k.name.startswith('AA_VI')]+['AK_09_EyeBlinkLeft','AK_10_EyeBlinkRight','AK_03_BrowInnerUp','AK_44_MouthSmileLeft','AK_45_MouthSmileRight','Basis']
bpy.context.view_layer.objects.active=me
for k in list(kb):
    if k.name not in keep: me.shape_key_remove(k)
import glob
print(sorted(os.path.basename(f) for f in glob.glob(P+'an/m_*'))[:60])
for nm,f in (('talk','m_gestic_talk_neutral_01'),('pres','m_gestic_presentation_right_01'),('idle','m_idle_neutral_01')): clip(S,arm,nm,f,2,420)
for m in me.data.materials:
    m.use_nodes=True;m.name=m.name.split('_')[-1].split('.')[0];[m.node_tree.nodes.remove(n) for n in list(m.node_tree.nodes) if n.type=='TEX_IMAGE']
for o in bpy.data.objects:o.select_set(False)
arm.select_set(True);me.select_set(True);os.makedirs('w11',exist_ok=True)
bpy.ops.export_scene.gltf(filepath='w11/s.glb',export_format='GLB',use_selection=True,export_animations=True,export_animation_mode='NLA_TRACKS',export_morph=True,export_morph_normal=True,export_materials='EXPORT')
from PIL import Image
src=glob.glob(RB+N+'/Textures/*')
for f in src:
    b=os.path.basename(f).lower()
    if 'specular' in b: continue
    im=Image.open(f);k='_'.join(b.rsplit('.',1)[0].split('_')[1:]);im.save(f'w11/{k}.png');print(k,im.size,im.mode)
print([m.name for m in me.data.materials],os.path.getsize('w11/s.glb'))
