# Сверка озвучки с текстом (faster-whisper). Запускать из папки, где лежит out/
import sys,glob,os,json
from lines import L
from faster_whisper import WhisperModel
import re
m=WhisperModel('small',device='cpu',compute_type='int8',cpu_threads=2)
J=json.load(open('chk.json')) if os.path.exists('chk.json') else {}
for id,who,t in L:
    f=f'out/{id}.wav'
    if not os.path.exists(f) or J.get(id,{}).get('mt')==os.path.getmtime(f): continue
    s,i=m.transcribe(f,language='ru',word_timestamps=True,beam_size=5);w=[(x.word.strip(),round(x.start,2),round(x.end,2)) for q in s for x in q.words]
    J[id]={'mt':os.path.getmtime(f),'w':w};print(id,'\n  текст :',t,'\n  звучит:',' '.join(x[0] for x in w),'\n  конец слов',w[-1][2] if w else None)
json.dump(J,open('chk.json','w'),ensure_ascii=False)
