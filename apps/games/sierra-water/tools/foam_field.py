"""Build the tileable turbulent scalar fields for src/foam.js.

Only needed to regenerate the game's data texture. Requires NumPy, SciPy
and FFmpeg. The input is seeded noise. No reference pixels are sampled.
"""
from pathlib import Path
import subprocess
import numpy as np
from scipy.ndimage import map_coordinates

N=512
rng=np.random.default_rng(8347402)
y,x=np.mgrid[0:N,0:N].astype(float)
kx,ky=np.meshgrid(np.fft.rfftfreq(N),np.fft.fftfreq(N))
radius=np.hypot(kx,ky)

def normalized(field):
    return (field-field.mean())/max(.0001,field.std())

def field(size):
    coefficients=np.fft.rfft2(rng.normal(size=(N,N)))
    return normalized(np.fft.irfft2(coefficients*np.exp(-12.5*(radius*size)**2)))

def sample(f,x,y):
    return map_coordinates(f,[y,x],order=1,mode='grid-wrap')

def stir():
    xx=x.copy()
    yy=y.copy()
    # Backtrace a passive scalar through a superposition of vortices.
    # Each band has its own incompressible streamfunction.
    for size,steps,dt in [(46,12,.089),(24,6,.111),(11,5,.104),(5,4,.091),(2.4,2,.095)]:
        psi=field(size)
        vx=normalized(np.roll(psi,1,0)-np.roll(psi,-1,0))*dt*size
        vy=normalized(np.roll(psi,-1,1)-np.roll(psi,1,1))*dt*size
        for _ in range(steps):
            qx=xx+.5*sample(vx,xx,yy)
            qy=yy+.5*sample(vy,xx,yy)
            xx+=sample(vx,qx,qy)
            yy+=sample(vy,qx,qy)
    return xx,yy

def curl(f):
    return np.hypot(np.roll(f,-1,0)-np.roll(f,1,0),np.roll(f,-1,1)-np.roll(f,1,1))

u,v=stir()
r=sample(field(39)+.48*field(20)+.16*field(7),u,v)
s=sample(field(24)+.38*field(12)+.12*field(4),u,v)
t=.68*field(5)+.41*field(2.1)+.24*field(.52)
edges=normalized(np.log(.05+curl(r)+.7*curl(s)))
density=normalized(r+.44*s+.38*edges+.25*t)
strands=normalized(.67*edges+.28*s+.35*t-.23*field(11))
flecks=normalized(.54*field(5.3)+.57*field(1.8)+.42*field(.57)+.29*edges)
packed=np.uint8(np.clip(128+53*np.stack((density,strands,flecks),axis=2),0,255))
dest=Path(__file__).resolve().parents[1]/'public/terrain/froth.webp'
subprocess.run(['ffmpeg','-loglevel','error','-y','-f','rawvideo','-s',f'{N}x{N}','-pix_fmt','rgb24','-i','pipe:0','-frames:v','1','-vcodec','libwebp','-lossless','1',str(dest)],input=packed.tobytes(),check=True)
