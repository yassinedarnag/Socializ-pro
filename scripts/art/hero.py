"""The scene on the home page: a slate wood wall and shelf, a laptop that shows the real dashboard, coffee, a plant.

Needs the Blender Python module: python hero.py screenshot.png out.png 100 64
"""
import math, random, sys, bpy
from mathutils import Vector
screen,out,pct,spp=sys.argv[1],sys.argv[2],int(sys.argv[3]),int(sys.argv[4]); random.seed(5)
bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene
def lin(h):
    c=[int(h[i:i+2],16)/255 for i in (1,3,5)]; return [x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4 for x in c]+[1]
def mat(name,color='#808080',rough=.5,metal=0,**k):
    m=bpy.data.materials.new(name); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=lin(color); b.inputs['Roughness'].default_value=rough; b.inputs['Metallic'].default_value=metal
    for n,v in k.items(): b.inputs[n.replace('_',' ')].default_value=v
    return m
def N(m,t,**inp):
    n=m.node_tree.nodes.new(t)
    for k,v in inp.items():
        if k in n.inputs: n.inputs[k].default_value=v
        else: setattr(n,k,v)
    return n
def L(m,a,b): m.node_tree.links.new(a,b)
def surface(m,scale,rough,bump=0.,dist=.0002):
    """Small unevenness: nothing in a photo is perfectly clean."""
    b=m.node_tree.nodes['Principled BSDF']; c=N(m,'ShaderNodeTexCoord'); n=N(m,'ShaderNodeTexNoise',Scale=scale,Detail=8.,Roughness=.65); L(m,c.outputs['Object'],n.inputs['Vector'])
    r=N(m,'ShaderNodeMapRange'); r.inputs[1].default_value=.3; r.inputs[2].default_value=.7; r.inputs[3].default_value,r.inputs[4].default_value=rough; L(m,n.outputs[0],r.inputs[0]); L(m,r.outputs[0],b.inputs['Roughness'])
    if bump: u=N(m,'ShaderNodeBump',Strength=bump,Distance=dist); L(m,n.outputs[0],u.inputs['Height']); L(m,u.outputs[0],b.inputs['Normal'])
    return m
parent=None
def done(o,m,bevel=0,seg=4,smooth=True):
    if m: o.data.materials.append(m)
    if bevel: d=o.modifiers.new('b','BEVEL'); d.width=bevel; d.segments=seg; d.limit_method='ANGLE'
    if smooth: bpy.context.view_layer.objects.active=o; bpy.ops.object.shade_auto_smooth(angle=.6)
    if parent: o.parent=parent
    return o
def box(loc,size,m,bevel=.001,rot=(0,0,0),seg=4):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc,rotation=rot); o=bpy.context.object; o.scale=size; bpy.ops.object.transform_apply(location=False,rotation=False); return done(o,m,bevel,seg)
def slab(loc,w,d,h,r,m,edge=.0008,rot=(0,0,0)):
    """A flat box with round corners seen from above."""
    pts=[]
    for cx,cy,a0 in ((w/2-r,d/2-r,0),(-w/2+r,d/2-r,90),(-w/2+r,-d/2+r,180),(w/2-r,-d/2+r,270)):
        for i in range(13): a=math.radians(a0+i*7.5); pts.append((cx+r*math.cos(a),cy+r*math.sin(a)))
    n=len(pts); v=[(x,y,-h/2) for x,y in pts]+[(x,y,h/2) for x,y in pts]
    f=[tuple(range(n-1,-1,-1)),tuple(range(n,2*n))]+[(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)]
    me=bpy.data.meshes.new('s'); me.from_pydata(v,[],f); o=bpy.data.objects.new('s',me); sc.collection.objects.link(o); o.location=loc; o.rotation_euler=rot; return done(o,m,edge,3)
def lathe(loc,prof,m,sub=2):
    n=64; v=[(r*math.cos(2*math.pi*i/n),r*math.sin(2*math.pi*i/n),z) for r,z in prof for i in range(n)]; k=len(prof)
    f=[(a*n+i,a*n+(i+1)%n,(a+1)*n+(i+1)%n,(a+1)*n+i) for a in range(k-1) for i in range(n)]
    me=bpy.data.meshes.new('l'); me.from_pydata(v,[],f); o=bpy.data.objects.new('l',me); sc.collection.objects.link(o); o.location=loc
    d=o.modifiers.new('s','SUBSURF'); d.levels=d.render_levels=sub; done(o,m); bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.ops.object.shade_smooth(); return o

# --- walnut desk
wood=mat('wood',rough=.35,Coat_Weight=.25,Coat_Roughness=.22); b=wood.node_tree.nodes['Principled BSDF']
c=N(wood,'ShaderNodeTexCoord'); mp=N(wood,'ShaderNodeMapping'); mp.inputs['Scale'].default_value=(1.1,9,9); L(wood,c.outputs['Object'],mp.inputs[0])
big=N(wood,'ShaderNodeTexNoise',Scale=1.5,Detail=9.,Roughness=.62,Distortion=1.6); L(wood,mp.outputs[0],big.inputs['Vector'])
mp2=N(wood,'ShaderNodeMapping'); mp2.inputs['Scale'].default_value=(9,300,300); L(wood,c.outputs['Object'],mp2.inputs[0]); fine=N(wood,'ShaderNodeTexNoise',Scale=1.,Detail=6.,Roughness=.7); L(wood,mp2.outputs[0],fine.inputs['Vector'])
wv=N(wood,'ShaderNodeTexWave',Scale=1.1,Distortion=9.,Detail=4.); wv.bands_direction='Y'; mp3=N(wood,'ShaderNodeMapping'); mp3.inputs['Scale'].default_value=(.8,7,7); L(wood,c.outputs['Object'],mp3.inputs[0]); L(wood,mp3.outputs[0],wv.inputs['Vector'])
mx=N(wood,'ShaderNodeMix'); mx.data_type='FLOAT'; mx.inputs[0].default_value=.10; L(wood,big.outputs[0],mx.inputs[2]); L(wood,wv.outputs[1],mx.inputs[3])
mx2=N(wood,'ShaderNodeMix'); mx2.data_type='FLOAT'; mx2.inputs[0].default_value=.3; L(wood,mx.outputs[0],mx2.inputs[2]); L(wood,fine.outputs[0],mx2.inputs[3])
cr=N(wood,'ShaderNodeValToRGB'); e=cr.color_ramp.elements; e[0].position=.3; e[0].color=lin('#2a3a46'); e[1].position=.72; e[1].color=lin('#7f97a5'); x=e.new(.5); x.color=lin('#566e7d'); L(wood,mx2.outputs[0],cr.inputs[0]); L(wood,cr.outputs[0],b.inputs['Base Color'])
r=N(wood,'ShaderNodeMapRange'); r.inputs[3].default_value=.28; r.inputs[4].default_value=.5; L(wood,fine.outputs[0],r.inputs[0]); L(wood,r.outputs[0],b.inputs['Roughness'])
bp=N(wood,'ShaderNodeBump',Strength=.25,Distance=.0004); L(wood,fine.outputs[0],bp.inputs['Height']); L(wood,bp.outputs[0],b.inputs['Normal'])
box((0,.12,-.03),(3.4,.62,.06),wood,.012); box((0,.47,.5),(3.4,.02,1.6),mat('gap','#0b141a',.9),0)
for i in range(14): box((0,.44,.045+i*.125),(3.4,.02,.121),wood,.004)

# --- laptop
alu=surface(mat('alu','#8d9096',.3,1),900,(.26,.36),.05,.00004); keym=surface(mat('key','#0c0d10',.45),500,(.36,.55)); black=mat('glass','#020203',.05,0,Coat_Weight=1.)
parent=bpy.data.objects.new('laptop',None); sc.collection.objects.link(parent); parent.location=(.30,.17,0); parent.rotation_euler=(0,0,math.radians(-13))
W,D=.34,.235
slab((0,0,.0085),W,D,.011,.012,alu,.0016)
slab((0,.032,.01405),W-.045,.112,.0004,.004,keym,.0001)
kw=.0187
for row in range(6):
    y=.032+.0463-row*kw*.99
    if row==5: ks=[(-6,1),(-5,1),(-4,1),(-2.75,1.3),(.35,4.7),(3.45,1.3),(4.6,1),(5.6,1),(6.5,.8)]
    else: ks=[(i-6.5+.0,1) for i in range(14)]
    for kx,w in ks: slab((kx*.0204,y,.0149),w*.0204-.0028,kw*(.6 if row==0 else 1)-.003,.0014,.0018,keym,.0004)
slab((0,-.069,.0141),.13,.078,.0003,.004,surface(mat('pad','#85888e',.32,1),900,(.3,.38)),.0001)
hinge=(0,D/2-.004,.0145); t=math.radians(18); H=.225
lid=bpy.data.objects.new('lid',None); sc.collection.objects.link(lid); lid.parent=parent; lid.location=hinge; lid.rotation_euler=(math.radians(90)-t,0,0); parent=lid
slab((0,H/2,-.0035),W,H,.005,.011,alu,.0012); slab((0,H/2,-.0007),W-.003,H-.003,.0012,.010,black,.0003)
scr=mat('screen','#000000',.1); bs=scr.node_tree.nodes['Principled BSDF']; im=N(scr,'ShaderNodeTexImage'); im.image=bpy.data.images.load(screen); L(scr,im.outputs[0],bs.inputs['Emission Color']); bs.inputs['Emission Strength'].default_value=1.9; bs.inputs['Coat Weight'].default_value=1; bs.inputs['Coat Roughness'].default_value=.03
sw=W-.016; sh=sw*.64
bpy.ops.mesh.primitive_plane_add(size=1,location=(0,H/2+.001,.0001)); o=bpy.context.object; o.scale=(sw,sh,1); o.data.materials.append(scr); o.parent=lid
box((0,.002,-.003),(W*.8,.007,.007),mat('hinge','#15161a',.4,.8),.002); parent=None

# --- coffee
cer=surface(mat('ceramic','#e8e3da',.22,0,Coat_Weight=.6,Coat_Roughness=.08,Subsurface_Weight=.08,Subsurface_Radius=(.004,.003,.002)),60,(.16,.34),.06,.0006)
cx,cy=.035,.03
lathe((cx,cy,0),[(0.0001,.004),(.03,.004),(.055,.0045),(.071,.011),(.0725,.0125),(.071,.0128),(.054,.0068),(.03,.0062),(.0001,.0062)],cer)
lathe((cx,cy,.0062),[(.0001,.002),(.021,.002),(.0235,.0),(.0245,.002),(.032,.012),(.0385,.031),(.0405,.054),(.0408,.0575),(.0396,.0582),(.0385,.0565),(.0365,.031),(.029,.011),(.018,.006),(.0001,.0055)],cer)
cof=mat('coffee','#2a1206',.06,0,Coat_Weight=.5); bc=cof.node_tree.nodes['Principled BSDF']; tc=N(cof,'ShaderNodeTexCoord'); g=N(cof,'ShaderNodeVectorMath'); g.operation='LENGTH'; L(cof,tc.outputs['Object'],g.inputs[0]); nz=N(cof,'ShaderNodeTexNoise',Scale=130.,Detail=6.); L(cof,tc.outputs['Object'],nz.inputs['Vector'])
ad=N(cof,'ShaderNodeMath'); ad.operation='MULTIPLY_ADD'; L(cof,nz.outputs[0],ad.inputs[0]); ad.inputs[1].default_value=.012; L(cof,g.outputs['Value'],ad.inputs[2]); rr=N(cof,'ShaderNodeValToRGB'); q=rr.color_ramp.elements; q[0].position=.036; q[0].color=lin('#2c1207'); q[1].position=.0445; q[1].color=lin('#b0713a'); L(cof,ad.outputs[0],rr.inputs[0]); L(cof,rr.outputs[0],bc.inputs['Base Color'])
bpy.ops.mesh.primitive_circle_add(vertices=64,radius=.0392,fill_type='NGON',location=(cx,cy,.055)); done(bpy.context.object,cof)
cu=bpy.data.curves.new('h','CURVE'); cu.dimensions='3D'; cu.bevel_depth=.0042; cu.bevel_resolution=8; sp=cu.splines.new('NURBS'); P=[(.036,.050),(.05,.054),(.066,.048),(.066,.030),(.053,.020),(.034,.021)]; sp.points.add(len(P)-1); sp.use_endpoint_u=True; sp.order_u=4
ha=math.radians(205)
for p,(rad,z) in zip(sp.points,P): p.co=(cx+rad*math.cos(ha),cy+rad*math.sin(ha),z,1)
o=bpy.data.objects.new('h',cu); sc.collection.objects.link(o); cu.materials.append(cer)
steel=surface(mat('steel','#c9c6c0',.18,1),300,(.12,.26)); box((cx+.02,cy-.058,.0135),(.085,.006,.0014),steel,.0006,(0,.05,.35)); 

# a plant on the right
pot=surface(mat('pot','#4a6374',.5),120,(.5,.75),.2,.0008); px,py=.665,.20
lathe((px,py,0),[(.0001,0),(.045,0),(.05,.004),(.062,.10),(.0635,.104),(.06,.105),(.056,.09),(.0001,.088)],pot)
leaf=mat('leaf','#2d5a2c',.38,0,Coat_Weight=.3,Transmission_Weight=.0,Subsurface_Weight=.25,Subsurface_Radius=(.01,.02,.004))
for i in range(30):
    a=i*2.4; ln=random.uniform(.15,.27); lean=random.uniform(.25,1.0); wd=random.uniform(.017,.027); v=[];f=[]; n=12
    for k in range(n+1):
        s=k/n; w=wd*math.sin(math.pi*min(1,.06+s*.94))**.7; bend=lean*(.25+s*.9); rad=ln*s*math.sin(bend); z=.09+ln*s*math.cos(bend*.8)
        for sd,dz in ((-1,.28),(0,0),(1,.28)): v.append((rad*math.cos(a)-sd*w*math.sin(a),rad*math.sin(a)+sd*w*math.cos(a),z+dz*w))
        if k<n:
            for j in (0,1): q=k*3+j; f.append((q,q+1,q+4,q+3))
    me=bpy.data.meshes.new('lf'); me.from_pydata(v,[],f); o=bpy.data.objects.new('lf',me); sc.collection.objects.link(o); o.location=(px,py,0); o.modifiers.new('s','SUBSURF').render_levels=1; o.data.materials.append(leaf); bpy.context.view_layer.objects.active=o; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.ops.object.shade_smooth()

# --- soft light from the window and the room
def area(loc,to,size,color,power):
    l=bpy.data.lights.new('a','AREA'); l.shape='RECTANGLE'; l.size,l.size_y=size; l.color=lin(color)[:3]; l.energy=power; o=bpy.data.objects.new('a',l); o.location=loc; o.rotation_euler=(Vector(to)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); o.visible_camera=False; sc.collection.objects.link(o)
area((-1.1,-.9,1.5),(.2,.3,.1),(.8,.8),'#ffe9cf',52); area((1.5,-.6,.9),(.4,.3,.1),(.7,.7),'#9fd8ff',16)
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=lin('#9fb8c8'); w.node_tree.nodes['Background'].inputs[1].default_value=.45
cam=bpy.data.objects.new('c',bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera=cam
pos=Vector((.02,-1.35,.30)); look=Vector((.02,.2,.128)); cam.location=pos; cam.rotation_euler=(look-pos).to_track_quat('-Z','Y').to_euler(); cam.data.lens=36; cam.data.dof.use_dof=True; cam.data.dof.focus_distance=(Vector((.28,.15,.09))-pos).length; cam.data.dof.aperture_fstop=5.6; cam.data.dof.aperture_blades=9
tall=len(sys.argv)>5  # the sign-in page needs an upright picture
if tall: cam.location=(.33,-1.35,.36); cam.rotation_euler=(Vector((.33,.2,.27))-cam.location).to_track_quat('-Z','Y').to_euler(); cam.data.lens=62
r=sc.render; r.resolution_x,r.resolution_y,r.resolution_percentage=(1040,1200,pct) if tall else (2000,560,pct); r.engine='CYCLES'; sc.cycles.samples=spp; sc.cycles.use_denoising=True; sc.cycles.max_bounces=8; sc.cycles.sample_clamp_indirect=6; sc.cycles.caustics_reflective=False
sc.view_settings.view_transform='AgX'; sc.view_settings.look='AgX - Medium High Contrast'; sc.view_settings.exposure=.2
r.filepath=out; bpy.ops.render.render(write_still=True)
