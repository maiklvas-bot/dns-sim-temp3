"""Четыре сигнала: звонок, видеовызов, почта, чат. Чистый синтез на numpy, чужих записей нет.
Запуск: python3 signals.py КУДА"""
import os, subprocess, sys
import numpy as np, soundfile as sf
S = 44100; OUT = sys.argv[1] if len(sys.argv) > 1 else "."
def nt(f, d, k=5., h=((1, 1), (2, .32), (3, .12), (4.02, .1)), a=.004):
    t = np.arange(int(S*d))/S; w = sum(v*np.sin(2*np.pi*f*m*t)*np.exp(-k*(.6+m*.4)*t) for m, v in h)
    return w*np.minimum(1, t/a)*np.minimum(1, (d-t)/.02)
def mix(L, d):
    o = np.zeros(int(S*d))
    for t, w, g in L:
        i = int(t*S); w = w[:len(o)-i]; o[i:i+len(w)] += w*g
    e = np.zeros_like(o)
    for q, g in ((.031, .22), (.053, .16), (.089, .1), (.131, .06)): n = int(q*S); e[n:] += o[:-n]*g
    o = o+e; return o/abs(o).max()*.8
N = lambda n: 440*2**((n-69)/12)
ring = [(b+i*.125, nt(N(n), .6, 6), .9 if i % 2 == 0 else .7) for b in (0, 1.35) for i, n in enumerate((76, 83, 80, 83, 76, 83, 80, 83))]
vid = [(b+i*.19, nt(N(n), 1.1, 3.2, ((1, 1), (2, .18), (3, .05))), .8) for b in (0, 1.6) for i, n in enumerate((69, 73, 76, 81))]
soft = ((1, 1), (2, .25), (3, .08)); mail = [(0, nt(N(79), .9, 4.5, soft), .8), (.16, nt(N(84), 1.2, 3.8, soft), 1)]
def pop(f0, f1, d=.13):
    t = np.arange(int(S*d))/S; f = f0+(f1-f0)*(t/d)**.6
    return np.sin(2*np.pi*np.cumsum(f)/S)*np.exp(-22*t)*np.minimum(1, t/.003)
chat = [(0, pop(420, 760), .8), (.13, pop(620, 1080), 1)]
for k, L, d in (("ringtone", ring, 3.2), ("videocall", vid, 3.4), ("notification", mail, 1.5), ("messenger", chat, .6)):
    w = os.path.join(OUT, "_t.wav"); sf.write(w, mix(L, d), S)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", w, "-af", "volume=-3dB", "-ac", "1", "-b:a", "128k", os.path.join(OUT, f"audio_{k}.mp3")], check=True); os.remove(w)
