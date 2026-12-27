# Запуск: python3 hall.py <папка с wav речи Piper, имена v0_0.wav ...>; hall.mp3 пишется в текущую папку
# Гул зала: 44 дорожки речи Piper (голос denis, CC0), сдвиг высоты и времени, приглушение, эхо, тихий шум вентиляции
import glob,os,sys,wave,numpy as np,subprocess
from scipy.signal import resample,butter,sosfilt,fftconvolve
R=44100;N=R*13;rng=np.random.default_rng(7);V=[]
for f in sorted(glob.glob(os.path.join(sys.argv[1],'v[0-9]_[0-9].wav'))):
    w=wave.open(f);a=np.frombuffer(w.readframes(w.getnframes()),np.int16)/32768;V.append(resample(a,int(len(a)*R/w.getframerate())))
x=np.zeros((N,2))
for k in range(44):
    a=V[rng.integers(len(V))];p=rng.uniform(.82,1.75);a=resample(a,int(len(a)/p));a=sosfilt(butter(3,rng.uniform(700,2200),fs=R,output='sos'),a);g=rng.uniform(.03,.13);pan=rng.uniform(.15,.85);i=(rng.integers(N)+np.arange(len(a)))%N
    np.add.at(x[:,0],i,a*g*(1-pan));np.add.at(x[:,1],i,a*g*pan)
n=rng.normal(size=(N,2));n=sosfilt(butter(2,[60,420],btype='band',fs=R,output='sos'),np.vstack([n,n]),axis=0)[N:]*.02
h=rng.normal(size=(int(R*.9),2))*np.exp(-np.arange(int(R*.9))/R*6)[:,None];h/=np.sqrt((h**2).sum(0))
y=np.stack([fftconvolve(np.tile(x[:,c],3),h[:,c])[N:2*N] for c in(0,1)],1)*.8+x*.45+n
y*=.128/np.sqrt((y**2).mean());y=np.tanh(y)
subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(R),'-ac','2','-i','-','-b:a','128k','-map_metadata','-1','hall.mp3'],input=y.astype(np.float32).tobytes(),check=True);print('ok',np.abs(y).max())
