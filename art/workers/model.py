"""Original Timber Empire articulated figures. Blender 4.3, CPU Cycles.
All coordinates are in the 2x sprite plane. R is the character's right,
F is ahead of him, Z up. Camera elevation, 30 degrees, does the foreshortening.
"""
import bpy
import sys
import json
import math
from math import pi, cos, sin, sqrt, radians
from mathutils import Vector
from pathlib import Path

R, F, Z = [Vector(t) for t in ((1,0,0),(0,1,0),(0,0,1))]
O = Vector((0,0,0))
V = lambda x,y,z: Vector((x,y,z))
TAU = pi*2
verts, faces, colors = [], [], []
landmarks = {}
cache = {}

def tint(col, k=1):
    if isinstance(col, str):
        if col not in cache:
            cache[col] = tuple((v/255)**2.2 for v in bytes.fromhex(col))
        col = cache[col]
    return tuple(k*i for i in col)

def quad(ids, col):
    faces.append(ids)
    colors.append(tint(col))

def skin(rings, col, cap=True):
    """Stitch and shade section rings. Winding is checked per skin."""
    start = len(verts)
    n = len(rings[0])
    for ring in rings:
        verts.extend(ring)
    def center(r):
        return sum(r,O.copy())/len(r)
    inv = (rings[0][1]-rings[0][0]).cross(rings[1][0]-rings[0][0]).dot(rings[0][0]-center(rings[0])) < 0
    def add(ids, c):
        quad(ids[::-1] if inv else ids,c)
    if cap:
        add(list(range(start+n-1,start-1,-1)),col)
    for j in range(len(rings)-1):
        p = start+j*n
        for i in range(n):
            a,b = p+i,p+(i+1)%n
            add([a,b,b+n,a+n], col)
    p = start + (len(rings)-1)*n
    if cap:
        add(list(range(p,p+n)),col)

def ellipse(c,a,b,n=16):
    return [c+a*cos(TAU*i/n)+b*sin(TAU*i/n) for i in range(n)]

def egg(c, a, b, h, col, axes=(R,F,Z), n=16):
    ar, af, az=axes
    t=[pi*(i+.06)/(n//2+.12)-pi*.5 for i in range(n//2+1)]
    skin([ellipse(c+az*(sin(x)*h),ar*(a*cos(x)),af*(b*cos(x)),n) for x in t],col)

def strand(path, sizes, col, n=8, normal=None):
    """Curved seam, strap or lock of hair with a transported normal."""
    rings=[]
    for j,c in enumerate(path):
        t=(path[min(len(path)-1,j+1)]-path[max(0,j-1)]).normalized()
        if normal is None:
            normal=R if abs(R.dot(t)) < .92 else F
        b=t.cross(normal).normalized()
        normal=b.cross(t).normalized()
        r=sizes if isinstance(sizes,(float,int)) else sizes[j]
        rx,ry=r if isinstance(r,tuple) else (r,r)
        rings.append(ellipse(c,normal*rx,b*ry,n))
    skin(rings,col)

def rod(a,b,r,c,n=10):
    strand([a,b],r,c,n)

def cross_section(a,b,p,guide=R):
    t=(b-a).normalized()
    if abs(t.dot(guide)) > .945:
        guide=Z if abs(t.z)<.93 else F
    q=t.cross(guide).normalized()
    return a+(b-a)*p,q.cross(t),q

def limb(a,b,shape,col,wrinkle=.018):
    """Tailored round sleeve or leg with a slightly uneven hem."""
    rings=[]
    for j,(pct,r) in enumerate(shape):
        c,i,k=cross_section(a,b,pct)
        ring=[]
        for h in range(20):
            t=TAU*h/20
            w=1+wrinkle*(sin(5*t+j*.68)+.5*sin(9*t+.5*j))
            ring.append(c+(i*cos(t)+k*sin(t))*r*w+(b-a).normalized()*(sin(2*t-.5*j)*.45))
        rings.append(ring)
    skin(rings,col)

def hinge(a,b,l1,l2,hint):
    delta=b-a
    q=delta.normalized()
    d=max(delta.length,.01)
    along=(l1*l1-l2*l2+d*d)/(2*d)
    across=sqrt(max(0,l1*l1-along*along))
    return a+along*q+across*(hint-q*hint.dot(q)).normalized()

# The same hand-mixed palette is used in every view.
hood,red,trim,cord='AB3921','862818','E27135','542311'
shirt,shade,linen='E8C595','B37A48','FFE4AD'
skinC,blush,brow,hair='EE9862','BE5F39','422015','7A341B'
coat,coatD,leather,strap='99502A','622D17','4A261A','66341C'
gold,brass,buckle='F8C46B','C58835','754221'
trousers,boot,cuff,sole='604638','743917','A85E2C','361B15'
sap,bark,steel='537B29','71401F','70828A'

def shoe(joint,side,pitch):
    """A rolled heel lifts the toe. The pivot never penetrates the ground."""
    d=V(-side*.072,1,0).normalized()
    x=d.cross(Z)
    heading=d*cos(pitch)+Z*sin(pitch)
    up=Z*cos(pitch)-d*sin(pitch)
    p=joint + Z*(max(9.7*sin(pitch),17.6*-sin(pitch),0))
    def shape(levels,col):
        rings=[]
        for z,r,y,length in levels:
            ring=[]
            for i in range(24):
                t=TAU*i/24
                t0=math.copysign(abs(sin(t))**.81,sin(t))
                t1=math.copysign(abs(cos(t))**.81,cos(t))
                ring.append(p+up*z+heading*(y+length*t0)+x*(r*t1*(1+.09*t0)))
            rings.append(ring)
        skin(rings,col)
    shape([(0,7.8,3.8,13.1),(.8,8.7,4,13.6),(2.5,8.9,4,13.6),(3.2,8.6,4,13.3)],sole)
    shape([(2.9,8.7,4,13.4),(3.6,8.9,4,13.5),(4.2,8.6,4,13.1)],'AB5928')
    shape([(4,8.5,4,13.1),(7,8.6,4,12.7),(9,8.1,3.5,12),(10.6,7.7,1.5,10.4),(14,7.15,0,8.4),(15,6.9,0,7.5)],boot)
    strand([p+x*i+heading*(10-i*i*.037)+up*(10.8-i*i*.055) for i in range(-8,9,2)],.58,cuff)
    return p+up*10.6

def leg(side,hip,advance,lift,pitch,spread):
    foot=V(side*spread,advance,lift)
    ankle=shoe(foot,side,pitch)
    knee=hinge(hip,ankle,29.8,29.6,F+R*side*.21)
    landmarks['footR' if side>0 else 'footL']=[round(i,3) for i in foot]
    limb(hip,knee,[(-.08,8.9),(.16,11.1),(.46,10.4),(.68,9.5),(.78,10.1),(.82,9.3),(.92,9.6),(1.12,8.6)],trousers)
    egg(knee,8.8,9.2,8.4,trousers)
    limb(knee,ankle,[(0,9),(.17,9.1),(.23,8.4),(.65,7.7)],trousers)
    limb(knee,ankle,[(.16,9.3),(.23,9.7),(.26,8.9),(.31,9.55),(.36,9.1),(.38,9.6),(.56,8.5)],'C39463')
    limb(knee,ankle,[(.38,8.75),(.53,8.9),(.73,8.25),(.81,8.75),(.9,8.1),(1.07,7.65)],boot)
    limb(knee,ankle,[(.40,9.8),(.45,10),(.57,9.5),(.59,8.9)],cuff)
    limb(knee,ankle,[(.574,9),(.619,9.24)],leather)
    limb(knee,ankle,[(.80,8.65),(.91,8.82)],strap)
    q,i,k=cross_section(knee,ankle,.85)
    egg(q+i*side*8.8,1.25,1.9,1.85,brass)

def dress(base,right,front,up):
    def t(x,y,z):
        return base+right*x+front*y+up*z
    def contour(z,rx,ry,w,theta):
        v=sin(theta)
        m=1+w*(.044*sin(theta*7+.6*z/10)+.024*cos(theta*13+.04*z))
        return t(rx*cos(theta)*m,ry*v*m,z+w*(sin(theta*4-.2)+.7*sin(theta*5+.28)) )
    def loft(rows,col,n=48):
        skin([[contour(z,a,b,w,i*TAU/n) for i in range(n)] for z,a,b,w in rows],col)
    loft([(-9,22,16.2,1),(-4,21.7,15.8,.7),(7,19,14,.2),(16,18.2,13.7,.1),(26,19,14.7,.55),(36,22.5,15,.3),(45,22,12.9,.4),(49,14,10,.2)],coat)
    loft([(-9.5,22.4,16.5,1),(-8,22.75,16.6,.95),(-6.5,22.6,16.6,.85)],coatD)
    loft([(-7.0,22.7,16.72,.95),(-5.9,22.35,16.45,.84)],'D7873A')
    strand([t(-1,17,-8),t(-2,14.5,10),t(-1,15.3,32),t(0,14.5,43)],[1.6,1.25,1.25,1.1],coatD)
    for z in (0,20,28):
        egg(t(1.6,15.5+.8*(z==0),z),1.5,1.35,1.5,brass)
    loft([(7.0,20.25,15.7,.15),(8.3,20.8,16.1,.15),(15,20,15.5,.1),(16.8,19.7,14.8,.12)],leather)
    loft([(14.9,20.3,15.7,.1),(16.4,20.1,15.5,.15)],strap)
    for x in (-.9,-.56,.55,.88):
        egg(contour(12,20.7,16.22,0,pi*.5+x),1.1,1,1,brass)
    for s in (-1,1):
        rod(t(5*s,17.1,7.9),t(5*s,17.1,15.8),1.2,gold)
        rod(t(-5.5,17.1,11.8+s*3.9),t(5.5,17.1,11.8+s*3.9),1.25,brass)
    rod(t(-3,17.8,12),t(5.4,17.8,12),.9,gold)
    pouch=t(-19,-5,7)
    egg(pouch,5.3,8.4,8.2,leather,(right,front,up))
    egg(pouch-right*2+up*2.2,4.82,8.35,5.6,coat,(right,front,up))
    egg(pouch-right*6.8,1.19,1.68,1.65,brass)
    # Rounded, irregular hem and near-black underside on the red hooded mantle.
    loft([(33,25.8,20.8,1.6),(34.6,26.25,21.5,1.5),(36,26.49,21.7,1.47)],cord)
    loft([(34.6,26.49,21.73,1.53),(39,26.33,20.1,1.4),(46,25.5,17.8,.86),(51,20.7,15,.54),(54,13.6,13.4,.26)],hood)
    loft([(35.5,26.54,21.77,1.47),(36.35,26.47,21.45,1.43)],'CB572B')
    for s in (-1,1):
        strand([t(s*4,19.9,42),t(s*5.8,21.9,36.8),t(s*3.6,20.4,34.3),t(s*1.3,18.25,31.1)],[.81,1.3,1.35,.5],cord)
    egg(t(0,21.3,38),3.6,1.7,3.6,leather,(right,front,up))
    egg(t(0,22.4,38),2.9,1.45,2.9,brass,(right,front,up))
    egg(t(.45,23.5,38.65),1.2,1,1.2,gold)

def head(c,rr,ff,zz):
    t=lambda x,y,z:c+rr*x+ff*y+zz*z
    axes=(rr,ff,zz)
    def ball(x,y,z,a,b,h,col,n=16):
        egg(t(x,y,z),a,b,h,col,axes,n)
    # The outer hood falls in folds to a small curled tail at the nape.
    rows=[(-16,15.9,15, -3),(-12,18.8,17,-4.2),(-7,17.3,18,-4.25),(3,17.4,18,-2),(11,17.0,18,-1.2),(16,15.2,17,-2),(19.1,10,12,-2.7),(20.4,5,6,-3.4),(20.6,.6,.75,-3.2)]
    rings=[]
    for z,w,h,y in rows:
        rings.append([t(w*cos(a)*(1+.025*sin(6*a+z*.16)),y+h*sin(a),z+1.15*sin(4*a+.16*z)) for a in (i*TAU/36 for i in range(36))])
    skin(rings,hood)
    strand([t(0,-15,11),t(-.3,-20,6),t(-3,-22,-1),t(-5,-24,-5),t(-8,-24,-8)],[8.7,7.8,5.9,3.7,1.35],hood,16)
    ball(0,8.7,0,15.28,11.4,18.35,cord)
    ball(0,10.5,1,13.3,10.9,15.45,skinC,24)
    # Dark welt and coloured lip around the opening.
    for amt,col,w in ((0,red,2.65),(.84,'D05929',1.03)):
        strand([t(14.8*cos(a),12.5+4.6*max(0,sin(a))+.5*abs(cos(a))+amt,16.4*sin(a)+.8+1.2*(1-abs(cos(a)))) for a in (-.95+i*(pi+1.9)/44 for i in range(45))],w,col,12)
    # High cheekbones, nose, beard, paired moustache and squinting eyes.
    ball(0,14,-9.9,13.2,8.4,9.35,hair)
    ball(0,18.2,-14.2,8.4,5.3,6.75,'69321C')
    for s in (-1,1):
        ball(s*7.8,17.0,-1.9,4.7,3.5,4.48,'DE7946')
        ball(s*5.65,20,2.24,3.06,1.44,1.85,brow)
        ball(s*5.76,20.88,2.15,2.28,.87,1.19,'FFDBA9')
        ball(s*5.3,21.49,2.13,1.17,.57,1.38,'331D18')
        ball(s*4.95,21.96,2.74,.37,.31,.4,'FFF1D7',8)
        strand([t(s*1.33,21.26,4.76),t(s*4.2,21.47,6.1),t(s*7.8,20.3,6.72),t(s*10.6,18.6,5.2)],[1.14,1.96,1.76,.35],brow)
        for j in range(4):
            x=10.55-2.5*j
            strand([t(s*(x+1.16),18+j*1.35,-6-j*1.31),t(s*x,19.2+j*1.29,-11-j*1.29),t(s*(x-2.6),19.88+j*.72,-16-j*1.64)],[2.41,2.81,.21],('7D371D','944924','733017','81391A')[j])
        strand([t(s*.66,22.48,-5.3),t(s*4.34,23.6,-6.05),t(s*7.36,22.21,-7.52),t(s*10.34,19.6,-9.94)],[1.84,2.72,2.39,.43],'5E2916')
    ball(0,21.53,-.4,2.84,2.94,5.2,skinC)
    ball(0,23,-2.76,4.36,3.12,3.01,'EF8A51')
    strand([t(-4.6,22.13,-8.18),t(0,23,-9.07),t(4.7,22.12,-8.02)],[.38,1.04,.31],brow)

def arm(a,b,side,raise_arm=False):
    hint=V(side*.62,-.4,-1)
    if raise_arm: hint=V(side*.7,.45,-1)
    elbow=hinge(a,b,27.3,28.4,hint)
    egg(a,11.81,12.65,11.79,hood)
    limb(a,elbow,[(-.18,10.81),(.015,12.32),(.31,12.63),(.41,12.52)],hood,.022)
    limb(a,elbow,[(.38,12.66),(.424,12.94),(.457,12.48)],cord,.02)
    limb(a,elbow,[(.364,12.6),(.397,12.85)],'D05A2C')
    limb(a,elbow,[(.3,10.6),(.49,9.38),(.62,10.13),(.69,9.22),(.79,10),(.91,9.4),(1.05,8.68)],shirt,.048)
    egg(elbow,8.48,8.73,8.46,shirt)
    limb(elbow,b,[(0,7.1),(.14,8.34),(.4,7.2),(.74,5.45),(.94,4.85)],skinC)
    limb(elbow,b,[(-.1,8.57),(.05,9.5),(.11,9),(.16,9.63),(.23,9.32),(.28,8.3)],linen)
    limb(elbow,b,[(.24,9.35),(.28,8.77),(.3,8.22)],shade)
    limb(elbow,b,[(.59,6.84),(.74,6.21)],strap)
    limb(elbow,b,[(.595,7),(.63,6.91)],brass)
    return elbow

def hand(c,side,axis=Z,normal=None,grip=True):
    outward=R*side if normal is None else normal
    n=(outward-axis*axis.dot(outward)).normalized()
    k=axis.cross(n)
    if k.dot(F+Z*.25)<0:k=-k
    if not grip:
        # Curled fist viewed from the back of the hand, tucked thumb on top.
        egg(c+Z*1.1,5.63,6.14,7.54,skinC)
        for j in range(4):
            p=c+F*((j-1.45)*2.86)
            strand([p+n*3.57,p+n*3.39-Z*4.1,p+n*.55-Z*6.7,p-n*3.82-Z*4.82],[1.34,1.69,1.79,1.32],skinC)
        strand([c-n*.8+F*3.76+Z*3.12,c-n*3.4+F*5.15,c-n*4.9+F*1.88-Z*2.1],[2.8,2.5,2.01],skinC)
        return
    egg(c+n*2.87*grip,4.1,5.32,7.26,skinC,(n,k,axis))
    for j in range(4):
        u=c+axis*((j-1.5)*3.36)
        end=1 if grip else 2.8
        strand([u+n*4.38+k*.25,u+n*4.27+k*4.11,u+n*1.33+k*5.23,u-n*2.85+k*end],[1.62,1.77,1.77,1.54],skinC)
    strand([c+n*.63-k*3.4+axis*3,c-n*3.56-k*3.54+axis*5.31,c-n*4.4+k*.89+axis*3.4],[2.95,2.45,1.75],skinC)

def axe(butt,d,edge,length=88):
    """The cutting edge follows the angular velocity of one solid haft."""
    p=butt+d*length
    cross=d.cross(edge).normalized()
    strand([butt, butt+d*4, butt+d*16,p-d*9,p+d*5.85],[3.36,3.66,2.95,3.1,3.28],'9D5022',14)
    rod(butt+d*1.5,butt+d*6,3.74,leather)
    rod(butt+d*8,butt+d*10,3.54,gold)
    rod(p-d*17,p-d*6,3.38,leather)
    for i in (8,10,14,16):
        rod(p-d*i,p-d*(i-1),3.7,'D4833B')
    rod(p-edge*6.8,p+edge*6.7,5.64,'4C5662',12)
    rod(p-edge*7.85,p-edge*4,6.13,'8B9CA2',12)
    egg(p+d*5.61,3.09,3.26,1.7,'C37C3A',(edge,cross,d))
    for s in (-1,1):
        egg(p+cross*5.3*s,2.24,2.3,.82,brass,(edge,d,cross))
    def band(row,col):
        rings=[]
        for h,l,r,w,curve in row:
            rings.append([p+edge*(h+curve*(1-((i-6)/6)**2))+d*(l+(r-l)*i/12)+cross*w*s for s in (1,-1) for i in (range(13) if s==1 else range(12,-1,-1))])
        skin(rings,col)
    band([(2,-4.8,5.7,3.91,0),(9,-5,6.1,2.7,0),(15,-8,7.1,1.8,1.25),(20,-13,8.88,1.25,2.91)],steel)
    band([(18.6,-11.91,8.64,1.59,2.8),(22.1,-14.4,9.6,.56,2.98)],'C1D3D6')
    band([(21.84,-14.45,9.7,.6,2.91),(22.97,-14.91,10.12,.12,3.12)],'EFF3DA')
    landmarks['edge']=p+edge*26-d*2

def log(c,d):
    h=Z.cross(d).normalized()
    up=d.cross(h)
    pos=lambda y,a,r:c+d*y+(h*cos(a)+up*sin(a))*r
    rod(c-d*59,c+d*59,12.82,bark,32)
    # Split bark staves, grain and circular growth rings around the pith.
    for j in range(19):
        a=j*TAU/19
        path=[pos(y,a+.037*sin(.08*y+j*11),12.8+.27*cos(j*1.71)) for y in range(-58,59,8)]
        strand(path,[(2.77,1.04+.29*cos(j))]*len(path),('67371F','915027','824122','AA6230','7C3E20')[j%5],8, h*sin(a)-up*cos(a))
        if j%2==0:
            strand([pos(y,a+.055*sin(.069*y+j*11),13.83) for y in range(-46,51,9)],.38,'C27A3C')
    for sign in (-1,1):
        end=c+d*sign*59
        rod(end,end+d*sign*.97,11.38,'E19E55',32)
        for i in (1,2,3):
            path=[pos(60*sign,a,3.08*i+.46*cos(a*2+i)+.47*sin(3*a+.5)) for a in (j*TAU/32 for j in range(33))]
            strand(path,.33,'A85D2E')
        rod(end+d*sign*.99,end+d*sign*1.3,1.52,'A4592C')
        strand([pos(60*sign,1.12,11.1),pos(60*sign,1.26,7.2),pos(60*sign,1.43,4.55)],[.83,.45,.1],'7E3918')
    landmarks['load']=c

def seedling(c):
    # A wrapped root ball and individual veined leaves, both hands supporting it.
    egg(c,9.42,9.75,9.8,'81502B')
    rod(c+Z*4,c+Z*7,8.41,'C08B49',16)
    rod(c+Z*6,c+Z*10,6.2,leather,16)
    strand([c,c+Z*14,c+V(1,0,24),c+V(-2,0,35)],[1.67,1.26,1.12,.61],sap)
    for j in range(8):
        a=j*2.24
        d=V(cos(a),sin(a),.36+j*.055).normalized()
        p=c+Z*(13+j*2.57)
        span=14-j*.6
        rod(p,p+d*span*.3,.8,sap)
        x=d.cross(Z).normalized()
        strand([p+d*2,p+d*span*.65+Z*1.92,p+d*span+Z],[.44,(4.3,1.52),.21],('498337','75AD31','8AB533','5A9131')[j%4],10,x)
        rod(p+d*3+Z*.52,p+d*span*.79+Z*3,.36,'BBCA4C')
    landmarks['root']=c

def pose(action,view,f):
    walking=action in ('walk','carry') or action=='plant' and view in ('sw','nw')
    loaded=action in ('carry','hold')
    plant=action=='plant'
    chop=action=='chop'
    stage=f if plant and not walking else 0
    gait=cos(TAU*(f+.36)/6) if walking else 0
    # Two intervals of support on each side. Equal ground distances at
    # heel strike, mid-stance and toe-off match travel over the six poses.
    stride=128*sqrt(2)*(1 if loaded else 1.1)/6
    down=(0,9,21)[stage] + (7 if chop and f==2 else 0)
    pitch=radians(4+3*walking+2*loaded+(0,15,29)[stage]+((0,-7,17,1,10)[f] if chop else 0))
    root=V(0,-down*.43,63.1-4.1*gait*gait-down)
    for s in (-1,1):
        advance=lift=tilt=0
        if walking:
            j=(f+(0 if s==1 else 3))%6
            advance=(1,0,-1,-1.04,-.29,.67)[j]*stride
            lift=(0,0,0,3.7,7.1,6.2)[j]
            tilt=radians((12,0,-19,-36,-40,-1)[j])
        elif chop:
            advance=-s*9
        elif plant:
            advance=s*8
        leg(s,root+R*s*9.34,advance,lift,tilt,10 if walking else 13.6)
    twist=radians(-gait*4.5+(5 if loaded else 0)+((0,-7,11,-4,2)[f] if chop else 0))
    right=R*cos(twist)+F*sin(twist)
    front=F*cos(twist)-R*sin(twist)
    up=Z*cos(pitch)+front*sin(pitch)
    front=Z*-sin(pitch)+front*cos(pitch)
    t=lambda x,y,z:root+right*x+front*y+up*z
    dress(root,right,front,up)
    h=t(-3.15 if loaded else 0,1.05,75)
    yaw=radians(4 if view in ('sw','nw') else 0)
    rr=R*cos(yaw)+F*sin(yaw)
    fw=F*cos(yaw)-R*sin(yaw)
    a=pitch*.65-.16
    head(h,rr,fw*cos(a)-Z*sin(a),Z*cos(a)+fw*sin(a))
    landmarks['crown']=h+Z*20
    armpos={}
    if loaded:
        d=(front+up*.080).normalized()
        c=t(23,1,61.6)
        log(c,d)
        armpos[1]=(c+d*26+right*12.7+up*5,d,right,True)
    elif plant:
        c=(t(0,39,20) if not stage else
           root+V(0,42 if stage==1 else 37,3 if stage==1 else -21))
        seedling(c)
        for s in (-1,1):
            armpos[s]=(c+R*s*7.51-Z*2.5,F,R*s,True)
    elif action=='idle':
        c=V(0,36,0)
        d=Z
        axe(c+Z*103,-d,F)
        armpos[1]=(c+Z*87,Z,R,True)
        armpos[-1]=(c+Z*75.6,Z,-R,True)
    elif chop and f:
        deg,x,y,z,l={1:(154,22.5,21,115,67),3:(83,10,36,95,52),
                         4:(43,6,36,96,61),2:(7,0,35,83,66)}[f]
        d=(F*cos(radians(deg))+Z*sin(radians(deg))+R*{1:-.30,3:.06,4:0,2:0}[f]).normalized()
        e=F*sin(radians(deg))-Z*cos(radians(deg))
        c=V(x,y,z)
        axe(c-d*(96-l),d,e,96)
        armpos[-1]=(c,d,-R,True)
        armpos[1]=(c+d*(13.85 if f==2 else 18),d,R,True)
    else:
        d=(-front*.892-right*.395+up*.215).normalized()
        e=d.cross(right).normalized()
        c=t(22,-3,52.8)
        axe(c-d*42,d,e,96)
        armpos[1]=(c-d*27,d,right,True)
    for s in (-1,1):
        handpos,d,n,grip=armpos.get(s,(root+V(s*30.5,5+gait*19, -5+2*abs(gait)),Z,R*s,False))
        arm(t(s*22,0,41.5),handpos,s,chop)
        hand(handpos,s,d,n,grip)

def material():
    m=bpy.data.materials.new('Painted umber')
    m.use_nodes=True
    n=m.node_tree.nodes
    link=m.node_tree.links.new
    bs=n.get('Principled BSDF')
    bs.inputs['Roughness'].default_value=.81
    bs.inputs['Specular IOR Level'].default_value=.11
    attrs=n.new('ShaderNodeVertexColor')
    attrs.layer_name='tint'
    layer=n.new('ShaderNodeLayerWeight')
    ramp=n.new('ShaderNodeValToRGB')
    e=ramp.color_ramp.elements
    e[0].position=.28
    e[0].color=(1,1,1,1)
    e[1].position=.82
    e[1].color=(.18,.125,.1,1)
    link(layer.outputs['Facing'],ramp.inputs[0])
    mix=n.new('ShaderNodeMixRGB')
    mix.blend_type='MULTIPLY'
    mix.inputs[0].default_value=1
    link(attrs.outputs[0],mix.inputs[1])
    link(ramp.outputs[0],mix.inputs[2])
    link(mix.outputs[0],bs.inputs['Base Color'])
    return m

def scene_setup(size,samples):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc=bpy.context.scene
    sc.render.engine='CYCLES'
    sc.cycles.samples=samples
    sc.cycles.use_denoising=False
    sc.cycles.max_bounces=2
    sc.cycles.diffuse_bounces=1
    sc.render.film_transparent=True
    sc.render.resolution_x=sc.render.resolution_y=size
    sc.render.resolution_percentage=100
    sc.render.image_settings.file_format='PNG'
    sc.render.image_settings.color_mode='RGBA'
    sc.view_settings.view_transform='Standard'
    sc.world=bpy.data.worlds.new('Cool sky')
    sc.world.color=(.56,.61,.72)
    def light(v,energy,colour):
        bpy.ops.object.light_add(type='SUN',location=v)
        l=bpy.context.object
        l.rotation_euler=(-v).to_track_quat('-Z','Y').to_euler()
        l.data.energy=energy
        l.data.color=colour
        l.data.angle=.21
        return l
    lights=[light(V(-4,-5,8),3.19,(1,.86,.67)),light(V(3,3,4),1.72,(1,.82,.57))]
    bpy.ops.object.camera_add()
    cam=bpy.context.object
    cam.data.type='ORTHO'
    cam.data.ortho_scale=192
    cam.data.clip_end=2000
    sc.camera=cam
    return sc,cam,lights,material()

def render(dest,sc,cam,lights,mat,key):
    verts.clear()
    faces.clear()
    colors.clear()
    landmarks.clear()
    action,view,*phase=key.removeprefix('worker2_').split('_')
    pose(action,view,int(phase[0]) if phase else 0)
    # Ink and lighting follow the viewer. Front/back are the optional near-axial takes.
    a=radians({'sw':45,'nw':135,'front':33,'back':147}[view] if action in ('walk','carry') else
              (45 if view in ('front','sw') else 135))
    near=-R*sin(a)+F*cos(a)
    east=-R*cos(a)-F*sin(a)
    sky=Z*(sqrt(3)/2)-near*.5
    eye=near*(sqrt(3)/2)+Z*.5
    cam.location=eye*530+sky*70
    cam.rotation_euler=(-eye).to_track_quat('-Z','Y').to_euler()
    for l,(x,y,z) in zip(lights,((-4,5,8),(3,-3,4))):
        l.rotation_euler=(-(east*x+near*y+Z*z)).to_track_quat('-Z','Y').to_euler()
    def pixel(p):
        return [round(84+east.dot(p),3),round(166-sky.dot(p),3)]
    data={k:pixel(v) if isinstance(v,Vector) else v for k,v in landmarks.items()}
    points=[pixel(v) for v in verts]
    data['extent']=[min(x for x,y in points),min(y for x,y in points),max(x for x,y in points),max(y for x,y in points)]
    (dest/(key+'.json')).write_text(json.dumps(data))
    print(key,data,flush=True)
    if sc.cycles.samples==1: return  # Geometry audit only
    me=bpy.data.meshes.new(key)
    me.from_pydata(verts,[],faces)
    me.update()
    col=me.color_attributes.new(name='tint',type='FLOAT_COLOR',domain='CORNER')
    rgba=[]
    for poly,c in zip(me.polygons,colors):
        rgba.extend((*c,1)*poly.loop_total)
    col.data.foreach_set('color',rgba)
    me.polygons.foreach_set('use_smooth',[True]*len(faces))
    ob=bpy.data.objects.new(key,me)
    sc.collection.objects.link(ob)
    me.materials.append(mat)
    sc.render.filepath=str(dest/(key+'.png'))
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(ob,do_unlink=True)
    bpy.data.meshes.remove(me)

def keys():
    for action in ('walk','carry','plant','chop','idle','hold'):
        for view in ('sw','nw','front','back'):
            if action in ('chop','idle','hold') and view in ('sw','nw'):
                continue
            count={'walk':6,'carry':6,'plant':6 if view in ('sw','nw') else 3,'chop':5,'idle':1,'hold':1}[action]
            for i in range(count):
                yield f'worker2_{action}_{view}'+(f'_{i}' if count>1 else '')

if __name__=='__main__':
    out,size,samples,*subset=sys.argv[sys.argv.index('--')+1:]
    dest=Path(out).resolve()
    dest.mkdir(exist_ok=True,parents=True)
    args=scene_setup(int(size),int(samples))
    for key in (subset or keys()):
        render(dest,*args,key)
