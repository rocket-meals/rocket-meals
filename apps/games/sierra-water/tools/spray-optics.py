#!/usr/bin/env python3
"""Check the primary rainbow fit against dispersed, finite-size sunlight."""
import argparse
import re
import subprocess
from pathlib import Path

import numpy as np
from scipy.special import airy
from scipy.signal import fftconvolve

SOLAR_RADIUS = .00465


def air(wl):
    # Ciddor (1996), standard dry air times the game's air density at 1.9 km.
    w = (1000 / np.asarray(wl))**2
    return 1 + 1e-8 * np.exp(-1.9 / 8) * (5792105 / (238.0185-w) + 167917 / (57.362-w))


def index(wl):
    # Daimon & Masumura (2007), 20 C, vacuum wavelength in micrometres.
    q = (.001 * np.asarray(wl))**2
    water = np.sqrt(1 + sum(a*q/(q-b) for a,b in [
        (.5684027565,.005101829712), (.1726177391,.01821153936),
        (.02086189578,.02620722293), (.1130748688,10.69792721)]))
    return water / air(wl)


def primary(wl):
    n = index(wl)
    u = np.sqrt((4-n*n)/3)  # impact parameter as fraction of radius
    c = np.sqrt(1-u*u)
    t = np.sqrt(1-(u/n)**2)
    theta = 4*np.arcsin(u/n) - 2*np.arcsin(u)
    s = ((c-n*t)/(c+n*t))**2
    p = ((n*c-t)/(n*c+t))**2
    transmission = .5*(s*(1-s)**2 + p*(1-p)**2)
    curvature = 1.5*u/c**3
    # Two branches, each intercepting 2u du and subtending 2 pi sin(theta) dtheta.
    amplitude = 2*u*transmission/(np.pi*np.sin(theta)*np.sqrt(2*curvature))
    return theta, curvature, amplitude


def matching(w):
    # Piecewise Gaussian CIE XYZ fits, Wyman, Sloan & Shirley (2013).
    def g(m,l,r):
        return np.exp(-.5*((w-m)*np.where(w<m,l,r))**2)
    xyz = np.stack([.362*g(442,.0624,.0374)+1.056*g(599.8,.0264,.0323)-.065*g(501.1,.049,.0382),
                    .821*g(568.8,.0213,.0247)+.286*g(530.9,.0613,.0322),
                    1.217*g(437,.0845,.0278)+.681*g(459,.0385,.0725)],axis=-1)
    rgb = xyz @ np.array([[3.2406,-1.5372,-.4986],[-.9689,1.8758,.0415],[.0557,-.204,1.057]]).T
    # White-balance the 5772 K spectrum before applying the game's sunlight colour.
    power = (500/w)**5/np.expm1(1.438776877e7/(w*5772))
    rgb *= power[:,None]
    return rgb/rgb.sum(axis=0)


def field(degrees, step=2, count=42):
    wl = np.arange(380.,780.,step)
    q = (np.arange(count)+.5)/count
    # Effective diameter proxy from the common bead table, weighted by cross section.
    diameter = .6 + 1.7*q**1.5
    weight = diameter**2 / np.sum(diameter**2)
    radius, curvature, gain = primary(wl)
    ka = np.pi*diameter[:,None]*1e6*air(wl)/wl[None,:]
    delta = (curvature/(2*ka*ka))**(1/3)
    rgb = matching(wl)
    rad = np.deg2rad(degrees)
    profile = np.zeros((len(degrees),3))
    for scale, frac in zip(delta,weight):
        ai = airy((rad[:,None]-radius)/scale)[0]
        profile += (2*np.pi*frac*ai*ai*(gain/np.sqrt(scale))) @ rgb
    # Uniform solar disc projected normal to the fold. Integrate the chord
    # length across each angular bin, including partially illuminated bins.
    d = rad[1]-rad[0]
    n = int(np.ceil(SOLAR_RADIUS/d))
    u = np.clip((np.arange(-n-1,n+1)+.5)*d/SOLAR_RADIUS,-1.,1.)
    w = np.diff(np.arcsin(u)+u*np.sqrt(1-u*u))/np.pi
    assert abs(w.sum()-1)<1e-12
    return fftconvolve(profile,w[:,None],mode='same',axes=0), profile


def shader(degrees):
    text = (Path(__file__).resolve().parents[1]/'src/spray-bow.js').read_text()
    numbers = re.findall(r'vec3\((\.[0-9]+|[0-9.]+),([0-9.]+),([0-9.]+)\)', text)
    mean,width,peak,lo,hi,floor,origin,gain = np.array(numbers[:8],float)
    c = np.cos(np.deg2rad(degrees))[:,None]
    edge = np.clip((c-lo)/(hi-lo),0,1)
    a = peak * 2**(-((c-mean)*width)**2)
    b = gain * edge**2*(3-2*edge) / np.sqrt(np.maximum(floor,c-origin))
    fade = np.clip((c-.776)/(.814-.776),0,1)
    return (c>.73)*(a+b)*(1-fade**2*(3-2*fade))


def check_recolour(profile):
    # All emitted colours stay above the original ambient term. Reassigning
    # part of the neutral spray must not change the beam's linear luminance.
    luma = np.array([.2126,.7152,.0722])
    for strength, light in [(4.27,[1.,1.,1.]), (3.84,[1.18,.84,.68])]:
        tint = profile*strength*light
        grey = (tint @ luma)[:,None]
        for scatter in np.linspace(0,1,21):
            share = np.minimum(1.,.98*scatter/np.maximum(.0001,grey))
            extra = share*(tint-grey)
            assert np.abs(extra @ luma).max() < 1e-12
            assert np.min(extra + scatter*np.array([1.04,.985,.98])) >= -1e-12
    age = np.linspace(.001,1.2,1200)
    drag = .000396/.0015
    drop = np.log(np.cosh(age*np.sqrt(9.81*drag)))/drag
    approx = 4.905*age**2/(1+.35*age**2)
    assert np.max(abs(approx/drop-1))<.016


def field_note(path):
    # Hand-selected trace on the viewer's left in the 854x480, 60 Hz VP9 proxy.
    # A colour check only. Boulders, foliage, foam and camera motion contribute.
    command = ['ffmpeg','-v','error','-threads','1','-i',path,'-filter_threads','1',
               '-vf','fps=2,scale=854:480,crop=390:180:0:300','-threads','1',
               '-pix_fmt','rgb24','-f','rawvideo','-']
    a = np.frombuffer(subprocess.check_output(command),np.uint8).reshape(-1,180,390,3)
    x = np.arange(80,170)
    y = (173-.99*x+.0013*x*x).astype(int)
    for k in [-18,0,12]:
        rgb = a[:,y+k,x].mean(axis=1)
        rb = rgb[:,0]-rgb[:,2]
        print(f'Vernal y{k:+} px, {len(rgb)} frames, R-B {rb.mean():+.2f} ± {rb.std():.2f}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--vernal',help='Optional local Vernal-Fall-Yosemite.webm proxy')
    parser.add_argument('--quick',action='store_true',help='Coarser wavelength and droplet sampling')
    args = parser.parse_args()
    for w in [460,550,589.3,650]:
        # Independent numerical maximum of the Snell deflection.
        n = index(w)
        u = np.linspace(.8,.91,20001)
        radius = np.rad2deg(primary(w)[0])
        scan = np.rad2deg(np.max(4*np.arcsin(u/n)-2*np.arcsin(u)))
        assert abs(scan-radius)<1e-7
        print(f'{w:g} nm, relative n {n:.7f}, primary radius {radius:.4f}°')
    deg = np.arange(3500,4451)/100
    p, point = field(deg,5,15) if args.quick else field(deg)
    p = np.maximum(p,0)
    fit = shader(deg)
    check_recolour(fit)
    core = (deg>=39.2)&(deg<=43)
    assert np.all(fit[(deg<35.4)|(deg>43.2)]==0)
    for j,k in enumerate('RGB'):
        peak = deg[p[:,j].argmax()]
        approx = deg[fit[:,j].argmax()]
        residual = (fit-p)[core,j]
        rms = np.mean(residual**2)**.5
        weight = np.sin(np.deg2rad(deg[core]))
        energy = (fit[core,j] @ weight)/(p[core,j] @ weight)-1
        assert abs(peak-approx)<.04 and rms<.002 and abs(energy)<.01
        assert p[:,j].max()<point[:,j].max()
        print(f'{k} peak {peak:.2f}°, shader {approx:.2f}°, RMS {rms:.6f} sr^-1, '
              f'max {abs(residual).max():.6f}, integrated difference {energy:+.3%}')
    if args.vernal:
        field_note(args.vernal)
