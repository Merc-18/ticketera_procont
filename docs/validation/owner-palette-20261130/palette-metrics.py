import math, itertools, sys, json
def hx(h): h=h.lstrip('#'); return tuple(int(h[i:i+2],16)/255 for i in (0,2,4))
def lin(c): return c/12.92 if c<=0.04045 else ((c+0.055)/1.055)**2.4
def lum(rgb): r,g,b=map(lin,rgb); return .2126*r+.7152*g+.0722*b
def cr(a,b): la,lb=lum(hx(a)),lum(hx(b)); return (max(la,lb)+.05)/(min(la,lb)+.05)
def lab(h):
    r,g,b=map(lin,hx(h))
    x=(r*.4124+g*.3576+b*.1805)/.95047; y=(r*.2126+g*.7152+b*.0722); z=(r*.0193+g*.1192+b*.9505)/1.08883
    f=lambda t: t**(1/3) if t>0.008856 else 7.787*t+16/116
    return (116*f(y)-16, 500*(f(x)-f(y)), 200*(f(y)-f(z)))
def de00(h1,h2):
    L1,a1,b1=lab(h1);L2,a2,b2=lab(h2)
    C1=math.hypot(a1,b1);C2=math.hypot(a2,b2);Cb=(C1+C2)/2
    G=.5*(1-math.sqrt(Cb**7/(Cb**7+25**7)));a1p=(1+G)*a1;a2p=(1+G)*a2
    C1p=math.hypot(a1p,b1);C2p=math.hypot(a2p,b2)
    h1p=math.degrees(math.atan2(b1,a1p))%360;h2p=math.degrees(math.atan2(b2,a2p))%360
    dL=L2-L1;dC=C2p-C1p
    dh=h2p-h1p
    if C1p*C2p==0: dh=0
    elif dh>180: dh-=360
    elif dh<-180: dh+=360
    dH=2*math.sqrt(C1p*C2p)*math.sin(math.radians(dh/2))
    Lb=(L1+L2)/2;Cbp=(C1p+C2p)/2
    if C1p*C2p==0: hb=h1p+h2p
    elif abs(h1p-h2p)<=180: hb=(h1p+h2p)/2
    else: hb=(h1p+h2p+360)/2 if h1p+h2p<360 else (h1p+h2p-360)/2
    T=1-.17*math.cos(math.radians(hb-30))+.24*math.cos(math.radians(2*hb))+.32*math.cos(math.radians(3*hb+6))-.2*math.cos(math.radians(4*hb-63))
    dt=30*math.exp(-((hb-275)/25)**2);Rc=2*math.sqrt(Cbp**7/(Cbp**7+25**7))
    Sl=1+.015*(Lb-50)**2/math.sqrt(20+(Lb-50)**2);Sc=1+.045*Cbp;Sh=1+.015*Cbp*T;Rt=-math.sin(math.radians(2*dt))*Rc
    return math.sqrt((dL/Sl)**2+(dC/Sc)**2+(dH/Sh)**2+Rt*(dC/Sc)*(dH/Sh))
def mix(h,bg,p):
    a=hx(h);b=hx(bg); return '#'+''.join('%02x'%round((x*p+y*(1-p))*255) for x,y in zip(a,b))
def hue(h):
    L,a,b=lab(h); return round(math.degrees(math.atan2(b,a))%360), round(math.hypot(a,b))
def report(name, pal):
    # pal: list of (label, light, dark, inkL, inkD)
    print('==',name)
    for theme,idx,surf,tp in (('claro',1,'#ffffff',.07),('oscuro',2,'#1a2230',.08)):
        cols=[(p[0],p[idx]) for p in pal]
        pairs=sorted(((de00(a[1],b[1]),a[0],b[0]) for a,b in itertools.combinations(cols,2)))
        tints=sorted(((de00(mix(a[1],surf,tp),mix(b[1],surf,tp)),a[0],b[0]) for a,b in itertools.combinations(cols,2)))
        print(f' {theme}: ΔE00 color min {pairs[0][0]:.1f} ({pairs[0][1]}/{pairs[0][2]}), 3 menores:', ', '.join(f'{d:.1f} {x}/{y}' for d,x,y in pairs[:4]))
        print(f'   tinte min {tints[0][0]:.2f} ({tints[0][1]}/{tints[0][2]})  pares tinte<1.5: {sum(1 for t in tints if t[0]<1.5)}')
        for p in pal:
            c=p[idx]; ink=p[3 if idx==1 else 4]
            print(f'   {p[0]:14s} {c} hue/chroma {hue(c)} franja vs sup {cr(c,surf):.2f}  tinta {ink} {cr(c,ink):.2f}')
if __name__=='__main__':
    for name,pal in json.load(open(sys.argv[1])).items(): report(name,pal)
