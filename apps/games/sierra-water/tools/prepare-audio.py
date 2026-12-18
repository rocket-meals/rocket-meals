"""Build the optional audio atlas with Python, scipy, numpy and FFmpeg.
Pass a directory with 870597.mp3 and 758708.mp3 (CC0, Freesound HQ).
The two field recordings and creators are listed in CREDITS.md.
"""
from pathlib import Path
import sys, subprocess
import numpy as np
from scipy.signal import butter, sosfilt
from scipy.io import wavfile

R = 44100
directory = Path(sys.argv[1])
def read(key):
    data = subprocess.check_output(['ffmpeg','-v','error','-i',str(directory/(str(key)+'.mp3')),
        '-f','f32le','-ar',str(R),'-ac','2','pipe:1'])
    return np.frombuffer(data, dtype='<f4').reshape(-1, 2)
def band(x,low,high):
    return sosfilt(butter(3,[low,high],btype='band',fs=R,output='sos'),x,axis=0)
def gain(x,level):
    # Soft peaks keep the detail between the bubbles. Leave encoder headroom.
    return .77*np.tanh((level/.77)*x/np.sqrt(np.mean(x*x)))
def take(x,t,d):
    start=round(t*R)
    return x[start:start+round(d*R)].copy()
def fade(x,start,end):
    x[:round(R*start)]*=np.sin(np.linspace(0,np.pi/2,round(R*start)))**2
    x[-round(R*end):]*=np.cos(np.linspace(0,np.pi/2,round(R*end)))**2
    return x
atlas=np.zeros((R*25,2))
paddle=band(read(870597),96,14100)
# Each 1.2 s slot contains one entry/pull and one lift, with space
# between cuts for the encoder. Centre each stroke for world panning.
for i,(start,release) in enumerate([(8.732,9.114),(9.68,10.135),(11.936,12.48),
                                  (12.871,13.24),(15.001,15.436),(27.916,28.348),
                                  (29.012,29.473),(30.077,30.474)]):
    def mono(t,d):
        x=take(paddle,t,d)
        stronger=np.argmax(np.mean(x*x,axis=0))
        return .77*x[:,stronger]+.23*x[:,1-stronger]
    pull=mono(start,.517)
    lift=mono(release,.425)
    lift=band(lift,325,14400)
    a=round((i*1.2+.04)*R);b=round((i*1.2+.636)*R)
    atlas[a:a+len(pull)]=fade(gain(pull,.145),.012,.148)[:,None]
    atlas[b:b+len(lift)]=fade(gain(lift,.104),.013,.146)[:,None]
# A stereo lap, crossfaded over two seconds. The loop crosses through
# real audio, with padding before and after for MP3 decoder differences.
shore=gain(band(take(read(758708),6.8,16),100,12300),.098)
over=2*R
alpha=np.linspace(0,np.pi/2,over)[:,None]
loop=shore[:-over].copy()
loop[:over]=shore[-over:]*np.cos(alpha)+shore[:over]*np.sin(alpha)
atlas[10*R:24*R]=loop
atlas[10*R-4096:10*R]=loop[-4096:]
atlas[24*R:24*R+4096]=loop[:4096]
wavfile.write(directory/'atlas.wav',R,np.int16(np.round(atlas*32767)))
subprocess.run(['ffmpeg','-v','error','-y','-i',str(directory/'atlas.wav'),'-map_metadata','-1',
                '-c:a','libmp3lame','-q:a','3','src/lake-sounds.mp3'],check=True)
