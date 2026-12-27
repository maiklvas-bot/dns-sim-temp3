# Озвучка реплик (Qwen3-TTS). Нужны записи-образцы (VOICE_REFS) и веса моделей; пишет в out/
import torch,time,os,gc,sys,soundfile as sf,subprocess
from lines import *
torch.set_num_threads(2)
from qwen_tts import Qwen3TTSModel as Q
def lim(t):return int(len(t)/11*12.5*1.35)+18
def do(ms,md):
    for id,who,t in L:
        f=f'out/{id}.wav'
        if os.path.exists(f):continue
        if md=='d' and who in DES:
            m=ms();s=time.time();w,sr=m.generate_voice_design(text=t,language='Russian',instruct=DES[who],max_new_tokens=lim(t))
        elif md=='b' and who not in DES:
            if who[0]=='@':r=f'out/{who[1:]}.wav';rt=[x[2] for x in L if x[0]==who[1:]][0]
            else:
                r=f'ref_{who}.wav';rt=REF[who][1]
                if not os.path.exists(r):subprocess.run(['ffmpeg','-v','error','-y','-i',REF[who][0],'-vn','-ac','1','-ar','24000','-af','silenceremove=start_periods=1:start_threshold=-45dB',r],check=True)
            m=ms();s=time.time();w,sr=m.generate_voice_clone(text=t,language='Russian',ref_audio=r,ref_text=rt,max_new_tokens=lim(t))
        else:continue
        sf.write(f,w[0],sr);print(id,who,round(len(w[0])/sr,1),'с за',round(time.time()-s),flush=True)
def lz(n):
    c=[]
    def g():
        if not c:c.append(Q.from_pretrained(n,device_map='cpu',dtype=torch.bfloat16))
        return c[0]
    return g
do(lz('Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign'),'d');gc.collect();do(lz('Qwen/Qwen3-TTS-12Hz-1.7B-Base'),'b');print('ВСЁ')
